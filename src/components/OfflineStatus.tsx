/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { WifiOff, CloudDownload, CloudUpload, FileClock, Trash2, AlertTriangle } from 'lucide-react';
import { api, isNetworkError, errMsg } from '../lib/api';
import { useUi } from '../lib/store';
import { deleteDraft, lastCatalogSync, prepareOffline, syncDrafts, useDrafts, useOnline } from '../lib/offline';
import { fmtMoney, fmtRelative } from '../lib/format';
import { calcQuote } from '../../shared/calc';
import { Spinner } from './ui';

const syncApi = { get: api.get, post: api.post, isNetworkError };

/** Uygulama açılınca ve bağlantı geri gelince bekleyen taslakları gönderir */
export function useDraftSync(auto = true) {
  const { toast } = useUi();
  const online = useOnline();
  const run = useCallback(async () => {
    const r = await syncDrafts(syncApi);
    if (r.sent.length) toast(`${r.sent.length} çevrimdışı teklif sunucuya gönderildi: ${r.sent.map((x) => x.number).join(', ')}`);
    if (r.failed) toast(`${r.failed} taslak gönderilemedi – Teklifler sayfasından kontrol edin.`, 'error');
    return r;
  }, [toast]);
  useEffect(() => {
    if (auto && online) run().catch(() => null);
  }, [auto, online, run]);
  return run;
}

export function OfflineBanner() {
  const online = useOnline();
  const drafts = useDrafts();
  if (online) return null;
  return (
    <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] lg:top-0 z-30 bg-amber-500 text-black text-[13px] font-bold px-4 py-2 flex items-center gap-2">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span className="flex-1 min-w-0">Çevrimdışı – katalog cihazdaki son kopyadan açılıyor. Yeni teklifler taslak olarak saklanır{drafts.length ? ` (${drafts.length} bekliyor)` : ''}.</span>
    </div>
  );
}

export function PrepareOfflineButton({ className = 'btn-secondary w-full' }: { className?: string }) {
  const { toast } = useUi();
  const online = useOnline();
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [at, setAt] = useState(lastCatalogSync());
  const go = async () => {
    setBusy({ done: 0, total: 0 });
    try {
      const r = await prepareOffline(api.get, (done, total) => setBusy({ done, total }));
      setAt(Date.now());
      toast(`Çevrimdışı kullanıma hazır: katalog, müşteriler ve ${r.photos} ürün fotoğrafı cihaza indirildi.`);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <button className={className} onClick={go} disabled={!!busy || !online} title={at ? `Son hazırlık: ${fmtRelative(new Date(at).toISOString())}` : undefined}>
      {busy ? <Spinner className="w-4 h-4" /> : <CloudDownload className="w-4 h-4" />}
      {busy ? (busy.total ? `${busy.done}/${busy.total}` : 'Hazırlanıyor…') : 'Çevrimdışı için hazırla'}
      {!busy && at && <span className="text-[11px] font-semibold opacity-70">({fmtRelative(new Date(at).toISOString())})</span>}
    </button>
  );
}

/** Teklifler sayfasının üstünde: cihazda bekleyen (gönderilmemiş) taslaklar */
export function OfflineDraftsCard() {
  const drafts = useDrafts();
  const online = useOnline();
  const { confirm } = useUi();
  const sync = useDraftSync(false);
  const [busy, setBusy] = useState(false);
  if (!drafts.length) return null;
  return (
    <div className="card overflow-hidden border-amber-500/50 mb-4">
      <div className="px-4 py-3 border-b border-line flex flex-wrap items-center gap-2">
        <FileClock className="w-5 h-5 text-amber-500" />
        <span className="font-extrabold flex-1">Cihazda bekleyen {drafts.length} taslak</span>
        <button
          className="btn-primary btn-sm"
          disabled={!online || busy}
          onClick={async () => {
            setBusy(true);
            await sync().catch(() => null);
            setBusy(false);
          }}
        >
          {busy ? <Spinner className="w-4 h-4" /> : <CloudUpload className="w-4 h-4" />} {online ? 'Şimdi gönder' : 'Bağlantı bekleniyor'}
        </button>
      </div>
      <div className="divide-y divide-line">
        {drafts.map((d) => {
          const t = calcQuote(d.quote).totals;
          return (
            <div key={d.localId} className="flex items-center gap-3 px-4 py-3">
              <Link to={`/teklifler/yeni?taslak=${d.localId}`} className="min-w-0 flex-1">
                <div className="text-sm font-bold truncate">{d.quote.customer.company || d.quote.customer.name || 'Müşteri belirtilmedi'}</div>
                <div className="text-xs text-muted truncate">
                  {d.quote.title || 'Başlıksız'} • {fmtRelative(new Date(d.updatedAt).toISOString())}
                </div>
                {d.error && (
                  <div className="text-xs text-rose-500 flex items-center gap-1 mt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> {d.error}
                  </div>
                )}
              </Link>
              <span className="text-sm font-extrabold tabular-nums">{fmtMoney(t.grand, d.quote.currency)}</span>
              <button
                className="btn-icon text-rose-500"
                aria-label="Taslağı sil"
                onClick={async () => {
                  if (await confirm({ title: 'Taslak silinsin mi?', message: 'Bu taslak henüz sunucuya gönderilmedi; silinirse geri getirilemez.', danger: true, confirmText: 'Sil' })) deleteDraft(d.localId);
                }}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
