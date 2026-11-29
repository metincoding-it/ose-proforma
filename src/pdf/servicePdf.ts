// Servis / bakım / kurulum formu – müşteri imzalı A4 PDF
import type { AppSettings, Customer, Device, ServiceRecord } from '../../shared/types';
import { SERVICE_KIND_LABEL, SERVICE_RESULT_LABEL } from '../../shared/types';
import { createDoc, CW, M, PH, LINE, MUTED, SOFT, dateTr, safeName } from './docBase';
import { loadImage, drawContain } from './quotePdf';

export async function buildServicePdf(input: { record: ServiceRecord; devices: Device[]; customer: Customer | null; settings: AppSettings }): Promise<Blob> {
  const { record: r, devices, customer, settings } = input;
  const company = settings.company;
  const ctx = await createDoc(company, settings.quote.accentColor, { title: `${r.number} – Servis Formu` });
  const { doc, font, autoTable } = ctx;

  let y = await ctx.header('SERVİS FORMU', [
    ['Form No', r.number],
    ['Tarih', dateTr(r.date)],
    ['İşlem', SERVICE_KIND_LABEL[r.kind]],
  ]);

  const half = (CW - 6) / 2;
  const c = customer;
  const b1 = ctx.infoBox(M, y, half, 'Müşteri', [
    ['Firma / Ad', c ? c.company || c.name : r.customerName || ''],
    ['Yetkili', c && c.company ? c.name : ''],
    ['Telefon', c?.phone || ''],
    ['Adres', c ? [c.address, c.city].filter(Boolean).join(', ') : ''],
  ]);
  const b2 = ctx.infoBox(M + half + 6, y, half, 'Servis', [
    ['Teknisyen', r.technician],
    ['Kapsam', r.underWarranty ? 'Garanti kapsamında' : 'Garanti dışı / ücretli'],
    ['Sonuç', SERVICE_RESULT_LABEL[r.result]],
  ]);
  y = Math.max(b1, b2) + 6;

  if (devices.length) {
    font('bold', 9.5);
    doc.text('Cihazlar', M, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['Cihaz', 'Marka / Model', 'Seri No', 'Konum', 'Garanti bitiş']],
      body: devices.map((d) => [d.categoryLabel || '–', [d.brand, d.model].filter(Boolean).join(' '), d.serialNo || '–', d.location || '–', dateTr(d.warrantyUntil)]),
      margin: { left: M, right: M, bottom: 20 },
      styles: { font: 'Inter', fontSize: 8.3, cellPadding: 2, lineColor: LINE, lineWidth: 0.2, textColor: [15, 23, 42] },
      headStyles: { font: 'Inter', fontStyle: 'bold', fillColor: ctx.accent, textColor: [255, 255, 255], fontSize: 8 },
      alternateRowStyles: { fillColor: SOFT },
      columnStyles: { 2: { font: 'Inter', fontStyle: 'bold' }, 4: { cellWidth: 24 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }

  const block = (title: string, text: string) => {
    if (!text) return;
    const lines = doc.splitTextToSize(text, CW - 8) as string[];
    const h = 9 + lines.length * 4.3;
    y = ctx.ensure(y, Math.min(h, 60));
    doc.setDrawColor(...LINE);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(M, y, CW, h, 2, 2, 'S');
    font('bold', 7.5, ctx.accent);
    doc.text(title.toLocaleUpperCase('tr'), M + 4, y + 5.5);
    font('normal', 9);
    doc.text(lines, M + 4, y + 10.5);
    y += h + 5;
  };
  block(r.kind === 'fault' ? 'Arıza / Müşteri şikâyeti' : 'Talep', r.complaint);
  block('Yapılan işlemler', r.workDone);

  if (r.parts.length) {
    y = ctx.ensure(y, 25);
    font('bold', 9.5);
    doc.text('Kullanılan / değiştirilen parçalar', M, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['Parça', 'Adet', 'Seri No']],
      body: r.parts.map((p) => [p.name, String(p.qty), p.serialNo || '–']),
      margin: { left: M, right: M, bottom: 20 },
      styles: { font: 'Inter', fontSize: 8.3, cellPadding: 2, lineColor: LINE, lineWidth: 0.2 },
      headStyles: { font: 'Inter', fontStyle: 'bold', fillColor: SOFT, textColor: [15, 23, 42] },
      columnStyles: { 1: { cellWidth: 16, halign: 'right' }, 2: { cellWidth: 46 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }

  // İmzalar – her zaman sayfanın altına yakın, birlikte
  const sigH = 52;
  y = ctx.ensure(y, sigH);
  y = Math.max(y, PH - 18 - sigH);
  if (settings.service.formFooter) {
    font('normal', 8, MUTED);
    const t = doc.splitTextToSize(settings.service.formFooter, CW) as string[];
    doc.text(t, M, y);
    y += t.length * 3.8 + 3;
  }
  const boxW = (CW - 8) / 2;
  const sigBox = async (x: number, title: string, name: string, img?: string) => {
    doc.setDrawColor(...LINE);
    doc.roundedRect(x, y, boxW, 38, 2, 2, 'S');
    font('bold', 7.5, ctx.accent);
    doc.text(title.toLocaleUpperCase('tr'), x + 4, y + 5.5);
    if (img) {
      const li = await loadImage(img, { png: true, max: 600 });
      if (li) drawContain(doc, li, x + 6, y + 8, boxW - 12, 20);
    }
    doc.setDrawColor(...LINE);
    doc.line(x + 6, y + 30, x + boxW - 6, y + 30);
    font('semibold', 8.5);
    doc.text(name || '', x + boxW / 2, y + 35, { align: 'center' });
  };
  await sigBox(M, 'Servis teknisyeni', r.technician, r.technicianSignature);
  await sigBox(M + boxW + 8, 'Müşteri onayı', r.signedName, r.signature);

  ctx.footer();
  return doc.output('blob');
}

export const servicePdfName = (r: ServiceRecord) => `${r.number}_${safeName(r.customerName || 'Musteri')}.pdf`;
