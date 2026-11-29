import { Hono } from 'hono';
import type { AppEnv, Ctx, Env } from './core';
import { fail, newId, nowIso, str, requireAdmin, auditStmt, audit } from './core';
import { requireAuth, hashPassword, timingSafeEqual, sessionTokenHash, sha256 } from './auth';
import type { VaultItem, VaultKind, VaultSecret } from '../shared/types';
import { VAULT_KIND_LABEL } from '../shared/types';

/*
 * CREDENTIAL KASASI
 * - Şifre / PIN / gizli notlar AES-256-GCM ile şifrelenir. Anahtar D1'de DEĞİL, Cloudflare secret'ında (VAULT_KEY) durur:
 *   veritabanı yedeği veya D1 erişimi tek başına şifreleri açığa çıkarmaz.
 * - Her kayıt kendi rastgele IV'si ve kayıt ID'si "ek doğrulama verisi" (AAD) ile şifrelenir; şifreli metin başka kayda taşınamaz.
 * - Şifreyi görmek için kullanıcı hesap şifresini tekrar girer → bu oturum için 15 dk kilit açılır (KV'de, TTL ile).
 * - Her görüntüleme işlem kaydına düşer.
 */

const UNLOCK_MINUTES = 15;
const KINDS = Object.keys(VAULT_KIND_LABEL) as VaultKind[];

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function vaultKey(env: Env): Promise<{ key: CryptoKey; id: string } | null> {
  const secret = (env.VAULT_KEY || '').trim();
  if (secret.length < 16) return null;
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`ose-vault:${secret}`));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const id = (await sha256(`ose-vault-kid:${secret}`)).slice(0, 8);
  return { key, id };
}

async function requireKey(env: Env) {
  const k = await vaultKey(env);
  if (!k) fail(503, 'Kasa anahtarı tanımlı değil. Cloudflare Pages → Settings → Variables and Secrets bölümüne VAULT_KEY secret’ı ekleyin.', 'VAULT_NO_KEY');
  return k;
}

async function encryptSecret(env: Env, itemId: string, secret: VaultSecret) {
  const { key, id } = await requireKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = enc.encode(JSON.stringify(secret));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(itemId) }, key, data);
  return { secret: b64(new Uint8Array(ct)), iv: b64(iv), keyId: id };
}

async function decryptSecret(env: Env, row: VaultRow): Promise<VaultSecret> {
  const { key, id } = await requireKey(env);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: enc.encode(row.id) }, key, unb64(row.secret));
    return JSON.parse(dec.decode(pt)) as VaultSecret;
  } catch {
    fail(
      500,
      row.key_id && row.key_id !== id
        ? 'Bu kayıt farklı bir kasa anahtarıyla şifrelenmiş. VAULT_KEY değiştirilmiş olabilir; eski anahtarı geri yükleyin.'
        : 'Kayıt çözülemedi (veri bozuk olabilir).',
      'VAULT_DECRYPT'
    );
  }
}

// ---------------- KİLİT ----------------

const unlockKey = (tokenHash: string) => `vault_unlock:${tokenHash}`;

async function unlockState(c: Ctx): Promise<number> {
  const raw = await c.env.OSE_DB.get(unlockKey(await sessionTokenHash(c)));
  if (!raw) return 0;
  try {
    const v = JSON.parse(raw) as { u: string; exp: number };
    return v.u === c.get('user').id && v.exp > Date.now() ? v.exp : 0;
  } catch {
    return 0;
  }
}

async function requireUnlocked(c: Ctx) {
  if (!(await unlockState(c))) fail(423, 'Kasa kilitli. Şifrelerinizi görmek için hesap şifrenizle kilidi açın.', 'VAULT_LOCKED');
}

// ---------------- KAYITLAR ----------------

