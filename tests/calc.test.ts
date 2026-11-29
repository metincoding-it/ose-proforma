import { describe, expect, it } from 'vitest';
import { calcQuote, convert, displayLine, marginFromPrices, priceFromMargin, round2 } from '../shared/calc';
import type { CalcInput } from '../shared/calc';
import type { Currency, QuoteLine, Rates } from '../shared/types';

// ---------------- yardımcılar ----------------

let seq = 0;
const line = (p: Partial<QuoteLine> = {}): QuoteLine => ({
  id: `l${++seq}`,
  type: 'product',
  title: 'Kalem',
  unit: 'Adet',
  qty: 1,
  unitPrice: 0,
  currency: 'TRY',
  discountType: 'pct',
  discountValue: 0,
  vatRate: 20,
  ...p,
});
const section = (title = 'Bölüm'): QuoteLine => line({ type: 'section', title, qty: 0, unitPrice: 0 });

const RATES: Rates = { TRY: 1, USD: 40, EUR: 45 };
const quote = (lines: QuoteLine[], over: Partial<CalcInput> = {}): CalcInput => ({
  lines,
  currency: 'TRY',
  rates: RATES,
  generalDiscountType: 'pct',
  generalDiscountValue: 0,
  ...over,
});
const totals = (lines: QuoteLine[], over: Partial<CalcInput> = {}) => calcQuote(quote(lines, over)).totals;

// ---------------- yuvarlama & kur ----------------

describe('round2', () => {
  it('kayan nokta hatasında kuruşu doğru yuvarlar', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(99.999)).toBe(100);
    expect(round2(-1.234)).toBe(-1.23);
  });
});

describe('convert (çoklu kur)', () => {
  it('aynı para biriminde değeri değiştirmez', () => {
    expect(convert(123.45, 'USD', 'USD', RATES)).toBe(123.45);
  });
  it('döviz → TL ve TL → döviz çevirir', () => {
    expect(convert(100, 'USD', 'TRY', RATES)).toBe(4000);
    expect(convert(4500, 'TRY', 'EUR', RATES)).toBe(100);
  });
  it('çapraz kuru TL üzerinden hesaplar (USD → EUR)', () => {
    expect(convert(90, 'USD', 'EUR', RATES)).toBeCloseTo(80, 10);
  });
  it('kur girilmemişse 0 döner (sessizce yanlış değer üretmez)', () => {
    expect(convert(100, 'USD', 'TRY', { TRY: 1, USD: 0, EUR: 45 })).toBe(0);
  });
});

// ---------------- KDV ----------------

describe('KDV', () => {
  it('tek oranlı basit teklif', () => {
    const t = totals([line({ qty: 2, unitPrice: 100 })]);
    expect(t.gross).toBe(200);
    expect(t.net).toBe(200);
    expect(t.vat).toBe(40);
    expect(t.grand).toBe(240);
    expect(t.vatBreakdown).toEqual([{ rate: 20, base: 200, vat: 40 }]);
  });

  it('karışık KDV oranlarını ayrı ayrı döker ve büyükten küçüğe sıralar', () => {
    const t = totals([
      line({ unitPrice: 500, vatRate: 10 }),
      line({ unitPrice: 300, vatRate: 0 }),
      line({ unitPrice: 1000, vatRate: 20 }),
      line({ unitPrice: 50, vatRate: 1 }),
    ]);
    expect(t.net).toBe(1850);
    expect(t.vat).toBe(250.5);
    expect(t.grand).toBe(2100.5);
    expect(t.vatBreakdown).toEqual([
      { rate: 20, base: 1000, vat: 200 },
      { rate: 10, base: 500, vat: 50 },
      { rate: 1, base: 50, vat: 0.5 },
      { rate: 0, base: 300, vat: 0 },
    ]);
  });

  it('aynı oranlı satırları tek dökümde birleştirir', () => {
    const t = totals([line({ unitPrice: 100 }), line({ unitPrice: 50 })]);
    expect(t.vatBreakdown).toEqual([{ rate: 20, base: 150, vat: 30 }]);
  });

  it('KDV dahil gösterimde satır toplamlarının toplamı genel toplama eşittir', () => {
    const lines = [line({ qty: 3, unitPrice: 333.33, vatRate: 20 }), line({ qty: 7, unitPrice: 12.5, vatRate: 10, discountValue: 5 }), line({ unitPrice: 99.99, vatRate: 1 })];
    const r = calcQuote(quote(lines, { generalDiscountValue: 3 }));
    const sum = r.lines.reduce((s, l, i) => s + displayLine(l, lines[i].qty, lines[i].vatRate, 'included').lineTotal, 0);
    expect(sum).toBeCloseTo(r.totals.grand, 1);
  });

  it('KDV hariç gösterimde satır toplamlarının toplamı ara toplama (net) eşittir', () => {
    const lines = [line({ qty: 2, unitPrice: 150 }), line({ unitPrice: 80, vatRate: 10 })];
    const r = calcQuote(quote(lines, { generalDiscountType: 'amt', generalDiscountValue: 38 }));
    const sum = r.lines.reduce((s, l, i) => s + displayLine(l, lines[i].qty, lines[i].vatRate, 'excluded').lineTotal, 0);
    expect(sum).toBeCloseTo(r.totals.net, 6);
  });
});

