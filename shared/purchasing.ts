// Onaylı tekliflerden malzeme ihtiyaç listesi (BOM) üretimi – sunucu ve testler ortak kullanır
import type { BomItem, Category, Currency, Product, QuoteLine } from './types';

export interface BomQuote {
  id: string;
  number: string;
  customerName: string;
  lines: QuoteLine[];
}

export interface BomOptions {
  /** Kataloğa bağlı olmayan serbest kalemleri de ekle */
  includeCustom?: boolean;
  /** İşçilik / hizmet kategorilerini de ekle */
  includeServices?: boolean;
  /** Maliyet bilgisini ekle (sadece admin) */
  withCost?: boolean;
}

export const SERVICE_ROLES = new Set(['service', 'ws-service', 'el-service']);
const SERVICE_UNITS = new Set(['hizmet', 'saat', 'gün', 'gun']);

const normKey = (s: string) =>
  (s || '')
    .toLocaleLowerCase('tr')
    .replace(/\s+/g, ' ')
    .trim();

/** Bir teklif satırının satın alınacak malzeme olup olmadığı */
export function isPurchasable(l: QuoteLine, product: Product | undefined, category: Category | undefined, opts: BomOptions = {}): boolean {
  if (l.type === 'section') return false;
  if (!(Number(l.qty) > 0)) return false;
  if (l.type === 'custom' || !product) {
    if (!opts.includeCustom) return false;
  }
  if (!opts.includeServices) {
    if (category && SERVICE_ROLES.has(category.role)) return false;
    if (SERVICE_UNITS.has(normKey(product?.unit || l.unit))) return false;
  }
  return true;
}

export function buildBom(
  quotes: BomQuote[],
  products: Map<string, Product>,
  categories: Map<string, Category>,
  opts: BomOptions = {}
): BomItem[] {
  const map = new Map<string, BomItem>();
  for (const q of quotes) {
    for (const l of q.lines) {
      const p = l.productId ? products.get(l.productId) : undefined;
      const cat = p ? categories.get(p.categoryId) : undefined;
      if (!isPurchasable(l, p, cat, opts)) continue;
      const qty = Number(l.qty) || 0;
      const key = p ? `p:${p.id}` : l.sku ? `s:${normKey(l.sku)}` : `t:${normKey(l.title)}`;
      let item = map.get(key);
      if (!item) {
        item = {
          key,
          productId: p?.id ?? null,
          sku: p?.sku || l.sku || '',
          brand: p?.brand || '',
          model: p ? p.name : l.title,
          unit: p?.unit || l.unit || 'Adet',
          categoryLabel: cat?.label || l.category || (l.type === 'custom' ? 'Serbest kalem' : ''),
          supplierId: p?.supplierId ?? null,
          qty: 0,
          sources: [],
        };
        if (opts.withCost) {
          // Güncel katalog maliyeti; ürün yoksa teklifteki maliyet
          item.unitCost = p ? (p.costPrice ?? null) : (l.unitCost ?? null);
          item.costCurrency = (p ? p.costCurrency : l.costCurrency) as Currency | undefined;
        }
        map.set(key, item);
      }
      item.qty = Math.round((item.qty + qty) * 1000) / 1000;
      const src = item.sources.find((s) => s.quoteId === q.id);
      if (src) src.qty = Math.round((src.qty + qty) * 1000) / 1000;
      else item.sources.push({ quoteId: q.id, number: q.number, customerName: q.customerName, qty });
    }
  }
  return [...map.values()].sort(
    (a, b) => (a.supplierId || '~').localeCompare(b.supplierId || '~') || a.categoryLabel.localeCompare(b.categoryLabel, 'tr') || `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, 'tr')
  );
}

/** Tedarikçiye gönderilecek WhatsApp / e-posta metni */
export function poMessage(opts: {
  company: string;
  supplierName: string;
  contact?: string;
  number?: string;
  items: { sku: string; brand: string; model: string; unit: string; qty: number }[];
  note?: string;
}): string {
  const qtyFmt = (v: number) => String(Math.round(v * 1000) / 1000).replace('.', ',');
  const rows = opts.items
    .filter((i) => i.qty > 0)
    .map((i, n) => `${n + 1}) ${[i.brand, i.model].filter(Boolean).join(' ')}${i.sku ? ` [${i.sku}]` : ''} – ${qtyFmt(i.qty)} ${i.unit}`);
  return [
    `Merhaba${opts.contact ? ' ' + opts.contact : ''},`,
    '',
    `${opts.company} olarak aşağıdaki ürünler için sipariş${opts.number ? ` (${opts.number})` : ''} vermek istiyoruz:`,
    '',
    ...rows,
    '',
    opts.note ? `Not: ${opts.note}\n` : '',
    'Fiyat, stok ve teslim tarihi bilgisini rica ederiz. Teşekkürler.',
  ]
    .filter((x, i, a) => !(x === '' && a[i - 1] === ''))
    .join('\n')
    .trim();
}
