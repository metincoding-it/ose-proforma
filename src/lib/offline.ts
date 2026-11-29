// ÇEVRİMDIŞI SAHA DESTEĞİ
// - Son başarılı GET yanıtları (katalog, ayarlar, kurlar, müşteriler, teklifler) IndexedDB'de tutulur; ağ yoksa bunlar döner.
// - İnternet yokken oluşturulan yeni teklifler cihazda "taslak" olarak saklanır ve bağlantı gelince sunucuya gönderilir.
// - Ürün fotoğrafları ve fontlar service worker önbelleğine önceden indirilebilir ("Çevrimdışı için hazırla").
import { useEffect, useState } from 'react';
import type { Customer, Quote } from '../../shared/types';

const DB_NAME = 'ose-offline';
const DB_VERSION = 1;

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB yok'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache');
      if (!d.objectStoreNames.contains('drafts')) d.createObjectStore('drafts', { keyPath: 'localId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => (dbp = null));
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const r = fn(t.objectStore(store));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      })
  );
}

// ---------------- GET önbelleği ----------------

/** Çevrimdışı okunabilecek GET adresleri (/api önekisiz) */
const CACHEABLE = [/^\/auth\/status$/, /^\/catalog$/, /^\/kits$/, /^\/settings$/, /^\/rates$/, /^\/customers$/, /^\/customers\/[\w-]+$/, /^\/quotes(\?.*)?$/, /^\/quotes\/[\w-]+$/, /^\/service\/due$/];
export const isCacheable = (url: string) => CACHEABLE.some((r) => r.test(url));

export async function cacheSet(url: string, data: unknown) {
  try {
    await tx('cache', 'readwrite', (s) => s.put({ data, at: Date.now() }, url));
    if (url === '/catalog') localStorage.setItem('ose-offline-catalog-at', String(Date.now()));
  } catch {
    /* depolama dolu / gizli mod */
  }
}

export async function cacheGet<T>(url: string): Promise<{ data: T; at: number } | null> {
  try {
    return ((await tx('cache', 'readonly', (s) => s.get(url))) as { data: T; at: number } | undefined) || null;
  } catch {
    return null;
  }
}

/** Çıkışta cihazdaki önbellek silinir. Oturum süresi dolduğunda gönderilmemiş taslaklar korunur. */
export async function clearOffline(opts: { drafts?: boolean } = {}) {
  try {
    await tx('cache', 'readwrite', (s) => s.clear());
    if (opts.drafts) await tx('drafts', 'readwrite', (s) => s.clear());
    localStorage.removeItem('ose-offline-catalog-at');
    emit();
  } catch {
    /* yok say */
  }
}

// ---------------- çevrimiçi durumu ----------------

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

// ---------------- taslak kuyruğu ----------------