// ---------------- İSKONTO ----------------

describe('kalem iskontosu', () => {
  it('yüzde iskonto', () => {
    const t = totals([line({ qty: 10, unitPrice: 50, discountValue: 10 })]);
    expect(t.lineDiscount).toBe(50);
    expect(t.net).toBe(450);
    expect(t.vat).toBe(90);
    expect(t.grand).toBe(540);
  });

  it('tutar iskontosu satır brütünü aşamaz', () => {
    const t = totals([line({ unitPrice: 100, discountType: 'amt', discountValue: 150 })]);
    expect(t.lineDiscount).toBe(100);
    expect(t.net).toBe(0);
    expect(t.grand).toBe(0);
  });

  it('%100 üzeri iskonto %100 ile sınırlanır', () => {
    const t = totals([line({ unitPrice: 100, discountValue: 250 })]);
    expect(t.net).toBe(0);
  });

  it('negatif iskonto yok sayılır', () => {
    const t = totals([line({ unitPrice: 100, discountValue: -20 })]);
    expect(t.lineDiscount).toBe(0);
    expect(t.net).toBe(100);
  });
});

describe('genel iskonto', () => {
  it('yüzde genel iskonto KDV oranlarına orantılı dağıtılır', () => {
    const t = totals([line({ unitPrice: 1000, vatRate: 20 }), line({ unitPrice: 1000, vatRate: 10 })], { generalDiscountValue: 10 });
    expect(t.generalDiscount).toBe(200);
    expect(t.net).toBe(1800);
    expect(t.vatBreakdown).toEqual([
      { rate: 20, base: 900, vat: 180 },
      { rate: 10, base: 900, vat: 90 },
    ]);
    expect(t.grand).toBe(2070);
  });

  it('kalem iskontosundan SONRA uygulanır', () => {
    const t = totals([line({ unitPrice: 1000, discountValue: 10 }), line({ unitPrice: 100 })], { generalDiscountType: 'amt', generalDiscountValue: 100 });
    expect(t.lineDiscount).toBe(100);
    expect(t.generalDiscount).toBe(100);
    expect(t.discountTotal).toBe(200);
    expect(t.net).toBe(900);
    expect(t.vat).toBe(180);
    expect(t.grand).toBe(1080);
  });

  it('tutar genel iskonto ara toplamı aşamaz', () => {
    const t = totals([line({ unitPrice: 300 })], { generalDiscountType: 'amt', generalDiscountValue: 500 });
    expect(t.generalDiscount).toBe(300);
    expect(t.net).toBe(0);
    expect(t.grand).toBe(0);
  });

  it('boş teklifte genel iskonto hata vermez', () => {
    const t = totals([], { generalDiscountValue: 10 });
    expect(t).toMatchObject({ gross: 0, net: 0, vat: 0, grand: 0, generalDiscount: 0, effectiveDiscountPct: 0 });
    expect(t.vatBreakdown).toEqual([]);
  });

  it('satır bazında genel iskonto payı ve KDV’si döner', () => {
    const r = calcQuote(quote([line({ unitPrice: 300 }), line({ unitPrice: 100 })], { generalDiscountValue: 25 }));
    expect(r.lines[0].generalDiscount).toBeCloseTo(75, 10);
    expect(r.lines[1].generalDiscount).toBeCloseTo(25, 10);
    expect(r.lines[0].net).toBeCloseTo(225, 10);
    expect(r.lines[0].total).toBeCloseTo(270, 10);
  });
});

// ---------------- ÇOKLU KUR ----------------

