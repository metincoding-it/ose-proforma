import { Hono } from 'hono';
import type { AppEnv, Ctx } from './core';
import { fail, newId, nowIso, num, str, parseJson, requireAdmin, auditStmt, audit } from './core';
import { requireAuth } from './auth';
import { productOut, type ProductRow } from './catalog';
import { emptySnapshot } from './quotes';
import { buildBom, type BomQuote } from '../shared/purchasing';
import type { Category, CategoryRole, CustomerSnapshot, PoItem, PoStatus, Product, PurchaseOrder, QuoteLine, Supplier } from '../shared/types';
import { CURRENCIES, PO_STATUSES } from '../shared/types';
import type { Currency } from '../shared/types';

// Satın alma tamamen yönetici yetkisindedir (alış fiyatları içerir)
export const purchasingRoutes = new Hono<AppEnv>();
purchasingRoutes.use('*', requireAuth);
purchasingRoutes.use('*', async (c, next) => {
  requireAdmin(c);
  await next();
});

// ---------------- TEDARİKÇİLER ----------------

interface SupplierRow {
  id: string;
  name: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  product_count?: number;
}

const supplierOut = (r: SupplierRow): Supplier => ({
  id: r.id,
  name: r.name,
  contact: r.contact || '',
  phone: r.phone || '',
  email: r.email || '',
  notes: r.notes || '',
  productCount: r.product_count ?? 0,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function sanitizeSupplier(b: Partial<Supplier>) {
  const name = str(b.name, 150);
  if (!name) fail(400, 'Tedarikçi adı gerekli.');
  return { name, contact: str(b.contact, 120), phone: str(b.phone, 40), email: str(b.email, 150), notes: str(b.notes, 2000) };
}

purchasingRoutes.get('/suppliers', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.supplier_id = s.id) AS product_count FROM suppliers s ORDER BY s.name COLLATE NOCASE'
  ).all<SupplierRow>();
  return c.json({ suppliers: results.map(supplierOut) });
});

purchasingRoutes.post('/suppliers', async (c) => {
  const b = sanitizeSupplier(await c.req.json());
  const id = newId('sup');
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO suppliers (id, name, contact, phone, email, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, b.name, b.contact, b.phone, b.email, b.notes, now, now),
    auditStmt(c, 'supplier.create', 'supplier', id, b.name),
  ]);
  const row = await c.env.DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).first<SupplierRow>();
  return c.json({ supplier: supplierOut(row!) });
});

purchasingRoutes.put('/suppliers/:id', async (c) => {
  const id = c.req.param('id');
  const b = sanitizeSupplier(await c.req.json());
  const res = await c.env.DB.prepare('UPDATE suppliers SET name=?, contact=?, phone=?, email=?, notes=?, updated_at=? WHERE id=?')
    .bind(b.name, b.contact, b.phone, b.email, b.notes, nowIso(), id)
    .run();
  if (!res.meta.changes) fail(404, 'Tedarikçi bulunamadı.');
  await audit(c, 'supplier.update', 'supplier', id, b.name);
  const row = await c.env.DB.prepare('SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.supplier_id = s.id) AS product_count FROM suppliers s WHERE id = ?')
    .bind(id)
    .first<SupplierRow>();
  return c.json({ supplier: supplierOut(row!) });
});

purchasingRoutes.delete('/suppliers/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE products SET supplier_id = NULL WHERE supplier_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM suppliers WHERE id = ?').bind(id),
    auditStmt(c, 'supplier.delete', 'supplier', id),
  ]);
  return c.json({ ok: true });
});

