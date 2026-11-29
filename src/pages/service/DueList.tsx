/* eslint-disable react-refresh/only-export-components */
// Panelde de kullanılan hafif hatırlatma listesi (servis formlarının kodunu yüklemez)
import { Link } from 'react-router';
import { MessageCircle, Wrench, ShieldOff, ClipboardCheck } from 'lucide-react';
import type { Device, DueItem } from '../../../shared/types';
import { useData } from '../../lib/store';
import { fmtDate, waLink } from '../../lib/format';

export const deviceLabel = (d: Pick<Device, 'brand' | 'model' | 'categoryLabel'>) => [d.brand, d.model].filter(Boolean).join(' ') || d.categoryLabel || 'Cihaz';

export function reminderText(item: DueItem, company: string) {
  const d = item.device;
  return item.kind === 'maintenance'
    ? `Merhaba ${d.customerName || ''},\n\n${deviceLabel(d)}${d.serialNo ? ` (SN: ${d.serialNo})` : ''} cihazınızın periyodik bakım zamanı ${item.days < 0 ? 'geçti' : 'yaklaştı'} (${fmtDate(item.date)}). Size uygun bir gün için bakım randevusu oluşturalım mı?\n\n${company}`
    : `Merhaba ${d.customerName || ''},\n\n${deviceLabel(d)}${d.serialNo ? ` (SN: ${d.serialNo})` : ''} cihazınızın garanti süresi ${fmtDate(item.date)} tarihinde ${item.days < 0 ? 'sona erdi' : 'sona eriyor'}. Bakım anlaşması ve uzatılmış servis seçenekleri için bilgi almak ister misiniz?\n\n${company}`;
}

export function DueList({ items, onMaintenance, compact = false }: { items: DueItem[]; onMaintenance?: (d: Device) => void; compact?: boolean }) {
  const { settings } = useData();
  return (
    <div className="divide-y divide-line">
      {items.map((it) => {
        const d = it.device;
        const late = it.days < 0;
        return (
          <div key={`${d.id}:${it.kind}`} className="flex items-center gap-3 px-4 py-3">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                it.kind === 'warranty' ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400' : late ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {it.kind === 'warranty' ? <ShieldOff className="w-[18px] h-[18px]" /> : <Wrench className="w-[18px] h-[18px]" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold truncate">
                {it.kind === 'warranty' ? 'Garanti bitişi' : 'Periyodik bakım'} • {deviceLabel(d)}
              </div>
              <div className="text-xs text-muted truncate">
                <Link to={`/musteriler/${d.customerId}`} className="hover:text-primary font-semibold">
                  {d.customerName}
                </Link>
                {d.serialNo ? ` • SN ${d.serialNo}` : ''} • {fmtDate(it.date)}{' '}
                <b className={late ? 'text-rose-500' : 'text-amber-600 dark:text-amber-400'}>{late ? `(${-it.days} gün geçti)` : it.days === 0 ? '(bugün)' : `(${it.days} gün kaldı)`}</b>
              </div>
            </div>
            {d.customerPhone && (
              <a className="btn-icon text-[#25D366]" href={waLink(d.customerPhone, reminderText(it, settings.company.name))} target="_blank" rel="noreferrer" aria-label="WhatsApp ile hatırlat" title="WhatsApp ile hatırlat">
                <MessageCircle className="w-5 h-5" />
              </a>
            )}
            {!compact && onMaintenance && it.kind === 'maintenance' && (
              <button className="btn-secondary btn-sm shrink-0" onClick={() => onMaintenance(d)}>
                <ClipboardCheck className="w-4 h-4" /> <span className="hidden sm:inline">Bakım yap</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

