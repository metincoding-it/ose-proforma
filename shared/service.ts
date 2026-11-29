// Garanti ve periyodik bakım tarih hesapları (sunucu + istemci ortak, birim testli)
import type { CategoryGroup, Device, DueItem, ServiceSettings } from './types';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

/**
 * Tarihe ay ekler. Ayın son günü taşmalarını kırpar: 31.01 + 1 ay = 28/29.02 (JS'teki 03.03 hatası yok).
 */
export function addMonths(dateIso: string, months: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const total = y * 12 + (m - 1) + Math.trunc(months);
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12; // 0-11
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, last);
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

/** İki ISO tarih arasındaki gün farkı (b - a) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}

export function warrantyUntil(installedAt: string, warrantyMonths: number): string | null {
  if (!isIsoDate(installedAt) || !(warrantyMonths > 0)) return null;
  // Garanti, kurulum gününden itibaren N ay; bitiş günü dahil son gün = +N ay - 1 gün
  const end = addMonths(installedAt, warrantyMonths);
  const t = new Date(Date.parse(end + 'T00:00:00Z') - 864e5);
  return t.toISOString().slice(0, 10);
}

/** Son bakım (yoksa kurulum) + aralık = sonraki bakım */
export function nextMaintenance(installedAt: string, lastMaintenanceAt: string | null, maintenanceMonths: number): string | null {
  if (!(maintenanceMonths > 0)) return null;
  const base = lastMaintenanceAt && isIsoDate(lastMaintenanceAt) ? lastMaintenanceAt : installedAt;
  if (!isIsoDate(base)) return null;
  return addMonths(base, maintenanceMonths);
}

export function isUnderWarranty(d: Pick<Device, 'warrantyUntil'>, today: string): boolean {
  return !!d.warrantyUntil && d.warrantyUntil >= today;
}

export type DueState = 'overdue' | 'soon' | 'ok' | 'none';

export function dueState(date: string | null, today: string, windowDays: number): DueState {
  if (!date) return 'none';
  const days = daysBetween(today, date);
  if (days < 0) return 'overdue';
  if (days <= windowDays) return 'soon';
  return 'ok';
}

/** Hatırlatma listesi: gecikmiş / yaklaşan bakımlar ve bitmek üzere olan garantiler (tarihe göre sıralı) */
export function dueItems(devices: Device[], today: string, windowDays: number): DueItem[] {
  const out: DueItem[] = [];
  for (const d of devices) {
    if (d.status !== 'active') continue;
    const m = dueState(d.nextMaintenanceAt, today, windowDays);
    if (m === 'overdue' || m === 'soon') out.push({ device: d, kind: 'maintenance', date: d.nextMaintenanceAt!, days: daysBetween(today, d.nextMaintenanceAt!) });
    // Garanti: sadece yaklaşan bitişler (bitmiş garantiler sürekli listede kalmasın diye 30 gün sonra düşer)
    if (d.warrantyUntil) {
      const days = daysBetween(today, d.warrantyUntil);
      if (days <= windowDays && days >= -30) out.push({ device: d, kind: 'warranty', date: d.warrantyUntil, days });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function serviceDefaults(s: ServiceSettings, group: CategoryGroup) {
  const k = group || 'genel';
  return { warrantyMonths: s.warrantyMonths[k] ?? 24, maintenanceMonths: s.maintenanceMonths[k] ?? 0 };
}

/** Kurulumda varsayılan olarak seri numarası istenecek cihaz rolleri */
export const SERIAL_ROLES = new Set(['inverter', 'battery', 'recorder', 'camera', 'network', 'alarm', 'intercom', 'appliance', 'tv', 'climate', 'smarthome']);

/** Seri numarasını karşılaştırma için normalize eder (boşluk/tire yok, büyük harf) */
export const normSerial = (s: string) => (s || '').toUpperCase().replace(/[\s\-_.]/g, '');