/** Ürünlere toplu tedarikçi ata (satın alma listesinden tek tıkla) */
purchasingRoutes.post('/assign', async (c) => {
  const { productIds, supplierId } = await c.req.json<{ productIds: string[]; supplierId: string | null }>();
  if (!Array.isArray(productIds) || !productIds.length) fail(400, 'Ürün seçilmedi.');
  const sid = str(supplierId, 60) || null;
  if (sid) {
    const s = await c.env.DB.prepare('SELECT id FROM suppliers WHERE id = ?').bind(sid).first();
    if (!s) fail(404, 'Tedarikçi bulunamadı.');
  }
  const ids = productIds.map((x) => str(x, 60)).filter(Boolean).slice(0, 500);
  await c.env.DB.batch([
    ...ids.map((id) => c.env.DB.prepare('UPDATE products SET supplier_id = ? WHERE id = ?').bind(sid, id)),
    auditStmt(c, 'supplier.assign', 'supplier', sid, `${ids.length} ürün`),
  ]);
  return c.json({ ok: true, count: ids.length });
});

// ---------------- İHTİYAÇ LİSTESİ (BOM) ----------------

interface PoRow {
  id: string;
  number: string;
  supplier_id: string | null;
  supplier: string;
  status: PoStatus;
  quote_ids: string;
  quote_numbers: string;
  items: string;
  note: string | null;
  show_prices: number;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  received_at: string | null;
}

const poOut = (r: PoRow): PurchaseOrder => ({
  id: r.id,
  number: r.number,
  supplierId: r.supplier_id,
  supplier: parseJson(r.supplier, { name: '', contact: '', phone: '', email: '' }),
  status: (PO_STATUSES as string[]).includes(r.status) ? r.status : 'draft',
  quoteIds: parseJson<string[]>(r.quote_ids, []),
  quoteNumbers: parseJson<string[]>(r.quote_numbers, []),
  items: parseJson<PoItem[]>(r.items, []),
  note: r.note || '',
  showPrices: !!r.show_prices,
  createdBy: r.created_by,
  createdByName: r.created_by_name ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
  receivedAt: r.received_at,
});

