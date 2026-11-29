import { describe, expect, it } from 'vitest';
import { buildBom, poMessage } from '../shared/purchasing';
import type { BomQuote } from '../shared/purchasing';
import type { Category, Product, QuoteLine } from '../shared/types';

const cat = (id: string, role: Category['role'], label = id): Category => ({ id, label, icon: 'Box', group: 'solar', role, fields: [], sort: 0 });
const prod = (id: string, p: Partial<Product> = {}): Product => ({
  id,
  categoryId: 'inv',
  sku: id.toUpperCase(),
  brand: 'Huawei',
  name: `Model ${id}`,
  description: '',
  specs: {},
  unit: 'Adet',
  photo: '',
  salePrice: 100,
  saleCurrency: 'USD',
  vatRate: 20,
  active: true,
  priceUpdatedAt: null,
  updatedAt: null,
  version: 1,
  costPrice: 70,
  costCurrency: 'USD',
  supplierId: 'sup1',
  ...p,
});
let n = 0;
const ln = (p: Partial<QuoteLine>): QuoteLine => ({
  id: `l${++n}`,
  type: 'product',
  title: 'x',
  unit: 'Adet',
  qty: 1,
  unitPrice: 1,
  currency: 'USD',
  discountType: 'pct',
  discountValue: 0,
  vatRate: 20,
  ...p,
});

const categories = new Map([
  ['inv', cat('inv', 'inverter', 'İnverter')],
  ['pv', cat('pv', 'pv', 'Panel')],
  ['svc', cat('svc', 'service', 'İşçilik')],
]);
const products = new Map([
  ['p1', prod('p1')],
  ['p2', prod('p2', { categoryId: 'pv', brand: 'Jinko', supplierId: 'sup2', unit: 'Adet' })],
  ['p3', prod('p3', { categoryId: 'svc', unit: 'Hizmet', supplierId: null })],
]);

const quotes: BomQuote[] = [
  {
    id: 'q1',
    number: 'OSE-2026-0001',
    customerName: 'Ahmet',
    lines: [ln({ type: 'section', title: 'Panel', qty: 0 }), ln({ productId: 'p1', qty: 1 }), ln({ productId: 'p2', qty: 12 }), ln({ productId: 'p3', qty: 1 })],
  },
  {
    id: 'q2',
    number: 'OSE-2026-0002',
    customerName: 'Mehmet',
    lines: [ln({ productId: 'p2', qty: 8 }), ln({ productId: 'p2', qty: 2 }), ln({ type: 'custom', title: 'Solar kablo 6mm', unit: 'Metre', qty: 50 })],
  },
];

describe('buildBom', () => {
  it('aynı ürünü teklifler arasında toplar, kaynak teklifleri tutar', () => {
    const bom = buildBom(quotes, products, categories);
    const panel = bom.find((b) => b.productId === 'p2')!;
    expect(panel.qty).toBe(22);
    expect(panel.sources).toEqual([
      { quoteId: 'q1', number: 'OSE-2026-0001', customerName: 'Ahmet', qty: 12 },
      { quoteId: 'q2', number: 'OSE-2026-0002', customerName: 'Mehmet', qty: 10 },
    ]);
    expect(panel.supplierId).toBe('sup2');
  });

  it('bölüm başlıklarını, hizmetleri ve (varsayılan olarak) serbest kalemleri dışarıda bırakır', () => {
    const bom = buildBom(quotes, products, categories);
    expect(bom.map((b) => b.productId)).toEqual(['p1', 'p2']);
  });

  it('istenirse serbest kalem ve hizmetleri de ekler', () => {
    const bom = buildBom(quotes, products, categories, { includeCustom: true, includeServices: true });
    expect(bom).toHaveLength(4);
    const cable = bom.find((b) => b.model === 'Solar kablo 6mm')!;
    expect(cable.qty).toBe(50);
    expect(cable.unit).toBe('Metre');
    expect(cable.supplierId).toBeNull();
  });

  it('maliyeti sadece istenirse ekler', () => {
    expect(buildBom(quotes, products, categories)[0].unitCost).toBeUndefined();
    expect(buildBom(quotes, products, categories, { withCost: true })[0].unitCost).toBe(70);
  });

  it('ondalıklı miktarları kayan nokta hatası olmadan toplar', () => {
    const q: BomQuote[] = [{ id: 'q', number: 'N', customerName: '', lines: [ln({ productId: 'p1', qty: 0.1 }), ln({ productId: 'p1', qty: 0.2 })] }];
    expect(buildBom(q, products, categories)[0].qty).toBe(0.3);
  });

  it('miktarı 0 olan satırları atlar', () => {
    const q: BomQuote[] = [{ id: 'q', number: 'N', customerName: '', lines: [ln({ productId: 'p1', qty: 0 })] }];
    expect(buildBom(q, products, categories)).toEqual([]);
  });
});

describe('poMessage', () => {
  it('tedarikçiye okunaklı sipariş metni üretir', () => {
    const msg = poMessage({
      company: 'OSE TEKNOLOJİ',
      supplierName: 'Solar Dağıtım',
      contact: 'Ali Bey',
      number: 'SAS-2026-0003',
      items: [
        { sku: 'SUN2000', brand: 'Huawei', model: 'SUN2000-10KTL', unit: 'Adet', qty: 2 },
        { sku: '', brand: '', model: 'Kablo', unit: 'Metre', qty: 12.5 },
        { sku: 'X', brand: 'Y', model: 'Z', unit: 'Adet', qty: 0 },
      ],
    });
    expect(msg).toContain('Merhaba Ali Bey,');
    expect(msg).toContain('(SAS-2026-0003)');
    expect(msg).toContain('1) Huawei SUN2000-10KTL [SUN2000] – 2 Adet');
    expect(msg).toContain('2) Kablo – 12,5 Metre');
    expect(msg).not.toContain('3) Y Z');
  });
});