export interface OfflineDraft {
  localId: string;
  quote: Quote;
  saveCustomer: boolean;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function listDrafts(): Promise<OfflineDraft[]> {
  try {
    const all = (await tx('drafts', 'readonly', (s) => s.getAll())) as OfflineDraft[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}
export const getDraft = (id: string) => tx('drafts', 'readonly', (s) => s.get(id)).then((x) => (x as OfflineDraft) || null).catch(() => null);

export async function saveDraft(d: Omit<OfflineDraft, 'createdAt' | 'updatedAt'> & { createdAt?: number }) {
  const now = Date.now();
  await tx('drafts', 'readwrite', (s) => s.put({ ...d, createdAt: d.createdAt || now, updatedAt: now }));
  emit();
}
export async function deleteDraft(id: string) {
  await tx('drafts', 'readwrite', (s) => s.delete(id)).catch(() => null);
  emit();
}

export const newDraftId = () => `off_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function useDrafts() {
  const [drafts, setDrafts] = useState<OfflineDraft[]>([]);
  useEffect(() => {
    const load = () => listDrafts().then(setDrafts);
    listeners.add(load);
    load();
    return () => {
      listeners.delete(load);
    };
  }, []);
  return drafts;
}

// Editörde açık olan taslak otomatik gönderilmez (kullanıcı hâlâ düzenliyor olabilir)
const locked = new Set<string>();
export const lockDraft = (id: string) => locked.add(id);
export const unlockDraft = (id: string) => locked.delete(id);

/** Elle yazılan müşteriyi kayıtlı kartla eşleştir; yoksa (istenirse) yeni kart aç */
export async function resolveCustomer(
  draft: Quote,
  saveCustomer: boolean,
  api: { get: <T>(u: string) => Promise<T>; post: <T>(u: string, b?: unknown) => Promise<T> }
): Promise<Quote> {
  if (draft.customerId || !(draft.customer.name || draft.customer.company)) return draft;
  const digits = (v: string) => (v || '').replace(/\D/g, '').slice(-10);
  const norm = (v: string) => (v || '').trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  const cu = draft.customer;
  const list = await api.get<{ customers: Customer[] }>('/customers').then((r) => r.customers);
  const match = list.find(
    (c) =>
      (digits(cu.phone).length >= 7 && digits(c.phone) === digits(cu.phone)) ||
      (norm(cu.name || cu.company) !== '' && norm(c.name) === norm(cu.name) && norm(c.company) === norm(cu.company))
  );
  if (match) return { ...draft, customerId: match.id };
  if (saveCustomer) {
    const r = await api.post<{ customer: Customer }>('/customers', { ...draft.customer, notes: '' });
    return { ...draft, customerId: r.customer.id };
  }
  return draft;
}

let syncing: Promise<{ sent: { localId: string; number: string; id: string }[]; failed: number }> | null = null;

/** Bekleyen taslakları sunucuya gönderir. Ağ hatasında durur, diğer hatalarda taslağa hata notu düşer. */
export function syncDrafts(api: Parameters<typeof resolveCustomer>[2] & { isNetworkError: (e: unknown) => boolean }) {
  if (syncing) return syncing;
  syncing = (async () => {
    const sent: { localId: string; number: string; id: string }[] = [];
    let failed = 0;
    if (!navigator.onLine) return { sent, failed };
    for (const d of await listDrafts()) {
      if (locked.has(d.localId)) continue;
      try {
        let q = await resolveCustomer(d.quote, d.saveCustomer, api);
        // Çevrimdışıyken kur alınamadıysa (0) gönderim anındaki kurla tamamla
        const used = new Set([q.currency, ...q.lines.filter((l) => l.type !== 'section').map((l) => l.currency)]);
        if ([...used].some((c) => c !== 'TRY' && !(q.rates[c] > 0))) {
          const r = await api.get<{ rates: Quote['rates']; source: string; date: string }>('/rates');
          q = {
            ...q,
            rates: { TRY: 1, USD: q.rates.USD > 0 ? q.rates.USD : r.rates.USD, EUR: q.rates.EUR > 0 ? q.rates.EUR : r.rates.EUR },
            ratesSource: q.ratesSource || r.source,
            ratesDate: q.ratesDate || r.date,
          };
        }
        const r = await api.post<{ quote: Quote }>('/quotes', { ...q, id: undefined, version: undefined, ratesSource: q.ratesSource || 'Çevrimdışı taslak' });
        await deleteDraft(d.localId);
        sent.push({ localId: d.localId, number: r.quote.number, id: r.quote.id });
      } catch (e) {
        if (api.isNetworkError(e)) break;
        failed++;
        await saveDraft({ ...d, error: (e as Error).message || 'Gönderilemedi' });
      }
    }
    return { sent, failed };
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

// ---------------- önceden indirme ----------------

export const lastCatalogSync = () => Number(localStorage.getItem('ose-offline-catalog-at') || 0) || null;

/**
 * Sahaya çıkmadan önce: kataloğu, ayarları, müşterileri ve ürün fotoğraflarını cihaza indirir.
 * Fotoğraflar service worker tarafından önbelleğe alınır.
 */
export async function prepareOffline(get: <T>(u: string) => Promise<T>, onProgress?: (done: number, total: number) => void) {
  const [catalog] = await Promise.all([
    get<{ products: { photo: string }[] }>('/catalog'),
    get('/kits'),
    get('/settings'),
    get('/rates'),
    get('/customers'),
    get('/quotes'),
  ]);
  const urls = [...new Set(catalog.products.map((p) => p.photo).filter((u) => u && u.startsWith('/api/files/')))];
  const fonts = ['/fonts/Inter-400Regular.ttf', '/fonts/Inter-600SemiBold.ttf', '/fonts/Inter-700Bold.ttf', '/fonts/Inter-800ExtraBold.ttf', '/logo.png'];
  const all = [...fonts, ...urls];
  let done = 0;
  const queue = [...all];
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift()!;
      await fetch(u, { credentials: 'same-origin' }).catch(() => null);
      done++;
      onProgress?.(done, all.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // Lazy yüklenen sayfa kodlarını da service worker'a indirt
  navigator.serviceWorker?.controller?.postMessage({ type: 'precache' });
  return { photos: urls.length };
}
