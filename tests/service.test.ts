import { describe, expect, it } from 'vitest';
import { addMonths, daysBetween, dueItems, dueState, nextMaintenance, normSerial, warrantyUntil } from '../shared/service';
import type { Device } from '../shared/types';

const dev = (p: Partial<Device>): Device => ({
  id: 'd1',
  customerId: 'c1',
  quoteId: null,
  productId: null,
  group: 'solar',
  categoryLabel: 'İnverter',
  brand: 'X',
  model: 'Y',
  sku: '',
  serialNo: 'SN1',
  location: '',
  installedAt: '2026-01-10',
  warrantyMonths: 24,
  warrantyUntil: null,
  maintenanceMonths: 6,
  lastMaintenanceAt: null,
  nextMaintenanceAt: null,
  status: 'active',
  notes: '',
  ...p,
});

describe('addMonths', () => {
  it('normal ay ekleme', () => {
    expect(addMonths('2026-01-10', 6)).toBe('2026-07-10');
    expect(addMonths('2026-11-29', 2)).toBe('2027-01-29');
  });
  it('ay sonu taşmasını kırpar', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
  });
  it('yıllarca ileri ve geri', () => {
    expect(addMonths('2026-03-15', 120)).toBe('2036-03-15');
    expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
  });
});

describe('garanti ve bakım tarihleri', () => {
  it('garanti bitişi kurulumdan N ay sonraki günün bir öncesi', () => {
    expect(warrantyUntil('2026-01-15', 24)).toBe('2028-01-14');
    expect(warrantyUntil('2026-03-01', 12)).toBe('2027-02-28');
  });
  it('garanti süresi 0 veya tarih hatalıysa null', () => {
    expect(warrantyUntil('2026-01-15', 0)).toBeNull();
    expect(warrantyUntil('15.01.2026', 12)).toBeNull();
  });
  it('sonraki bakım: son bakım varsa ondan, yoksa kurulumdan', () => {
    expect(nextMaintenance('2026-01-10', null, 6)).toBe('2026-07-10');
    expect(nextMaintenance('2026-01-10', '2026-08-02', 6)).toBe('2027-02-02');
    expect(nextMaintenance('2026-01-10', null, 0)).toBeNull();
  });
  it('gün farkı', () => {
    expect(daysBetween('2026-11-29', '2026-12-29')).toBe(30);
    expect(daysBetween('2026-11-29', '2026-11-20')).toBe(-9);
  });
});

describe('hatırlatmalar', () => {
  const today = '2026-11-29';
  it('durum sınıflandırması', () => {
    expect(dueState('2026-11-20', today, 30)).toBe('overdue');
    expect(dueState('2026-12-15', today, 30)).toBe('soon');
    expect(dueState('2027-03-01', today, 30)).toBe('ok');
    expect(dueState(null, today, 30)).toBe('none');
  });
  it('gecikmiş/yaklaşan bakımları ve biten garantileri tarih sırasıyla listeler', () => {
    const list = dueItems(
      [
        dev({ id: 'a', nextMaintenanceAt: '2026-12-10' }),
        dev({ id: 'b', nextMaintenanceAt: '2026-11-01' }),
        dev({ id: 'c', nextMaintenanceAt: '2027-05-01', warrantyUntil: '2026-12-01' }),
        dev({ id: 'd', nextMaintenanceAt: '2026-11-01', status: 'removed' }),
        dev({ id: 'e', warrantyUntil: '2026-08-01' }),
      ],
      today,
      30
    );
    expect(list.map((x) => `${x.device.id}:${x.kind}`)).toEqual(['b:maintenance', 'c:warranty', 'a:maintenance']);
    expect(list[0].days).toBe(-28);
  });
});

describe('seri no normalizasyonu', () => {
  it('boşluk, tire ve harf büyüklüğünü yok sayar', () => {
    expect(normSerial(' ab-12 34_x.y ')).toBe('AB1234XY');
  });
});
