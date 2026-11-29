// Satın alma siparişi ve servis formu gibi tek sayfalık iş belgeleri için ortak A4 iskeleti
import type { jsPDF as JsPDF } from 'jspdf';
import type { CompanySettings } from '../../shared/types';
import { drawContain, hexToRgb, loadFonts, loadImage } from './quotePdf';

export type Rgb = [number, number, number];
export const INK: Rgb = [15, 23, 42];
export const MUTED: Rgb = [100, 116, 139];
export const LINE: Rgb = [226, 232, 240];
export const SOFT: Rgb = [248, 250, 252];

export const PW = 210;
export const PH = 297;
export const M = 14;
export const CW = PW - M * 2;

export const dateTr = (iso?: string | null) => {
  if (!iso) return '–';
  const d = iso.length === 10 ? new Date(iso + 'T12:00:00') : new Date(iso);
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export interface DocCtx {
  doc: JsPDF;
  accent: Rgb;
  autoTable: typeof import('jspdf-autotable').default;
  font: (style: 'normal' | 'semibold' | 'bold' | 'heavy', size: number, color?: Rgb) => void;
  /** Üst antet + sağda başlık kutusu; içerik başlangıç y'sini döner */
  header: (title: string, meta: [string, string][]) => Promise<number>;
  /** Etiketli bilgi kutusu; kutunun alt y'sini döner */
  infoBox: (x: number, y: number, w: number, title: string, rows: [string, string][]) => number;
  footer: () => void;
  ensure: (y: number, need: number) => number;
}

export async function createDoc(company: CompanySettings, accentHex: string, meta: { title: string; subject?: string }): Promise<DocCtx> {
  const [{ jsPDF }, autoTableMod, fonts] = await Promise.all([import('jspdf'), import('jspdf-autotable'), loadFonts()]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  for (const [style, data] of Object.entries(fonts)) {
    doc.addFileToVFS(`Inter-${style}.ttf`, data);
    doc.addFont(`Inter-${style}.ttf`, 'Inter', style);
  }
  doc.setFont('Inter', 'normal');
  doc.setProperties({ title: meta.title, author: company.title || company.name, subject: meta.subject || meta.title, creator: 'OSE Proforma' });
  const accent = hexToRgb(accentHex || '#00b8e6');

  const font: DocCtx['font'] = (style, size, color = INK) => {
    doc.setFont('Inter', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };

  const header: DocCtx['header'] = async (title, rows) => {
    doc.setFillColor(...accent);
    doc.rect(0, 0, PW, 3, 'F');
    const logo = await loadImage(company.logo, { png: true, max: 360 });
    let x = M;
    if (logo) {
      drawContain(doc, logo, M, 10, 22, 22);
      x = M + 26;
    }
    font('heavy', 15);
    doc.text(company.name || '', x, 17);
    font('normal', 8, MUTED);
    const lines = [company.title && company.title !== company.name ? company.title : '', [company.phone, company.phone2].filter(Boolean).join(' • '), [company.email, company.website].filter(Boolean).join(' • '), [company.address, company.city].filter(Boolean).join(', ')].filter(Boolean);
    lines.slice(0, 4).forEach((t, i) => doc.text(doc.splitTextToSize(t, 92)[0], x, 22 + i * 3.8));

    // Sağ: başlık kutusu
    const bw = 72;
    const bx = PW - M - bw;
    font('heavy', 13, accent);
    doc.text(title, PW - M, 16, { align: 'right' });
    let y = 21;
    for (const [k, v] of rows) {
      font('normal', 8, MUTED);
      doc.text(k, bx, y);
      font('bold', 8.5);
      doc.text(v, PW - M, y, { align: 'right' });
      y += 4.4;
    }
    const bottom = Math.max(36, y + 1);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(M, bottom, PW - M, bottom);
    return bottom + 6;
  };

  const infoBox: DocCtx['infoBox'] = (x, y, w, title, rows) => {
    const shown = rows.filter(([, v]) => v);
    const lineH = 4.3;
    const wrapped = shown.map(([k, v]) => [k, doc.splitTextToSize(v, w - 30) as string[]] as const);
    const h = 9 + wrapped.reduce((s, [, v]) => s + v.length * lineH, 0) + 2;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...LINE);
    doc.roundedRect(x, y, w, h, 2, 2, 'FD');
    font('bold', 7.5, accent);
    doc.text(title.toLocaleUpperCase('tr'), x + 4, y + 5.5);
    let yy = y + 10.5;
    for (const [k, v] of wrapped) {
      font('normal', 8, MUTED);
      doc.text(k, x + 4, yy);
      font('semibold', 8.5);
      doc.text(v, x + 28, yy);
      yy += v.length * lineH;
    }
    return y + h;
  };

  const footer: DocCtx['footer'] = () => {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...LINE);
      doc.line(M, PH - 12, PW - M, PH - 12);
      font('normal', 7, MUTED);
      doc.text([company.title || company.name, company.taxOffice && company.taxNo ? `${company.taxOffice} V.D. ${company.taxNo}` : ''].filter(Boolean).join(' • '), M, PH - 7.5);
      doc.text(`${i} / ${n}`, PW - M, PH - 7.5, { align: 'right' });
    }
  };

  const ensure: DocCtx['ensure'] = (y, need) => {
    if (y + need <= PH - 18) return y;
    doc.addPage();
    return 18;
  };

  return { doc, accent, autoTable: autoTableMod.default, font, header, infoBox, footer, ensure };
}

export const safeName = (s: string) =>
  (s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