/** Siparişe dönüşebilecek teklifler: onaylı ve güncel revizyon. Hangi siparişlerde kullanıldığı da döner. */
purchasingRoutes.get('/quotes', async (c) => {
  const status = c.req.query('status') === 'all' ? null : 'approved';
  const [quotes, pos] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT id, number, status, customer, title, approved_at, created_at, grand_try, totals FROM quotes WHERE superseded_by IS NULL ${status ? "AND status = 'approved'" : "AND status IN ('approved','sent','revision')"} ORDER BY COALESCE(approved_at, created_at) DESC LIMIT 300`
    ),
    c.env.DB.prepare("SELECT number, quote_ids, status FROM purchase_orders WHERE status <> 'cancelled'"),
  ]);
  const used = new Map<string, string[]>();
  for (const p of pos.results as { number: string; quote_ids: string }[]) {
    for (const qid of parseJson<string[]>(p.quote_ids, [])) used.set(qid, [...(used.get(qid) || []), p.number]);
  }
  type Row = { id: string; number: string; status: string; customer: string; title: string | null; approved_at: string | null; created_at: string; grand_try: number };
  return c.json({
    quotes: (quotes.results as Row[]).map((r) => {
      const snap = parseJson<CustomerSnapshot>(r.customer, emptySnapshot());
      return {
        id: r.id,
        number: r.number,
        status: r.status,
        title: r.title || '',
        customerName: snap.company || snap.name || 'Müşteri belirtilmedi',
        approvedAt: r.approved_at,
        createdAt: r.created_at,
        grandTry: r.grand_try,
        orders: used.get(r.id) || [],
      };
    }),
  });
});

interface CategoryRow {
  id: string;
  label: string;
  icon: string | null;
  role: string;
  grp?: string | null;
  fields: string;
  sort: number;
}

async function loadBomContext(c: Ctx, quoteIds: string[]) {
  const ids = [...new Set(quoteIds.map((x) => str(x, 60)).filter(Boolean))].slice(0, 100);
  if (!ids.length) fail(400, 'En az bir teklif seçin.');
  const qs: BomQuote[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await c.env.DB.prepare(`SELECT id, number, customer, lines FROM quotes WHERE id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<{ id: string; number: string; customer: string; lines: string }>();
    for (const r of results) {
      const snap = parseJson<CustomerSnapshot>(r.customer, emptySnapshot());
      qs.push({ id: r.id, number: r.number, customerName: snap.company || snap.name || '', lines: parseJson<QuoteLine[]>(r.lines, []) });
    }
  }
  qs.sort((a, b) => a.number.localeCompare(b.number));
  const productIds = [...new Set(qs.flatMap((q) => q.lines.map((l) => l.productId).filter(Boolean) as string[]))];
  const products = new Map<string, Product>();
  for (let i = 0; i < productIds.length; i += 90) {
    const chunk = productIds.slice(i, i + 90);
    const { results } = await c.env.DB.prepare(`SELECT * FROM products WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<ProductRow>();
    for (const r of results) products.set(r.id, productOut(r, true));
  }
  const { results: cats } = await c.env.DB.prepare('SELECT * FROM categories').all<CategoryRow>();
  const categories = new Map<string, Category>(
    cats.map((r) => [r.id, { id: r.id, label: r.label, icon: r.icon || 'Box', group: '', role: (r.role || '') as CategoryRole, fields: [], sort: r.sort }])
  );
  return { quotes: qs, products, categories };
}

purchasingRoutes.post('/bom', async (c) => {
  const b = await c.req.json<{ quoteIds: string[]; includeCustom?: boolean; includeServices?: boolean }>();
  const ctx = await loadBomContext(c, b.quoteIds || []);
  const items = buildBom(ctx.quotes, ctx.products, ctx.categories, { includeCustom: !!b.includeCustom, includeServices: !!b.includeServices, withCost: true });
  return c.json({ items, quotes: ctx.quotes.map((q) => ({ id: q.id, number: q.number, customerName: q.customerName })) });
});

// ---------------- SATIN ALMA SİPARİŞLERİ ----------------

const cur = (v: unknown): Currency | undefined => (CURRENCIES.includes(v as Currency) ? (v as Currency) : undefined);

function sanitizeItems(input: unknown): PoItem[] {
  if (!Array.isArray(input)) return [];
  if (input.length > 400) fail(400, 'Bir siparişte en fazla 400 kalem olabilir.');
  return input
    .map((i: Partial<PoItem>): PoItem => ({
      productId: str(i.productId, 60) || null,
      sku: str(i.sku, 60),
      brand: str(i.brand, 100),
      model: str(i.model, 300) || 'Kalem',
      unit: str(i.unit, 30) || 'Adet',
      qty: Math.max(0, Math.round(num(i.qty) * 1000) / 1000),
      unitCost: i.unitCost == null || (i.unitCost as unknown) === '' ? null : Math.max(0, num(i.unitCost)),
      costCurrency: cur(i.costCurrency),
      note: str(i.note, 300),
    }))
    .filter((i) => i.qty > 0);
}

async function nextPoNumber(c: Ctx) {
  const year = new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul', year: 'numeric' });
  const row = await c.env.DB.prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value')
    .bind(`po-${year}`)
    .first<{ value: number }>();
  return `SAS-${year}-${String(row!.value).padStart(4, '0')}`;
}

const loadPo = async (c: Ctx, id: string) => {
  const r = await c.env.DB.prepare('SELECT p.*, u.name AS created_by_name FROM purchase_orders p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?').bind(id).first<PoRow>();
  if (!r) fail(404, 'Sipariş bulunamadı.');
  return r;
};

purchasingRoutes.get('/orders', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT p.*, u.name AS created_by_name FROM purchase_orders p LEFT JOIN users u ON u.id = p.created_by ORDER BY p.created_at DESC LIMIT 300'
  ).all<PoRow>();
  return c.json({ orders: results.map(poOut) });
});

purchasingRoutes.get('/orders/:id', async (c) => c.json({ order: poOut(await loadPo(c, c.req.param('id'))) }));

/** Bir veya birden fazla tedarikçi için siparişleri tek seferde oluşturur */
purchasingRoutes.post('/orders', async (c) => {
  const body = await c.req.json<{
    orders: { supplierId: string | null; items: PoItem[]; note?: string; showPrices?: boolean; status?: PoStatus }[];
    quoteIds: string[];
  }>();
  if (!Array.isArray(body.orders) || !body.orders.length) fail(400, 'Sipariş kalemi yok.');
  if (body.orders.length > 30) fail(400, 'Tek seferde en fazla 30 tedarikçiye sipariş oluşturulabilir.');
  const quoteIds = [...new Set((body.quoteIds || []).map((x) => str(x, 60)).filter(Boolean))].slice(0, 100);
  let quoteNumbers: string[] = [];
  if (quoteIds.length) {
    const { results } = await c.env.DB.prepare(`SELECT number FROM quotes WHERE id IN (${quoteIds.map(() => '?').join(',')}) ORDER BY number`)
      .bind(...quoteIds)
      .all<{ number: string }>();
    quoteNumbers = results.map((r) => r.number);
  }
  const { results: sups } = await c.env.DB.prepare('SELECT * FROM suppliers').all<SupplierRow>();
  const supMap = new Map(sups.map((s) => [s.id, s]));
  const user = c.get('user');
  const now = nowIso();
  const created: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const o of body.orders) {
    const items = sanitizeItems(o.items);
    if (!items.length) continue;
    const sid = str(o.supplierId, 60) || null;
    const s = sid ? supMap.get(sid) : undefined;
    const supplier = s ? { name: s.name, contact: s.contact || '', phone: s.phone || '', email: s.email || '' } : { name: 'Tedarikçi atanmamış', contact: '', phone: '', email: '' };
    const status: PoStatus = o.status === 'sent' ? 'sent' : 'draft';
    const id = newId('po');
    const number = await nextPoNumber(c);
    stmts.push(
      c.env.DB.prepare(
        'INSERT INTO purchase_orders (id, number, supplier_id, supplier, status, quote_ids, quote_numbers, items, note, show_prices, created_by, created_at, updated_at, sent_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(id, number, s ? sid : null, JSON.stringify(supplier), status, JSON.stringify(quoteIds), JSON.stringify(quoteNumbers), JSON.stringify(items), str(o.note, 1500), o.showPrices ? 1 : 0, user.id, now, now, status === 'sent' ? now : null),
      auditStmt(c, 'po.create', 'purchase_order', id, `${number} – ${supplier.name} (${items.length} kalem)`)
    );
    created.push(id);
  }
  if (!created.length) fail(400, 'Miktarı sıfırdan büyük kalem yok.');
  await c.env.DB.batch(stmts);
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, u.name AS created_by_name FROM purchase_orders p LEFT JOIN users u ON u.id = p.created_by WHERE p.id IN (${created.map(() => '?').join(',')}) ORDER BY p.number`
  )
    .bind(...created)
    .all<PoRow>();
  return c.json({ orders: results.map(poOut) });
});

