import { Hono } from 'hono';
import type { AppEnv, Ctx } from './core';
import { fail, newId, nowIso, num, str, parseJson, requireAdmin, auditStmt, audit, loadSettings } from './core';
import { requireAuth } from './auth';
import { eventStmt } from './quotes';
import type { CategoryGroup, Device, DeviceStatus, ServiceKind, ServicePart, ServiceRecord, ServiceResult } from '../shared/types';
import { MAIN_GROUPS } from '../shared/types';
import { dueItems, isIsoDate, nextMaintenance, normSerial, warrantyUntil } from '../shared/service';

export const serviceRoutes = new Hono<AppEnv>();
serviceRoutes.use('*', requireAuth);

const todayTr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });

// ---------------- CİHAZLAR ----------------

interface DeviceRow {
  id: string;
  customer_id: string;
  customer_name?: string | null;
  customer_company?: string | null;
  customer_phone?: string | null;
  quote_id: string | null;
  quote_number?: string | null;
  product_id: string | null;
  grp: string;
  category_label: string | null;
  brand: string | null;
  model: string | null;
  sku: string | null;
  serial_no: string | null;
  location: string | null;
  installed_at: string;
  warranty_months: number;
  warranty_until: string | null;
  maintenance_months: number;
  last_maintenance_at: string | null;
  next_maintenance_at: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

const DEVICE_SELECT = `SELECT d.*, c.name AS customer_name, c.company AS customer_company, c.phone AS customer_phone, q.number AS quote_number
  FROM devices d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN quotes q ON q.id = d.quote_id`;

export const deviceOut = (r: DeviceRow): Device => ({
  id: r.id,
  customerId: r.customer_id,
  customerName: r.customer_company || r.customer_name || '',
  customerPhone: r.customer_phone || '',
  quoteId: r.quote_id,
  quoteNumber: r.quote_number ?? null,
  productId: r.product_id,
  group: ((MAIN_GROUPS as string[]).includes(r.grp) ? r.grp : '') as CategoryGroup,
  categoryLabel: r.category_label || '',
  brand: r.brand || '',
  model: r.model || '',
  sku: r.sku || '',
  serialNo: r.serial_no || '',
  location: r.location || '',
  installedAt: r.installed_at,
  warrantyMonths: r.warranty_months,
  warrantyUntil: r.warranty_until,
  maintenanceMonths: r.maintenance_months,
  lastMaintenanceAt: r.last_maintenance_at,
  nextMaintenanceAt: r.next_maintenance_at,
  status: (['active', 'replaced', 'removed'].includes(r.status) ? r.status : 'active') as DeviceStatus,
  notes: r.notes || '',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  version: r.version,
});

const dateOr = (v: unknown, def: string | null): string | null => {
  const s = str(v, 10);
  if (!s) return def;
  if (!isIsoDate(s)) fail(400, `Tarih hatalı: ${s}`);
  return s;
};

function sanitizeDevice(b: Partial<Device>) {
  const installedAt = dateOr(b.installedAt, todayTr())!;
  const warrantyMonths = Math.max(0, Math.min(360, Math.round(num(b.warrantyMonths))));
  const maintenanceMonths = Math.max(0, Math.min(60, Math.round(num(b.maintenanceMonths))));
  const lastMaintenanceAt = dateOr(b.lastMaintenanceAt, null);
  const model = str(b.model, 200);
  const brand = str(b.brand, 100);
  if (!model && !brand) fail(400, 'Cihaz marka veya modeli gerekli.');
  const serialNo = str(b.serialNo, 120);
  return {
    productId: str(b.productId, 60) || null,
    group: (MAIN_GROUPS as string[]).includes(String(b.group)) ? String(b.group) : '',
    categoryLabel: str(b.categoryLabel, 80),
    brand,
    model,
    sku: str(b.sku, 60),
    serialNo,
    serialNorm: normSerial(serialNo),
    location: str(b.location, 200),
    installedAt,
    warrantyMonths,
    // Garanti bitişi elle girilebilir (ör. üretici garantisi farklıysa); boşsa kurulum + süreden hesaplanır
    warrantyUntil: dateOr(b.warrantyUntil, null) ?? warrantyUntil(installedAt, warrantyMonths),
    maintenanceMonths,
    lastMaintenanceAt,
    nextMaintenanceAt: dateOr(b.nextMaintenanceAt, null) ?? nextMaintenance(installedAt, lastMaintenanceAt, maintenanceMonths),
    status: (['active', 'replaced', 'removed'].includes(String(b.status)) ? b.status : 'active') as DeviceStatus,
    notes: str(b.notes, 2000),
  };
}

async function assertCustomer(c: Ctx, id: string) {
  const row = await c.env.DB.prepare('SELECT id FROM customers WHERE id = ?').bind(id).first();
  if (!row) fail(404, 'Müşteri bulunamadı.');
}

serviceRoutes.get('/devices', async (c) => {
  const customerId = c.req.query('customerId');
  const q = str(c.req.query('q'), 100);
  const where: string[] = [];
  const binds: unknown[] = [];
  if (customerId) {
    where.push('d.customer_id = ?');
    binds.push(customerId);
  }
  if (q) {
    const ns = normSerial(q);
    where.push('(d.serial_norm LIKE ? OR LOWER(d.model) LIKE ? OR LOWER(d.brand) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(c.company) LIKE ?)');
    const like = `%${q.toLocaleLowerCase('tr')}%`;
    binds.push(`%${ns}%`, like, like, like, like);
  }
  const { results } = await c.env.DB.prepare(`${DEVICE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.installed_at DESC, d.created_at DESC LIMIT 1000`)
    .bind(...binds)
    .all<DeviceRow>();
  return c.json({ devices: results.map(deviceOut) });
});

/** Bakım zamanı gelen / garantisi biten cihazlar (panel ve servis sayfası) */
serviceRoutes.get('/due', async (c) => {
  const settings = await loadSettings(c.env);
  const days = settings.service.reminderDays;
  const today = todayTr();
  const limit = new Date(Date.parse(today + 'T00:00:00Z') + days * 864e5).toISOString().slice(0, 10);
  const { results } = await c.env.DB.prepare(
    `${DEVICE_SELECT} WHERE d.status = 'active' AND ((d.next_maintenance_at IS NOT NULL AND d.next_maintenance_at <= ?) OR (d.warranty_until IS NOT NULL AND d.warranty_until <= ? AND d.warranty_until >= date(?, '-30 day'))) ORDER BY d.next_maintenance_at`
  )
    .bind(limit, limit, today)
    .all<DeviceRow>();
  return c.json({ today, reminderDays: days, items: dueItems(results.map(deviceOut), today, days) });
});

/** Seri numarası başka bir kayıtta var mı (yazarken uyarı için) */
serviceRoutes.get('/serial-check', async (c) => {
  const ns = normSerial(str(c.req.query('s'), 120));
  if (ns.length < 3) return c.json({ devices: [] });
  const { results } = await c.env.DB.prepare(`${DEVICE_SELECT} WHERE d.serial_norm = ? LIMIT 5`).bind(ns).all<DeviceRow>();
  return c.json({ devices: results.map(deviceOut) });
});

serviceRoutes.post('/devices', async (c) => {
  const b = await c.req.json<Partial<Device>>();
  const customerId = str(b.customerId, 60);
  if (!customerId) fail(400, 'Müşteri seçilmedi.');
  await assertCustomer(c, customerId);
  const d = sanitizeDevice(b);
  const id = newId('dev');
  const now = nowIso();
  await c.env.DB.batch([
    insertDeviceStmt(c, id, customerId, str(b.quoteId, 60) || null, d, now),
    auditStmt(c, 'device.create', 'device', id, `${d.brand} ${d.model} ${d.serialNo}`.trim()),
  ]);
  const row = await c.env.DB.prepare(`${DEVICE_SELECT} WHERE d.id = ?`).bind(id).first<DeviceRow>();
  return c.json({ device: deviceOut(row!) });
});

function insertDeviceStmt(c: Ctx, id: string, customerId: string, quoteId: string | null, d: ReturnType<typeof sanitizeDevice>, now: string) {
  return c.env.DB.prepare(
    `INSERT INTO devices (id, customer_id, quote_id, product_id, grp, category_label, brand, model, sku, serial_no, serial_norm, location, installed_at, warranty_months, warranty_until, maintenance_months, last_maintenance_at, next_maintenance_at, status, notes, created_by, created_at, updated_at, version)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`
  ).bind(
    id,
    customerId,
    quoteId,
    d.productId,
    d.group,
    d.categoryLabel,
    d.brand,
    d.model,
    d.sku,
    d.serialNo,
    d.serialNorm,
    d.location,
    d.installedAt,
    d.warrantyMonths,
    d.warrantyUntil,
    d.maintenanceMonths,
    d.lastMaintenanceAt,
    d.nextMaintenanceAt,
    d.status,
    d.notes,
    c.get('user').id,
    now,
    now
  );
}

/** Kurulum tamamlama: tekliften gelen cihazları seri numaralarıyla topluca müşteri kartına bağlar */
serviceRoutes.post('/install', async (c) => {
  const b = await c.req.json<{ customerId: string; quoteId?: string | null; devices: Partial<Device>[]; createRecord?: boolean; technician?: string }>();
  const customerId = str(b.customerId, 60);
  if (!customerId) fail(400, 'Teklif bir müşteri kartına bağlı değil. Önce müşteriyi kaydedin.');
  await assertCustomer(c, customerId);
  if (!Array.isArray(b.devices) || !b.devices.length) fail(400, 'Kaydedilecek cihaz yok.');
  if (b.devices.length > 200) fail(400, 'Tek seferde en fazla 200 cihaz kaydedilebilir.');
  const quoteId = str(b.quoteId, 60) || null;
  const now = nowIso();
  const user = c.get('user');
  const stmts: D1PreparedStatement[] = [];
  const ids: string[] = [];
  for (const raw of b.devices) {
    const d = sanitizeDevice(raw);
    const id = newId('dev');
    ids.push(id);
    stmts.push(insertDeviceStmt(c, id, customerId, quoteId, d, now));
  }
  let quoteNumber = '';
  if (quoteId) {
    const q = await c.env.DB.prepare('SELECT number FROM quotes WHERE id = ?').bind(quoteId).first<{ number: string }>();
    quoteNumber = q?.number || '';
    if (q) stmts.push(eventStmt(c, quoteId, 'installed', `Kurulum tamamlandı – ${ids.length} cihaz servis kaydına alındı`, user.name));
  }
  if (b.createRecord !== false) {
    const number = await nextServiceNumber(c);
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO service_records (id, number, customer_id, device_ids, kind, date, technician, complaint, work_done, parts, result, under_warranty, signed_name, signature, technician_signature, created_by, created_at)
         VALUES (?,?,?,?,'install',?,?,?,?,'[]','resolved',1,'',NULL,NULL,?,?)`
      ).bind(newId('srv'), number, customerId, JSON.stringify(ids), todayTr(), str(b.technician, 120) || user.name, '', `${quoteNumber ? quoteNumber + ' teklifi kapsamında ' : ''}kurulum ve devreye alma yapıldı.`, user.id, now)
    );
  }
  stmts.push(auditStmt(c, 'device.install', 'customer', customerId, `${ids.length} cihaz${quoteNumber ? ` (${quoteNumber})` : ''}`));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, count: ids.length });
});

serviceRoutes.put('/devices/:id', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<Partial<Device>>();
  const d = sanitizeDevice(b);
  const res = await c.env.DB.prepare(
    `UPDATE devices SET product_id=?, grp=?, category_label=?, brand=?, model=?, sku=?, serial_no=?, serial_norm=?, location=?, installed_at=?, warranty_months=?, warranty_until=?, maintenance_months=?, last_maintenance_at=?, next_maintenance_at=?, status=?, notes=?, updated_at=?, version = version + 1 WHERE id = ?${b.version != null ? ' AND version = ?' : ''}`
  )
    .bind(
      ...[
        d.productId,
        d.group,
        d.categoryLabel,
        d.brand,
        d.model,
        d.sku,
        d.serialNo,
        d.serialNorm,
        d.location,
        d.installedAt,
        d.warrantyMonths,
        d.warrantyUntil,
        d.maintenanceMonths,
        d.lastMaintenanceAt,
        d.nextMaintenanceAt,
        d.status,
        d.notes,
        nowIso(),
        id,
        ...(b.version != null ? [b.version] : []),
      ]
    )
    .run();
  if (!res.meta.changes) fail(409, 'Cihaz kaydı başka biri tarafından değiştirildi veya silindi. Sayfayı yenileyin.', 'VERSION_CONFLICT');
  await audit(c, 'device.update', 'device', id, `${d.brand} ${d.model} ${d.serialNo}`.trim());
  const row = await c.env.DB.prepare(`${DEVICE_SELECT} WHERE d.id = ?`).bind(id).first<DeviceRow>();
  return c.json({ device: deviceOut(row!) });
});

serviceRoutes.delete('/devices/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id),
    c.env.DB.prepare('UPDATE vault_items SET device_id = NULL WHERE device_id = ?').bind(id),
    auditStmt(c, 'device.delete', 'device', id),
  ]);
  return c.json({ ok: true });
});

// ---------------- SERVİS KAYITLARI / FORMLAR ----------------

interface RecordRow {
  id: string;
  number: string;
  customer_id: string;
  customer_name?: string | null;
  customer_company?: string | null;
  device_ids: string;
  kind: string;
  date: string;
  technician: string | null;
  complaint: string | null;
  work_done: string | null;
  parts: string;
  result: string;
  under_warranty: number;
  signed_name: string | null;
  signature?: string | null;
  technician_signature?: string | null;
  has_signature?: number;
  created_by: string | null;
  created_at: string;
}

const KINDS: ServiceKind[] = ['install', 'maintenance', 'fault', 'other'];
const RESULTS: ServiceResult[] = ['resolved', 'pending', 'parts'];

const recordOut = (r: RecordRow, full = false): ServiceRecord => ({
  id: r.id,
  number: r.number,
  customerId: r.customer_id,
  customerName: r.customer_company || r.customer_name || '',
  deviceIds: parseJson<string[]>(r.device_ids, []),
  kind: (KINDS as string[]).includes(r.kind) ? (r.kind as ServiceKind) : 'other',
  date: r.date,
  technician: r.technician || '',
  complaint: r.complaint || '',
  workDone: r.work_done || '',
  parts: parseJson<ServicePart[]>(r.parts, []),
  result: (RESULTS as string[]).includes(r.result) ? (r.result as ServiceResult) : 'resolved',
  underWarranty: !!r.under_warranty,
  signedName: r.signed_name || '',
  hasSignature: full ? !!r.signature : !!r.has_signature,
  ...(full ? { signature: r.signature || '', technicianSignature: r.technician_signature || '' } : {}),
  createdBy: r.created_by,
  createdAt: r.created_at,
});

async function nextServiceNumber(c: Ctx) {
  const year = new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul', year: 'numeric' });
  const row = await c.env.DB.prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value')
    .bind(`srv-${year}`)
    .first<{ value: number }>();
  return `SRV-${year}-${String(row!.value).padStart(4, '0')}`;
}

const sig = (v: unknown) => {
  const s = str(v, 250_000);
  if (!s) return null;
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(s)) fail(400, 'İmza görüntüsü hatalı.');
  return s;
};

serviceRoutes.get('/records', async (c) => {
  const customerId = c.req.query('customerId');
  const deviceId = c.req.query('deviceId');
  const where: string[] = [];
  const binds: unknown[] = [];
  if (customerId) {
    where.push('r.customer_id = ?');
    binds.push(customerId);
  }
  if (deviceId) {
    where.push('EXISTS (SELECT 1 FROM json_each(r.device_ids) WHERE value = ?)');
    binds.push(deviceId);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.number, r.customer_id, r.device_ids, r.kind, r.date, r.technician, r.complaint, r.work_done, r.parts, r.result, r.under_warranty, r.signed_name, r.created_by, r.created_at, (r.signature IS NOT NULL AND r.signature <> '') AS has_signature, c.name AS customer_name, c.company AS customer_company
     FROM service_records r LEFT JOIN customers c ON c.id = r.customer_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.date DESC, r.created_at DESC LIMIT 500`
  )
    .bind(...binds)
    .all<RecordRow>();
  return c.json({ records: results.map((r) => recordOut(r)) });
});

serviceRoutes.get('/records/:id', async (c) => {
  const r = await c.env.DB.prepare(
    'SELECT r.*, c.name AS customer_name, c.company AS customer_company FROM service_records r LEFT JOIN customers c ON c.id = r.customer_id WHERE r.id = ?'
  )
    .bind(c.req.param('id'))
    .first<RecordRow>();
  if (!r) fail(404, 'Servis kaydı bulunamadı.');
  const ids = parseJson<string[]>(r.device_ids, []);
  let devices: Device[] = [];
  if (ids.length) {
    const { results } = await c.env.DB.prepare(`${DEVICE_SELECT} WHERE d.id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<DeviceRow>();
    devices = results.map(deviceOut);
  }
  return c.json({ record: recordOut(r, true), devices });
});

serviceRoutes.post('/records', async (c) => {
  const b = await c.req.json<Partial<ServiceRecord> & { updateMaintenance?: boolean }>();
  const customerId = str(b.customerId, 60);
  if (!customerId) fail(400, 'Müşteri seçilmedi.');
  await assertCustomer(c, customerId);
  const kind: ServiceKind = (KINDS as string[]).includes(String(b.kind)) ? (b.kind as ServiceKind) : 'fault';
  const date = dateOr(b.date, todayTr())!;
  const deviceIds = Array.isArray(b.deviceIds) ? [...new Set(b.deviceIds.map((x) => str(x, 60)).filter(Boolean))].slice(0, 100) : [];
  const parts: ServicePart[] = (Array.isArray(b.parts) ? b.parts : [])
    .slice(0, 40)
    .map((p) => ({ name: str(p.name, 200), qty: Math.max(0, num(p.qty, 1)), serialNo: str(p.serialNo, 120) }))
    .filter((p) => p.name);
  const workDone = str(b.workDone, 5000);
  if (!workDone && !str(b.complaint, 10)) fail(400, 'Yapılan işlemi veya arıza tanımını yazın.');
  const id = newId('srv');
  const number = await nextServiceNumber(c);
  const user = c.get('user');
  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO service_records (id, number, customer_id, device_ids, kind, date, technician, complaint, work_done, parts, result, under_warranty, signed_name, signature, technician_signature, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(
      id,
      number,
      customerId,
      JSON.stringify(deviceIds),
      kind,
      date,
      str(b.technician, 120) || user.name,
      str(b.complaint, 3000),
      workDone,
      JSON.stringify(parts),
      (RESULTS as string[]).includes(String(b.result)) ? b.result : 'resolved',
      b.underWarranty ? 1 : 0,
      str(b.signedName, 120),
      sig(b.signature),
      sig(b.technicianSignature),
      user.id,
      nowIso()
    ),
    auditStmt(c, 'service.create', 'service_record', id, `${number} (${kind})`),
  ];
  // Periyodik bakım kaydı: seçili cihazların son/sonraki bakım tarihini güncelle
  if (kind === 'maintenance' && deviceIds.length && b.updateMaintenance !== false) {
    const { results } = await c.env.DB.prepare(`SELECT id, installed_at, maintenance_months FROM devices WHERE id IN (${deviceIds.map(() => '?').join(',')})`)
      .bind(...deviceIds)
      .all<{ id: string; installed_at: string; maintenance_months: number }>();
    for (const d of results) {
      stmts.push(
        c.env.DB.prepare('UPDATE devices SET last_maintenance_at = ?, next_maintenance_at = ?, updated_at = ?, version = version + 1 WHERE id = ?').bind(
          date,
          nextMaintenance(d.installed_at, date, d.maintenance_months),
          nowIso(),
          d.id
        )
      );
    }
  }
  await c.env.DB.batch(stmts);
  return c.json({ id, number });
});

serviceRoutes.delete('/records/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM service_records WHERE id = ?').bind(id), auditStmt(c, 'service.delete', 'service_record', id)]);
  return c.json({ ok: true });
});
