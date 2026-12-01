/**
 * Türkiye telefon numaralarını "0544 462 11 22" biçimine getirir.
 * Yazarken de kullanılabilir (kısmi numaraları da gruplar).
 * Yurt dışı numaralar (+90 dışında + ile başlayan) olduğu gibi bırakılır.
 */
export function formatPhone(input: string): string {
  const raw = (input || '').trim();
  if (!raw) return '';
  let d = raw.replace(/\D/g, '');
  // Uluslararası yazım (+90 / 0090): tamamlanınca yerel biçime çevir; yabancı veya yarım numaraya dokunma
  if (raw.startsWith('+') || raw.startsWith('00')) {
    if (raw.startsWith('00')) d = d.slice(2);
    if (d.startsWith('90') && d.length >= 12) d = d.slice(2);
    else return raw.replace(/\s+/g, ' ');
  } else if (d.startsWith('90') && d.length > 10) d = d.slice(2);
  if (d && !d.startsWith('0')) d = '0' + d;
  d = d.slice(0, 11);
  const parts = [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean);
  return parts.join(' ');
}

/** Karşılaştırma için sadece rakamlar (başındaki 0/90 olmadan son 10 hane) */
export const phoneKey = (p: string) => (p || '').replace(/\D/g, '').slice(-10);

export const isCompletePhone = (p: string) => /^0\d{3} \d{3} \d{2} \d{2}$/.test(p);