interface VaultRow {
  id: string;
  customer_id: string | null;
  customer_name?: string | null;
  customer_company?: string | null;
  device_id: string | null;
  device_brand?: string | null;
  device_model?: string | null;
  device_serial?: string | null;
  kind: string;
  title: string;
  username: string | null;
  url: string | null;
  host: string | null;
  secret: string;
  iv: string;
  key_id: string;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

const SELECT = `SELECT v.*, c.name AS customer_name, c.company AS customer_company, d.brand AS device_brand, d.model AS device_model, d.serial_no AS device_serial, u.name AS created_by_name
  FROM vault_items v LEFT JOIN customers c ON c.id = v.customer_id LEFT JOIN devices d ON d.id = v.device_id LEFT JOIN users u ON u.id = v.created_by`;

const itemOut = (r: VaultRow): VaultItem => ({
  id: r.id,
  customerId: r.customer_id,
  customerName: r.customer_company || r.customer_name || null,
  deviceId: r.device_id,
  deviceLabel: r.device_id ? [r.device_brand, r.device_model, r.device_serial ? `SN ${r.device_serial}` : ''].filter(Boolean).join(' ') : null,
  kind: (KINDS as string[]).includes(r.kind) ? (r.kind as VaultKind) : 'other',
  title: r.title,
  username: r.username || '',
  url: r.url || '',
  host: r.host || '',
  createdByName: r.created_by_name ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  version: r.version,
});

function sanitizeMeta(b: Partial<VaultItem>) {
  const title = str(b.title, 150);
  if (!title) fail(400, 'Kayıt başlığı gerekli (ör. "NVR – Ana bina").');
  const url = str(b.url, 500);
  if (url && !/^(https?:\/\/|[a-z0-9.-]+\.[a-z]{2,}|(\d{1,3}\.){3}\d{1,3})/i.test(url)) fail(400, 'Adres http(s):// ile başlamalı veya bir alan adı / IP olmalı.');
  return {
    customerId: str(b.customerId, 60) || null,
    deviceId: str(b.deviceId, 60) || null,
    kind: ((KINDS as string[]).includes(String(b.kind)) ? b.kind : 'other') as VaultKind,
    title,
    username: str(b.username, 200),
    url,
    host: str(b.host, 200),
  };
}

function sanitizeSecret(s: Partial<VaultSecret> | undefined): VaultSecret {
  return { password: str(s?.password, 500), pin: str(s?.pin, 100), notes: str(s?.notes, 3000) };
}

const loadRow = async (c: Ctx, id: string) => {
  const r = await c.env.DB.prepare(`${SELECT} WHERE v.id = ?`).bind(id).first<VaultRow>();
  if (!r) fail(404, 'Kasa kaydı bulunamadı.');
  return r;
};

export const vaultRoutes = new Hono<AppEnv>();
vaultRoutes.use('*', requireAuth);
vaultRoutes.use('*', async (c, next) => {
  if (!c.get('user').vaultAccess) fail(403, 'Kasaya erişim yetkiniz yok. Yöneticiden yetki isteyin.', 'VAULT_FORBIDDEN');
  await next();
});

vaultRoutes.get('/status', async (c) => {
  const k = await vaultKey(c.env);
  const until = k ? await unlockState(c) : 0;
  return c.json({ enabled: !!k, unlocked: until > 0, until: until ? new Date(until).toISOString() : null, unlockMinutes: UNLOCK_MINUTES });
});

vaultRoutes.post('/unlock', async (c) => {
  await requireKey(c.env);
  const { password } = await c.req.json<{ password: string }>();
  const user = c.get('user');
  const tag = `vault:${user.id}`;
  const since = Date.now() - 15 * 60 * 1000;
  const attempts = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND created_at > ?').bind(tag, since).first<{ n: number }>();
  if ((attempts?.n ?? 0) >= 5) fail(429, 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
  const row = await c.env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string; password_salt: string }>();
  const { hash } = await hashPassword(password || '', row?.password_salt);
  if (!row || !timingSafeEqual(hash, row.password_hash)) {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO login_attempts (email, ip, created_at) VALUES (?,?,?)').bind(tag, c.req.header('cf-connecting-ip') || '', Date.now()),
      auditStmt(c, 'vault.unlock_failed', 'vault', null),
    ]);
    fail(400, 'Şifre hatalı.');
  }
  const exp = Date.now() + UNLOCK_MINUTES * 60 * 1000;
  await c.env.OSE_DB.put(unlockKey(await sessionTokenHash(c)), JSON.stringify({ u: user.id, exp }), { expirationTtl: UNLOCK_MINUTES * 60 + 60 });
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(tag), auditStmt(c, 'vault.unlock', 'vault', null)]);
  return c.json({ unlocked: true, until: new Date(exp).toISOString() });
});

vaultRoutes.post('/lock', async (c) => {
  await c.env.OSE_DB.delete(unlockKey(await sessionTokenHash(c)));
  return c.json({ unlocked: false });
});

