// Satın alma siparişi dışa aktarımı: PDF (tedarikçiye), Excel (tüm tedarikçiler), WhatsApp / e-posta metni
import type { CompanySettings, Currency, PoItem, Supplier } from '../../../shared/types';
import { CURRENCY_SYMBOL } from '../../../shared/types';
import { poMessage } from '../../../shared/purchasing';

export interface PoDoc {
  number?: string;
  date: string;
  supplier: Pick<Supplier, 'name' | 'contact' | 'phone' | 'email'>;
  items: PoItem[];
  note?: string;
  quoteNumbers: string[];
  showPrices: boolean;
}

const nf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
const money = (v: number, c: Currency) => (c === 'TRY' ? `${nf.format(v)} ₺` : `${CURRENCY_SYMBOL[c]}${nf.format(v)}`);

/** Kalemleri para birimine göre toplar (alış fiyatı girilmiş olanlar) */
export function poTotals(items: PoItem[]) {
  const m = new Map<Currency, number>();
  for (const i of items) if (i.unitCost != null && i.costCurrency) m.set(i.costCurrency, (m.get(i.costCurrency) || 0) + i.unitCost * i.qty);
  return [...m.entries()];
}

export async function buildPoPdf(po: PoDoc, company: CompanySettings, accent: string): Promise<Blob> {
  const { createDoc, M, CW, MUTED, LINE, SOFT, dateTr } = await import('../../pdf/docBase');
  const ctx = await createDoc(company, accent, { title: `${po.number || 'Satın Alma Siparişi'} – ${po.supplier.name}` });
  const { doc, font, autoTable } = ctx;
  let y = await ctx.header('SATIN ALMA SİPARİŞİ', [
    ['Sipariş No', po.number || 'Taslak'],
    ['Tarih', dateTr(po.date)],
    ...(po.quoteNumbers.length ? ([['Proje', po.quoteNumbers.slice(0, 3).join(', ') + (po.quoteNumbers.length > 3 ? ` +${po.quoteNumbers.length - 3}` : '')]] as [string, string][]) : []),
  ]);
  const half = (CW - 6) / 2;
  const b1 = ctx.infoBox(M, y, half, 'Tedarikçi', [
    ['Firma', po.supplier.name],
    ['Yetkili', po.supplier.contact],
    ['Telefon', po.supplier.phone],
    ['E-posta', po.supplier.email],
  ]);
  const b2 = ctx.infoBox(M + half + 6, y, half, 'Sipariş veren', [
    ['Firma', company.title || company.name],
    ['Telefon', company.phone],
    ['E-posta', company.email],
    ['Vergi', company.taxOffice && company.taxNo ? `${company.taxOffice} / ${company.taxNo}` : ''],
  ]);
  y = Math.max(b1, b2) + 6;

  const head = ['#', 'Stok Kodu', 'Marka', 'Model / Ürün', 'Miktar', 'Birim', ...(po.showPrices ? ['Birim Fiyat', 'Tutar'] : [])];
  const body = po.items.map((i, n) => [
    String(n + 1),
    i.sku || '–',
    i.brand || '–',
    i.note ? `${i.model}\n${i.note}` : i.model,
    qf.format(i.qty),
    i.unit,
    ...(po.showPrices ? [i.unitCost != null && i.costCurrency ? money(i.unitCost, i.costCurrency) : '–', i.unitCost != null && i.costCurrency ? money(i.unitCost * i.qty, i.costCurrency) : '–'] : []),
  ]);
  autoTable(doc, {
    startY: y,
    head: [head],
    body,
    margin: { left: M, right: M, bottom: 20 },
    styles: { font: 'Inter', fontSize: 8.5, cellPadding: 2.2, textColor: [15, 23, 42], lineColor: LINE, lineWidth: 0.2 },
    headStyles: { font: 'Inter', fontStyle: 'bold', fillColor: ctx.accent, textColor: [255, 255, 255], fontSize: 8 },
    alternateRowStyles: { fillColor: SOFT },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 28 },
      2: { cellWidth: 24 },
      4: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 14 },
      ...(po.showPrices ? { 6: { cellWidth: 24, halign: 'right' }, 7: { cellWidth: 26, halign: 'right' } } : {}),
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

  const totalQty = po.items.reduce((s, i) => s + i.qty, 0);
  font('semibold', 8.5, MUTED);
  doc.text(`${po.items.length} kalem • toplam ${qf.format(totalQty)} birim`, M, y + 2);
  if (po.showPrices) {
    let ty = y + 2;
    for (const [c, v] of poTotals(po.items)) {
      font('bold', 10);
      doc.text(`Toplam (KDV hariç): ${money(v, c)}`, M + CW, ty, { align: 'right' });
      ty += 5;
    }
    y = Math.max(y + 6, ty);
  } else y += 8;

  if (po.note) {
    y = ctx.ensure(y, 20);
    font('bold', 8.5);
    doc.text('Not', M, y);
    font('normal', 8.5);
    const t = doc.splitTextToSize(po.note, CW);
    doc.text(t, M, y + 4.5);
    y += 6 + t.length * 4;
  }
  y = ctx.ensure(y + 4, 30);
  font('normal', 8, MUTED);
  doc.text(doc.splitTextToSize('Lütfen fiyat, stok durumu ve teslim tarihini teyit ediniz. Faturada sipariş numarasının belirtilmesini rica ederiz.', CW), M, y);
  y += 12;
  doc.setDrawColor(...LINE);
  doc.line(M + CW - 60, y + 14, M + CW, y + 14);
  font('semibold', 8, MUTED);
  doc.text('Onaylayan / Kaşe – İmza', M + CW - 30, y + 18.5, { align: 'center' });
  ctx.footer();
  return doc.output('blob');
}