describe('çoklu kur', () => {
  it('TL teklifte USD ve EUR kalemleri TL’ye çevrilir', () => {
    const t = totals([line({ unitPrice: 100, currency: 'USD' }), line({ qty: 2, unitPrice: 10, currency: 'EUR' })]);
    expect(t.net).toBe(4900);
    expect(t.grand).toBe(5880);
    expect(t.grandTry).toBe(5880);
  });

  it('USD teklifte TL ve EUR kalemleri USD’ye çevrilir; TL karşılıkları doğru', () => {
    const t = totals([line({ unitPrice: 4000, currency: 'TRY' }), line({ unitPrice: 10, currency: 'EUR' })], { currency: 'USD' });
    expect(t.net).toBe(111.25);
    expect(t.vat).toBe(22.25);
    expect(t.grand).toBe(133.5);
    expect(t.netTry).toBe(4450);
    expect(t.grandTry).toBe(5340);
  });

  it('TRY kuru dışarıdan farklı gelse bile 1 kabul edilir', () => {
    const t = totals([line({ unitPrice: 100, currency: 'TRY' })], { rates: { TRY: 5, USD: 40, EUR: 45 } });
    expect(t.net).toBe(100);
  });

  it('satırın birim fiyatı teklif para birimine çevrilmiş döner', () => {
    const r = calcQuote(quote([line({ unitPrice: 4000, currency: 'TRY' })], { currency: 'USD' }));
    expect(r.lines[0].unitPrice).toBe(100);
  });
});

// ---------------- MALİYET & KÂR ----------------

describe('maliyet ve kâr marjı', () => {
  it('aynı para biriminde kâr ve marj', () => {
    const t = totals([line({ qty: 2, unitPrice: 100, currency: 'USD', unitCost: 70, costCurrency: 'USD' })], { currency: 'USD' });
    expect(t.cost).toBe(140);
    expect(t.profit).toBe(60);
    expect(t.marginPct).toBe(30);
    expect(t.profitTry).toBe(2400);
    expect(t.costMissing).toBe(0);
  });

  it('maliyet farklı para biriminde olsa da teklif birimine çevrilir', () => {
    const t = totals([line({ unitPrice: 100, currency: 'USD', unitCost: 2800, costCurrency: 'TRY' })], { currency: 'USD' });
    expect(t.cost).toBe(70);
    expect(t.profit).toBe(30);
  });

  it('kâr, iskontolar düşüldükten sonraki net üzerinden hesaplanır (KDV hariç)', () => {
    const t = totals([line({ unitPrice: 1000, unitCost: 600, costCurrency: 'TRY', discountValue: 10 })], { generalDiscountValue: 10 });
    expect(t.net).toBe(810);
    expect(t.profit).toBe(210);
    expect(t.marginPct).toBe(25.93);
  });

  it('maliyeti girilmemiş kalemleri sayar (bölüm başlıkları hariç)', () => {
    const t = totals([section(), line({ unitPrice: 10, unitCost: 5, costCurrency: 'TRY' }), line({ type: 'custom', unitPrice: 10 }), line({ unitPrice: 10 })]);
    expect(t.costMissing).toBe(2);
  });

  it('net sıfırsa marj 0 döner (sıfıra bölme yok)', () => {
    const t = totals([line({ unitPrice: 100, discountValue: 100, unitCost: 50, costCurrency: 'TRY' })]);
    expect(t.marginPct).toBe(0);
    expect(t.profit).toBe(-50);
  });

  it('priceFromMargin: maliyet + kâr %', () => {
    expect(priceFromMargin(100, 25)).toBe(125);
    expect(priceFromMargin(33.33, 15)).toBe(38.33);
    expect(priceFromMargin(80, 0)).toBe(80);
  });

  it('marginFromPrices: farklı para birimleri arasında marj', () => {
    expect(marginFromPrices(100, 5000, RATES, 'USD', 'TRY')).toBe(25);
    expect(marginFromPrices(100, 90, RATES, 'USD', 'USD')).toBe(-10);
    expect(marginFromPrices(0, 100, RATES, 'USD', 'USD')).toBeNull();
  });

  it('priceFromMargin ile marginFromPrices birbirinin tersidir', () => {
    for (const [cost, m] of [
      [100, 35],
      [1234.5, 18],
      [7.2, 60],
    ]) {
      expect(marginFromPrices(cost, priceFromMargin(cost, m), RATES, 'USD', 'USD')).toBeCloseTo(m, 1);
    }
  });
});

// ---------------- LİSTE FİYATI / EFEKTİF İSKONTO ----------------

describe('efektif iskonto (yönetici onayı eşiği)', () => {
  it('liste fiyatının altına inilen tutarı yüzde olarak verir', () => {
    const t = totals([line({ unitPrice: 100, listPrice: 120 })]);
    expect(t.listGross).toBe(120);
    expect(t.effectiveDiscountPct).toBe(16.67);
  });

  it('liste fiyatı yoksa birim fiyat liste kabul edilir', () => {
    const t = totals([line({ unitPrice: 100, discountValue: 10 })], { generalDiscountValue: 10 });
    expect(t.effectiveDiscountPct).toBe(19);
  });

  it('liste fiyatının üstünde satışta efektif iskonto negatife düşmez', () => {
    const t = totals([line({ unitPrice: 150, listPrice: 100 })]);
    expect(t.effectiveDiscountPct).toBe(0);
  });
});

