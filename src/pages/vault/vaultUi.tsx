/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Lock, LockOpen, Eye, EyeOff, Copy, PencilLine, Trash2, ExternalLink, KeyRound, ShieldAlert, Wand2 } from 'lucide-react';
import type { Device, VaultItem, VaultKind, VaultSecret } from '../../../shared/types';
import { VAULT_KIND_ICON, VAULT_KIND_LABEL } from '../../../shared/types';
import { api, ApiError, errMsg } from '../../lib/api';
import { useAuth, useUi } from '../../lib/store';
import { fmtRelative } from '../../lib/format';
import { Modal, Field, Spinner, DynIcon } from '../../components/ui';
import { CustomerSelect, deviceLabel } from '../service/serviceUi';

// ---------------- kilit durumu (sayfalar arasında ortak) ----------------

interface VaultStatus {
  enabled: boolean;
  unlocked: boolean;
  until: string | null;
  unlockMinutes: number;
}
let statusCache: VaultStatus | null = null;
const subs = new Set<(s: VaultStatus) => void>();
const publish = (s: VaultStatus) => {
  statusCache = s;
  subs.forEach((f) => f(s));
};
// Açılan şifreler bellekte kısa süre tutulur; kilitlenince silinir
const revealed = new Map<string, { s: VaultSecret; at: number }>();
const REVEAL_TTL = 60_000;

