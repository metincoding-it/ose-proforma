import { describe, expect, it } from 'vitest';
import { formatPhone, isCompletePhone, phoneKey } from '../shared/phone';

describe('formatPhone', () => {
  it('standart biçime getirir', () => {
    expect(formatPhone('05444621122')).toBe('0544 462 11 22');
    expect(formatPhone('0543 612 0373')).toBe('0543 612 03 73');
    expect(formatPhone('5444621122')).toBe('0544 462 11 22');
    expect(formatPhone('+90 544 462 11 22')).toBe('0544 462 11 22');
    expect(formatPhone('0090(544)462-11-22')).toBe('0544 462 11 22');
    expect(formatPhone('905444621122')).toBe('0544 462 11 22');
  });
  it('yazarken kısmi numarayı gruplar', () => {
    expect(formatPhone('0')).toBe('0');
    expect(formatPhone('0544')).toBe('0544');
    expect(formatPhone('05444')).toBe('0544 4');
    expect(formatPhone('0544462')).toBe('0544 462');
    expect(formatPhone('05444621')).toBe('0544 462 1');
    expect(formatPhone('054446211223')).toBe('0544 462 11 22');
  });
  it('yabancı numaraya dokunmaz, boşu boş bırakır', () => {
    expect(formatPhone('+49 30  1234567')).toBe('+49 30 1234567');
    // +90 yazılırken yarım haliyle kalır, tamamlanınca yerel biçime döner
    expect(formatPhone('+9')).toBe('+9');
    expect(formatPhone('+90 532')).toBe('+90 532');
    expect(formatPhone('+90 532 111 2233')).toBe('0532 111 22 33');
    expect(formatPhone('')).toBe('');
    expect(formatPhone('   ')).toBe('');
  });
  it('yardımcılar', () => {
    expect(isCompletePhone('0544 462 11 22')).toBe(true);
    expect(isCompletePhone('0544 462 11')).toBe(false);
    expect(phoneKey('0544 462 11 22')).toBe(phoneKey('+905444621122'));
  });
});