purchasingRoutes.put('/orders/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await loadPo(c, id);
  const b = await c.req.json<Partial<PurchaseOrder>>();
  const status: PoStatus = (PO_STATUSES as string[]).includes(String(b.status)) ? (b.status as PoStatus) : existing.status;
  const items = b.items ? sanitizeItems(b.items) : parseJson<PoItem[]>(existing.items, []);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE purchase_orders SET status=?, items=?, note=?, show_prices=?, updated_at=?, sent_at = CASE WHEN ? = 'sent' THEN COALESCE(sent_at, ?) ELSE sent_at END, received_at = CASE WHEN ? = 'received' THEN COALESCE(received_at, ?) ELSE received_at END WHERE id=?`
    ).bind(status, JSON.stringify(items), b.note !== undefined ? str(b.note, 1500) : existing.note, b.showPrices !== undefined ? (b.showPrices ? 1 : 0) : existing.show_prices, now, status, now, status, now, id),
    auditStmt(c, 'po.update', 'purchase_order', id, `${existing.number}: ${status}`),
  ]);
  return c.json({ order: poOut(await loadPo(c, id)) });
});

purchasingRoutes.delete('/orders/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await loadPo(c, id);
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM purchase_orders WHERE id = ?').bind(id), auditStmt(c, 'po.delete', 'purchase_order', id, existing.number)]);
  return c.json({ ok: true });
});