export function useVault() {
  const [status, setStatus] = useState<VaultStatus | null>(statusCache);
  useEffect(() => {
    subs.add(setStatus);
    api
      .get<VaultStatus>('/vault/status')
      .then(publish)
      .catch(() => null);
    return () => {
      subs.delete(setStatus);
    };
  }, []);
  // Kilit süresi dolunca durumu güncelle
  useEffect(() => {
    if (!status?.until) return;
    const ms = new Date(status.until).getTime() - Date.now();
    const t = setTimeout(() => {
      revealed.clear();
      publish({ ...status, unlocked: false, until: null });
    }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [status]);
  const unlock = useCallback(async (password: string) => {
    const r = await api.post<{ until: string }>('/vault/unlock', { password });
    publish({ ...(statusCache as VaultStatus), enabled: true, unlocked: true, until: r.until });
  }, []);
  const lock = useCallback(async () => {
    revealed.clear();
    await api.post('/vault/lock').catch(() => null);
    publish({ ...(statusCache as VaultStatus), unlocked: false, until: null });
  }, []);
  return { status, unlock, lock };
}

export function UnlockModal({ open, onClose, onUnlocked }: { open: boolean; onClose: () => void; onUnlocked?: () => void }) {
  const { unlock, status } = useVault();
  const { toast } = useUi();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setPw('');
  }, [open]);
  const go = async () => {
    setBusy(true);
    try {
      await unlock(pw);
      onClose();
      onUnlocked?.();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kasayı Aç"
      size="sm"
      footer={
        <button className="btn-primary" onClick={go} disabled={busy || !pw}>
          {busy ? <Spinner className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />} Kilidi aç
        </button>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <p className="text-sm text-muted">Güvenlik için hesap şifrenizi tekrar girin. Kasa bu cihazda {status?.unlockMinutes || 15} dakika açık kalır; her şifre görüntüleme işlem kaydına yazılır.</p>
        <Field label="Hesap şifreniz">
          <input type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
        </Field>
      </form>
    </Modal>
  );
}

export function LockBar() {
  const { status, lock } = useVault();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!status?.enabled) return null;
  const mins = status.until ? Math.max(0, Math.ceil((new Date(status.until).getTime() - Date.now()) / 60000)) : 0;
  return (
    <>
      <div className={`flex items-center gap-3 px-4 py-2.5 rounded-xl border text-sm ${status.unlocked ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-line bg-surface-2'}`}>
        {status.unlocked ? <LockOpen className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-muted" />}
        <span className="flex-1 font-semibold">{status.unlocked ? `Kasa açık • ${mins} dk sonra kilitlenir` : 'Kasa kilitli – şifreler gizli'}</span>
        {status.unlocked ? (
          <button className="btn-secondary btn-sm" onClick={lock}>
            <Lock className="w-4 h-4" /> Kilitle
          </button>
        ) : (
          <button className="btn-primary btn-sm" onClick={() => setOpen(true)}>
            <LockOpen className="w-4 h-4" /> Aç
          </button>
        )}
      </div>
      <UnlockModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// ---------------- kurulum (anahtar yoksa) ----------------

export function VaultSetup() {
  const { isAdmin } = useAuth();
  const [key, setKey] = useState('');
  const gen = () => {
    const b = crypto.getRandomValues(new Uint8Array(32));
    setKey(btoa(String.fromCharCode(...b)));
  };
  return (
    <div className="card p-5 sm:p-6 space-y-4 max-w-2xl">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </span>
        <div>
          <h2 className="font-extrabold text-lg">Kasa henüz etkin değil</h2>
          <p className="text-sm text-muted">Şifreler, Cloudflare'de saklanan gizli bir anahtarla (AES-256) şifrelenir. Anahtar veritabanında tutulmaz.</p>
        </div>
      </div>
      {isAdmin ? (
        <>
          <ol className="text-sm list-decimal pl-5 space-y-2">
            <li>
              Aşağıdan rastgele bir anahtar üretin ve <b>güvenli bir yere</b> (ör. kendi şifre yöneticinize) kaydedin. Anahtar kaybolursa kasadaki şifreler <b>açılamaz</b>.
            </li>
            <li>
              Cloudflare panelinde <b>Workers & Pages → ose-proforma → Settings → Variables and Secrets</b> bölümüne <b>Secret</b> türünde ekleyin. Ad: <code className="text-primary">VAULT_KEY</code>
            </li>
            <li>Projeyi yeniden dağıtın (Deployments → Retry deployment) ve bu sayfayı yenileyin.</li>
          </ol>
          <div className="flex gap-2">
            <input className="input font-mono text-sm" readOnly value={key} placeholder="Anahtar üretmek için düğmeye basın" onFocus={(e) => e.target.select()} />
            <button className="btn-secondary shrink-0" onClick={gen}>
              <Wand2 className="w-4 h-4" /> Üret
            </button>
            {key && (
              <button className="btn-secondary shrink-0" onClick={() => navigator.clipboard.writeText(key)}>
                <Copy className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-xs text-muted">Bu anahtar sunucuya gönderilmez; tarayıcınızda üretilir. Yedekten geri yükleme yaptığınızda da aynı anahtar gerekir.</p>
        </>
      ) : (
        <p className="text-sm">Kurulumu tamamlaması için yöneticinize başvurun.</p>
      )}
    </div>
  );
}

// ---------------- form ----------------

type Draft = Partial<VaultItem> & { secret: VaultSecret; changeSecret: boolean };

export function VaultItemForm({ open, onClose, initial, customerId, onSaved }: { open: boolean; onClose: () => void; initial: VaultItem | null; customerId?: string; onSaved: (i: VaultItem) => void }) {
  const { toast } = useUi();
  const { status } = useVault();
  const [d, setD] = useState<Draft>({ secret: { password: '' }, changeSecret: true });
  const [devices, setDevices] = useState<Device[]>([]);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShow(false);
    if (initial) {
      const cached = revealed.get(initial.id);
      setD({ ...initial, secret: cached ? { ...cached.s } : { password: '' }, changeSecret: false });
    } else setD({ kind: 'nvr', title: '', username: 'admin', url: '', host: '', customerId: customerId || null, deviceId: null, secret: { password: '', pin: '', notes: '' }, changeSecret: true });
  }, [open, initial, customerId]);

  useEffect(() => {
    if (!open || !d.customerId) {
      setDevices([]);
      return;
    }
    api
      .get<{ devices: Device[] }>(`/service/devices?customerId=${d.customerId}`)
      .then((r) => setDevices(r.devices))
      .catch(() => setDevices([]));
  }, [open, d.customerId]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setS = (patch: Partial<VaultSecret>) => setD((x) => ({ ...x, secret: { ...x.secret, ...patch } }));

  const startChange = async (justUnlocked = false) => {
    // Mevcut şifreyi görmeden üzerine yazmak yerine önce çöz (kasa açık olmalı)
    if (!initial) return;
    if (!status?.unlocked && !justUnlocked) return setUnlockOpen(true);
    try {
      const r = await api.post<{ secret: VaultSecret }>(`/vault/${initial.id}/reveal`);
      revealed.set(initial.id, { s: r.secret, at: Date.now() });
      setD((x) => ({ ...x, secret: { ...r.secret }, changeSecret: true }));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const gen = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#%';
    const arr = crypto.getRandomValues(new Uint8Array(14));
    setS({ password: Array.from(arr, (b) => chars[b % chars.length]).join('') });
    setShow(true);
  };

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...d, secret: d.changeSecret ? d.secret : undefined };
      const r = initial ? await api.put<{ item: VaultItem }>(`/vault/${initial.id}`, body) : await api.post<{ item: VaultItem }>('/vault', body);
      if (d.changeSecret) revealed.set(r.item.id, { s: d.secret, at: Date.now() });
      onSaved(r.item);
      toast('Kasa kaydı şifrelenerek kaydedildi.');
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VAULT_LOCKED') setUnlockOpen(true);
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={initial ? 'Kasa Kaydını Düzenle' : 'Yeni Kasa Kaydı'}
        size="lg"
        footer={
          <button className="btn-primary" onClick={save} disabled={busy || !d.title?.trim()}>
            {busy ? <Spinner className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Şifreleyip kaydet
          </button>
        }
      >
        <div className="space-y-4">
          <Field label="Tür">
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {(Object.keys(VAULT_KIND_LABEL) as VaultKind[]).map((k) => (
                <button key={k} type="button" onClick={() => set('kind', k)} className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2.5 text-[11px] font-bold text-center leading-tight ${d.kind === k ? 'bg-primary/12 border-primary/40 text-primary' : 'bg-surface-2 border-line'}`}>
                  <DynIcon name={VAULT_KIND_ICON[k]} className="w-5 h-5" /> {VAULT_KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Başlık">
            <input className="input" value={d.title || ''} onChange={(e) => set('title', e.target.value)} placeholder="Ör: NVR – Fabrika ana bina / Huawei FusionSolar hesabı" />
          </Field>
          {!customerId && (
            <Field label="Müşteri (isteğe bağlı)">
              <CustomerSelect value={d.customerId || ''} onChange={(v) => setD((x) => ({ ...x, customerId: v || null, deviceId: null }))} />
            </Field>
          )}
          {devices.length > 0 && (
            <Field label="İlgili cihaz (isteğe bağlı)">
              <select className="input" value={d.deviceId || ''} onChange={(e) => set('deviceId', e.target.value || null)}>
                <option value="">—</option>
                {devices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {deviceLabel(x)}
                    {x.serialNo ? ` – SN ${x.serialNo}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Kullanıcı adı / e-posta">
              <input className="input" value={d.username || ''} onChange={(e) => set('username', e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </Field>
            <Field label="Adres / uygulama" hint="Web adresi, IP:port veya uygulama adı">
              <input className="input" value={d.url || ''} onChange={(e) => set('url', e.target.value)} placeholder="https://eu5.fusionsolar.huawei.com" autoCapitalize="off" />
            </Field>
            <Field label="Cihaz / P2P kimliği" hint="Seri no, P2P ID, istasyon adı… (gizli değil)" className="sm:col-span-2">
              <input className="input font-mono" value={d.host || ''} onChange={(e) => set('host', e.target.value)} />
            </Field>
          </div>

          <div className="card p-4 space-y-4 border-primary/30">
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <KeyRound className="w-4 h-4 text-primary" /> Şifreli alanlar
            </div>
            {!d.changeSecret ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <p className="text-sm text-muted flex-1">Mevcut şifre değişmeden korunur.</p>
                <button className="btn-secondary" onClick={() => startChange()}>
                  <PencilLine className="w-4 h-4" /> Şifreyi değiştir
                </button>
              </div>
            ) : (
              <>
                <Field label="Şifre">
                  <div className="flex gap-2">
                    <input className="input font-mono" type={show ? 'text' : 'password'} value={d.secret.password} onChange={(e) => setS({ password: e.target.value })} autoComplete="new-password" autoCapitalize="off" spellCheck={false} />
                    <button type="button" className="btn-icon border border-line shrink-0" onClick={() => setShow((x) => !x)} aria-label="Göster">
                      {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                    <button type="button" className="btn-icon border border-line shrink-0" onClick={gen} aria-label="Güçlü şifre üret" title="Güçlü şifre üret">
                      <Wand2 className="w-5 h-5" />
                    </button>
                  </div>
                </Field>
                <Field label="PIN / doğrulama kodu (isteğe bağlı)">
                  <input className="input font-mono" type={show ? 'text' : 'password'} value={d.secret.pin || ''} onChange={(e) => setS({ pin: e.target.value })} autoComplete="off" />
                </Field>
                <Field label="Gizli notlar" hint="Kurtarma kodları, Wi-Fi bilgisi, güvenlik sorusu…">
                  <textarea className="input min-h-[70px] font-mono text-sm" value={d.secret.notes || ''} onChange={(e) => setS({ notes: e.target.value })} />
                </Field>
              </>
            )}
          </div>
        </div>
      </Modal>
      <UnlockModal open={unlockOpen} onClose={() => setUnlockOpen(false)} onUnlocked={() => (initial ? startChange(true) : undefined)} />
    </>
  );
}

// ---------------- liste ----------------

function Secret({ label, value, mono = true }: { label: string; value?: string; mono?: boolean }) {
  const { toast } = useUi();
  if (!value) return null;
  return (
    <div className="flex items-start gap-2">
      <span className="text-xs text-muted w-16 shrink-0 pt-1">{label}</span>
      <span className={`flex-1 min-w-0 break-all whitespace-pre-wrap ${mono ? 'font-mono' : ''} text-sm font-bold`}>{value}</span>
      <button
        className="btn-icon w-8 h-8 shrink-0"
        onClick={() =>
          navigator.clipboard
            .writeText(value)
            .then(() => toast(`${label} kopyalandı.`, 'info'))
            .catch(() => null)
        }
        aria-label="Kopyala"
      >
        <Copy className="w-4 h-4" />
      </button>
    </div>
  );
}

export function VaultList({ items, onEdit, onDeleted, showCustomer }: { items: VaultItem[]; onEdit: (i: VaultItem) => void; onDeleted: (id: string) => void; showCustomer?: boolean }) {
  const { status } = useVault();
  const { isAdmin } = useAuth();
  const { toast, confirm } = useUi();
  const [open, setOpen] = useState<Record<string, VaultSecret>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [busy, setBusy] = useState('');

  // Kilitlenince ekrandaki şifreleri temizle; açılan şifreler 60 sn sonra gizlenir
  useEffect(() => {
    if (!status?.unlocked) setOpen({});
  }, [status?.unlocked]);
  useEffect(() => {
    if (!Object.keys(open).length) return;
    const t = setTimeout(() => setOpen({}), REVEAL_TTL);
    return () => clearTimeout(t);
  }, [open]);

  const reveal = async (id: string, justUnlocked = false) => {
    if (open[id] && !justUnlocked) {
      setOpen(({ [id]: _drop, ...rest }) => {
        void _drop;
        return rest;
      });
      return;
    }
    if (!status?.unlocked && !justUnlocked) {
      setPending(id);
      setUnlockOpen(true);
      return;
    }
    setBusy(id);
    try {
      const r = await api.post<{ secret: VaultSecret }>(`/vault/${id}/reveal`);
      revealed.set(id, { s: r.secret, at: Date.now() });
      setOpen((x) => ({ ...x, [id]: r.secret }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VAULT_LOCKED') {
        setPending(id);
        setUnlockOpen(true);
      } else toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const del = async (i: VaultItem) => {
    if (!(await confirm({ title: `"${i.title}" silinsin mi?`, message: 'Şifre kalıcı olarak silinir.', danger: true, confirmText: 'Sil' }))) return;
    try {
      await api.del(`/vault/${i.id}`);
      onDeleted(i.id);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <>
      <div className="divide-y divide-line">
        {items.map((i) => {
          const s = open[i.id];
          const href = i.url && /^https?:\/\//i.test(i.url) ? i.url : i.url && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(i.url) ? `https://${i.url}` : '';
          return (
            <div key={i.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <DynIcon name={VAULT_KIND_ICON[i.kind]} className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold">{i.title}</div>
                  <div className="text-xs text-muted truncate">
                    {VAULT_KIND_LABEL[i.kind]}
                    {showCustomer && i.customerName ? (
                      <>
                        {' • '}
                        <Link to={`/musteriler/${i.customerId}`} className="hover:text-primary font-semibold">
                          {i.customerName}
                        </Link>
                      </>
                    ) : null}
                    {i.deviceLabel ? ` • ${i.deviceLabel}` : ''} • {fmtRelative(i.updatedAt)}
                  </div>
                </div>
                <button className={`btn-sm ${s ? 'btn-secondary' : 'btn-primary'} shrink-0`} onClick={() => reveal(i.id)} disabled={busy === i.id}>
                  {busy === i.id ? <Spinner className="w-4 h-4" /> : s ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />} {s ? 'Gizle' : 'Göster'}
                </button>
              </div>
              <div className="mt-2 ml-12 space-y-1.5">
                <Secret label="Kullanıcı" value={i.username} />
                {i.host && <Secret label="Kimlik" value={i.host} />}
                {i.url && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted w-16 shrink-0">Adres</span>
                    {href ? (
                      <a href={href} target="_blank" rel="noreferrer noopener" className="text-sm text-primary font-semibold truncate inline-flex items-center gap-1">
                        {i.url} <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-sm font-semibold truncate">{i.url}</span>
                    )}
                  </div>
                )}
                {s ? (
                  <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-1.5">
                    <Secret label="Şifre" value={s.password || '(boş)'} />
                    <Secret label="PIN" value={s.pin} />
                    <Secret label="Not" value={s.notes} mono={false} />
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted w-16 shrink-0">Şifre</span>
                    <span className="font-mono text-sm tracking-widest text-muted">••••••••</span>
                  </div>
                )}
                <div className="flex gap-1 pt-1">
                  <button className="btn-ghost btn-sm" onClick={() => onEdit(i)}>
                    <PencilLine className="w-4 h-4" /> Düzenle
                  </button>
                  {isAdmin && (
                    <button className="btn-ghost btn-sm text-rose-500" onClick={() => del(i)}>
                      <Trash2 className="w-4 h-4" /> Sil
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <UnlockModal
        open={unlockOpen}
        onClose={() => setUnlockOpen(false)}
        onUnlocked={() => {
          if (pending) {
            const id = pending;
            setPending(null);
            setTimeout(() => reveal(id, true), 0);
          }
        }}
      />
    </>
  );
}