vaultRoutes.get('/', async (c) => {
  const customerId = c.req.query('customerId');
  const q = str(c.req.query('q'), 100).toLocaleLowerCase('tr');
  const where: string[] = [];
  const binds: unknown[] = [];
  if (customerId) {
    where.push('v.customer_id = ?');
    binds.push(customerId);
  }
  if (q) {
    where.push('(LOWER(v.title) LIKE ? OR LOWER(v.username) LIKE ? OR LOWER(v.host) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(c.company) LIKE ?)');
    binds.push(...Array(5).fill(`%${q}%`));
  }
  const { results } = await c.env.DB.prepare(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.updated_at DESC LIMIT 1000`)
    .bind(...binds)
    .all<VaultRow>();
  return c.json({ items: results.map(itemOut) });
});

vaultRoutes.post('/', async (c) => {
  const b = await c.req.json<Partial<VaultItem> & { secret?: Partial<VaultSecret> }>();
  const m = sanitizeMeta(b);
  const id = newId('vlt');
  const e = await encryptSecret(c.env, id, sanitizeSecret(b.secret));
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO vault_items (id, customer_id, device_id, kind, title, username, url, host, secret, iv, key_id, created_by, created_at, updated_at, version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)'
    ).bind(id, m.customerId, m.deviceId, m.kind, m.title, m.username, m.url, m.host, e.secret, e.iv, e.keyId, c.get('user').id, now, now),
    auditStmt(c, 'vault.create', 'vault', id, m.title),
  ]);
  return c.json({ item: itemOut(await loadRow(c, id)) });
});

vaultRoutes.put('/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await loadRow(c, id);
  const b = await c.req.json<Partial<VaultItem> & { secret?: Partial<VaultSecret> }>();
  if (b.version != null && b.version !== existing.version) fail(409, 'Kayıt başka biri tarafından değiştirildi. Yenileyip tekrar deneyin.', 'VERSION_CONFLICT');
  // Gönderilmeyen alanlar mevcut değerini korur (kısmi güncelleme müşteri/cihaz bağlantısını silmesin)
  const m = sanitizeMeta({
    customerId: b.customerId === undefined ? existing.customer_id : b.customerId,
    deviceId: b.deviceId === undefined ? existing.device_id : b.deviceId,
    kind: (b.kind ?? existing.kind) as VaultKind,
    title: b.title ?? existing.title,
    username: b.username ?? existing.username ?? '',
    url: b.url ?? existing.url ?? '',
    host: b.host ?? existing.host ?? '',
  });
  let secretCols: { secret: string; iv: string; keyId: string } = { secret: existing.secret, iv: existing.iv, keyId: existing.key_id };
  if (b.secret) {
    // Gizli alanlar değişecekse kasanın açık olması gerekir (mevcut değerler istemcide görünmüş olmalı)
    await requireUnlocked(c);
    secretCols = await encryptSecret(c.env, id, sanitizeSecret(b.secret));
  }
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE vault_items SET customer_id=?, device_id=?, kind=?, title=?, username=?, url=?, host=?, secret=?, iv=?, key_id=?, updated_at=?, version = version + 1 WHERE id = ?'
    ).bind(m.customerId, m.deviceId, m.kind, m.title, m.username, m.url, m.host, secretCols.secret, secretCols.iv, secretCols.keyId, nowIso(), id),
    auditStmt(c, 'vault.update', 'vault', id, m.title + (b.secret ? ' (şifre değişti)' : '')),
  ]);
  return c.json({ item: itemOut(await loadRow(c, id)) });
});

/** Şifreyi göster – kasa açık olmalı, her görüntüleme kayda geçer */
vaultRoutes.post('/:id/reveal', async (c) => {
  await requireUnlocked(c);
  const row = await loadRow(c, c.req.param('id'));
  const secret = await decryptSecret(c.env, row);
  await audit(c, 'vault.reveal', 'vault', row.id, `${row.title}${row.customer_company || row.customer_name ? ' – ' + (row.customer_company || row.customer_name) : ''}`);
  return c.json({ secret });
});

vaultRoutes.delete('/:id', async (c) => {
  requireAdmin(c);
  const row = await loadRow(c, c.req.param('id'));
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM vault_items WHERE id = ?').bind(row.id), auditStmt(c, 'vault.delete', 'vault', row.id, row.title)]);
  return c.json({ ok: true });
});