export function poFileName(po: Pick<PoDoc, 'number' | 'supplier'>, ext: 'pdf' | 'xlsx') {
  const s = po.supplier.name
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .slice(0, 30);
  return `${po.number || 'Siparis'}_${s}.${ext}`;
}

/** Tüm tedarikçi siparişlerini tek Excel dosyasında: özet + her tedarikçiye bir sayfa */
export async function exportPoExcel(pos: PoDoc[], company: CompanySettings, fileName: string) {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default: typeof import('exceljs') }).default || mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name || 'OSE Proforma';
  const head = (ws: import('exceljs').Worksheet) => {
    const r = ws.getRow(ws.rowCount);
    r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111318' } };
  };

  const sum = wb.addWorksheet('Özet');
  sum.columns = [{ width: 30 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 40 }];
  sum.addRow([`${company.name} – Satın Alma Listesi`]).font = { bold: true, size: 14 };
  sum.addRow([`Oluşturma: ${new Date().toLocaleString('tr-TR')}`]);
  sum.addRow([]);
  sum.addRow(['Tedarikçi', 'Sipariş No', 'Kalem', 'Toplam Miktar', 'Projeler']);
  head(sum);
  for (const po of pos) sum.addRow([po.supplier.name, po.number || 'Taslak', po.items.length, po.items.reduce((s, i) => s + i.qty, 0), po.quoteNumbers.join(', ')]);

  const used = new Set<string>(['Özet']);
  for (const po of pos) {
    let name = po.supplier.name.slice(0, 28).replace(/[\\/?*[\]:]/g, '-') || 'Tedarikçi';
    while (used.has(name)) name = name.slice(0, 26) + '_' + used.size;
    used.add(name);
    const ws = wb.addWorksheet(name);
    ws.columns = [{ width: 5 }, { width: 18 }, { width: 16 }, { width: 46 }, { width: 10 }, { width: 9 }, ...(po.showPrices ? [{ width: 13 }, { width: 8 }, { width: 14 }] : [])];
    ws.addRow([`${po.supplier.name}${po.supplier.contact ? ' – ' + po.supplier.contact : ''}`]).font = { bold: true, size: 13 };
    ws.addRow([[po.supplier.phone, po.supplier.email].filter(Boolean).join(' • ')]);
    ws.addRow([`Sipariş: ${po.number || 'Taslak'}   Tarih: ${new Date(po.date).toLocaleDateString('tr-TR')}   Projeler: ${po.quoteNumbers.join(', ')}`]);
    ws.addRow([]);
    ws.addRow(['#', 'Stok Kodu', 'Marka', 'Model / Ürün', 'Miktar', 'Birim', ...(po.showPrices ? ['Birim Fiyat', 'Döviz', 'Tutar'] : [])]);
    head(ws);
    ws.views = [{ state: 'frozen', ySplit: 5 }];
    po.items.forEach((i, n) => {
      const r = ws.addRow([n + 1, i.sku, i.brand, i.note ? `${i.model} (${i.note})` : i.model, i.qty, i.unit, ...(po.showPrices ? [i.unitCost ?? '', i.costCurrency ?? '', null] : [])]);
      if (po.showPrices) {
        r.getCell(9).value = { formula: `IF(G${r.number}="","",E${r.number}*G${r.number})` };
        r.getCell(7).numFmt = '#,##0.00';
        r.getCell(9).numFmt = '#,##0.00';
      }
    });
    if (po.note) {
      ws.addRow([]);
      ws.addRow(['', 'Not:', po.note]);
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function poText(po: PoDoc, company: CompanySettings) {
  return poMessage({ company: company.name, supplierName: po.supplier.name, contact: po.supplier.contact, number: po.number, items: po.items, note: po.note });
}

export function mailtoLink(po: PoDoc, company: CompanySettings) {
  const subject = `Satın alma siparişi${po.number ? ' ' + po.number : ''} – ${company.name}`;
  return `mailto:${encodeURIComponent(po.supplier.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(poText(po, company))}`;
}