// ---------------- BÖLÜMLER & GÖSTERİM ----------------

describe('bölüm başlıkları ve satır gösterimi', () => {
  it('bölüm satırı tutar taşımaz', () => {
    const s = section();
    s.qty = 5;
    s.unitPrice = 999;
    const r = calcQuote(quote([s, line({ unitPrice: 10 })]));
    expect(r.lines[0].net).toBe(0);
    expect(r.totals.net).toBe(10);
  });

  it('displayLine KDV dahil modda birim ve satırı KDV ile çarpar', () => {
    const r = calcQuote(quote([line({ qty: 4, unitPrice: 25, discountValue: 20 })]));
    const d = displayLine(r.lines[0], 4, 20, 'included');
    expect(d.unitList).toBeCloseTo(30, 10);
    expect(d.unitNet).toBeCloseTo(24, 10);
    expect(d.lineTotal).toBeCloseTo(96, 10);
    expect(d.hasDiscount).toBe(true);
  });

  it('displayLine miktar 0 iken sıfıra bölmez', () => {
    const r = calcQuote(quote([line({ qty: 0, unitPrice: 25 })]));
    expect(displayLine(r.lines[0], 0, 20, 'excluded').unitNet).toBe(0);
  });

  it('metin olarak gelen sayıları da hesaplar', () => {
    const t = totals([line({ qty: '3' as unknown as number, unitPrice: '10.5' as unknown as number })]);
    expect(t.net).toBe(31.5);
  });
});

// ---------------- TUTARLILIK (rastgele teklifler) ----------------

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe('tutarlılık – 2000 rastgele teklif', () => {
  it('her teklifte net + KDV = genel toplam, KDV dökümü ve satır toplamları tutar', () => {
    const rand = rng(42);
    const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
    const curs: Currency[] = ['TRY', 'USD', 'EUR'];
    const failures: string[] = [];

    for (let n = 0; n < 2000; n++) {
      const lines: QuoteLine[] = Array.from({ length: 1 + Math.floor(rand() * 12) }, () =>
        rand() < 0.1
          ? section()
          : line({
              qty: Math.round(rand() * 50 * 100) / 100,
              unitPrice: Math.round(rand() * 5000 * 100) / 100,
              currency: pick(curs),
              vatRate: pick([0, 1, 10, 20]),
              discountType: rand() < 0.5 ? 'pct' : 'amt',
              discountValue: rand() < 0.6 ? 0 : Math.round(rand() * 60 * 100) / 100,
              unitCost: rand() < 0.3 ? null : Math.round(rand() * 3000 * 100) / 100,
              costCurrency: pick(curs),
            })
      );
      const input = quote(lines, {
        currency: pick(curs),
        rates: { TRY: 1, USD: 30 + rand() * 15, EUR: 33 + rand() * 15 },
        generalDiscountType: rand() < 0.5 ? 'pct' : 'amt',
        generalDiscountValue: rand() < 0.5 ? 0 : Math.round(rand() * 30 * 100) / 100,
      });
      const r = calcQuote(input);
      const t = r.totals;
      const tol = 0.011 * Math.max(1, lines.length);
      const check = (ok: boolean, msg: string) => {
        if (!ok) failures.push(`#${n} ${msg}: ${JSON.stringify({ input, t })}`);
      };
      const base = t.vatBreakdown.reduce((s, x) => s + x.base, 0);
      const vat = t.vatBreakdown.reduce((s, x) => s + x.vat, 0);
      const lineSum = r.lines.reduce((s, l) => s + l.total, 0);
      check(Number.isFinite(t.grand), 'sonlu toplam');
      check(Math.abs(t.grand - (t.net + t.vat)) <= 0.011, 'genel toplam = net + KDV');
      check(Math.abs(t.gross - t.discountTotal - t.net) <= tol, 'brüt − iskonto = net');
      check(Math.abs(base - t.net) <= tol, 'KDV matrahları toplamı = net');
      check(Math.abs(vat - t.vat) <= tol, 'KDV dökümü toplamı = KDV');
      check(t.net >= -0.001 && t.vat >= -0.001, 'negatif tutar yok');
      check(t.discountTotal <= t.gross + 0.011, 'iskonto ≤ brüt');
      check(t.effectiveDiscountPct >= 0 && t.effectiveDiscountPct <= 100, 'efektif iskonto 0–100');
      check(Math.abs(lineSum - t.grand) <= tol, 'satır toplamları = genel toplam');
      if (failures.length > 5) break;
    }
    expect(failures).toEqual([]);
  });
});
