import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { History, Search, CalendarRange, Download, ChevronRight } from 'lucide-react';
import { api, errMsg } from '../../lib/api';
import { PageHeader, PageLoader, Empty, Spinner } from '../../components/ui';
import { ActiveFilters, DateRangePicker, EMPTY_RANGE, Popover, rangeLabel, rangeToIso, usePersisted, type DateRange } from '../../components/listTools';

interface Item {
  id: number;
  userName: string;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string;
  createdAt: string;
}

const LABELS: Record<string, string> = {
  'quote.create': 'Teklif oluşturdu',
  'quote.update': 'Teklifi güncelledi',
  'quote.status': 'Teklif durumunu değiştirdi',
  'quote.revise': 'Revizyon oluşturdu',
  'quote.duplicate': 'Teklifi kopyaladı',
  'quote.delete': 'Teklifi sildi',
  'quote.approve_discount': 'İskontoyu onayladı',
  'product.create': 'Ürün ekledi',
  'product.update': 'Ürünü güncelledi',
  'product.delete': 'Ürünü sildi',
  'product.bulk_import': 'Excel ile ürün yükledi',
  'product.bulk_prices': 'Excel ile fiyat güncelledi',
  'product.adjust': 'Toplu fiyat güncelledi',
  'category.create': 'Kategori ekledi',
  'category.update': 'Kategoriyi güncelledi',
  'category.delete': 'Kategoriyi sildi',
  'customer.create': 'Müşteri ekledi',
  'customer.update': 'Müşteriyi güncelledi',
  'customer.delete': 'Müşteriyi sildi',
  'kit.create': 'Paket oluşturdu',
  'kit.update': 'Paketi güncelledi',
  'kit.delete': 'Paketi sildi',
  'device.create': 'Cihaz ekledi',
  'device.update': 'Cihazı güncelledi',
  'device.delete': 'Cihazı sildi',
  'device.install': 'Kurulumu tamamladı',
  'service.create': 'Servis kaydı açtı',
  'service.delete': 'Servis kaydını sildi',
  'po.create': 'Sipariş oluşturdu',
  'po.update': 'Siparişi güncelledi',
  'po.delete': 'Siparişi sildi',
  'supplier.create': 'Tedarikçi ekledi',
  'supplier.update': 'Tedarikçiyi güncelledi',
  'supplier.delete': 'Tedarikçiyi sildi',
  'supplier.assign': 'Tedarikçi atadı',
  'vault.create': 'Kasaya kayıt ekledi',
  'vault.update': 'Kasa kaydını güncelledi',
  'vault.delete': 'Kasa kaydını sildi',
  'vault.reveal': 'Kasadaki şifreyi görüntüledi',
  'vault.unlock': 'Kasa kilidini açtı',
  'vault.unlock_failed': 'Kasa kilidi: hatalı şifre',
  'settings.update': 'Ayarları güncelledi',
  'user.create': 'Kullanıcı ekledi',
  'user.update': 'Kullanıcıyı güncelledi',
  'password.change': 'Şifresini değiştirdi',
  'brochure.create': 'Broşür yükledi',
  'brochure.delete': 'Broşür sildi',
  'backup.export': 'Yedek indirdi',
  'backup.restore': 'Yedekten geri yükledi',
  'legacy.import': 'Eski veriyi aktardı',
};

const ENTITY_LABEL: Record<string, string> = {
  quote: 'Teklif',
  product: 'Ürün',
  category: 'Kategori',
  customer: 'Müşteri',
  kit: 'Paket',
  device: 'Cihaz',
  service_record: 'Servis',
  purchase_order: 'Sipariş',
  supplier: 'Tedarikçi',
  vault: 'Kasa',
  user: 'Kullanıcı',
  settings: 'Ayarlar',
  brochure: 'Broşür',
  system: 'Sistem',
};

const ENTITY_FILTERS: [string, string][] = [
  ['', 'Tümü'],
  ['quote', 'Teklifler'],
  ['product,category', 'Ürünler'],
  ['customer', 'Müşteriler'],
  ['kit', 'Paketler'],
  ['device,service_record', 'Servis'],
  ['purchase_order,supplier', 'Satın Alma'],
  ['vault', 'Kasa'],
  ['user', 'Kullanıcılar'],
  ['settings,brochure,system', 'Ayarlar & Sistem'],
];

const ACTION_GROUPS: { label: string; prefix: string; actions: string[] }[] = [
  { label: 'Teklif', prefix: 'quote', actions: [] },
  { label: 'Ürün', prefix: 'product', actions: [] },
  { label: 'Kategori', prefix: 'category', actions: [] },
  { label: 'Müşteri', prefix: 'customer', actions: [] },
  { label: 'Paket', prefix: 'kit', actions: [] },
  { label: 'Cihaz', prefix: 'device', actions: [] },
  { label: 'Servis', prefix: 'service', actions: [] },
  { label: 'Satın alma', prefix: 'po', actions: [] },
  { label: 'Tedarikçi', prefix: 'supplier', actions: [] },
  { label: 'Kasa', prefix: 'vault', actions: [] },
  { label: 'Kullanıcı', prefix: 'user', actions: [] },
  { label: 'Diğer', prefix: '', actions: [] },
];
for (const a of Object.keys(LABELS)) {
  const pre = a.split('.')[0];
  (ACTION_GROUPS.find((g) => g.prefix === pre) || ACTION_GROUPS[ACTION_GROUPS.length - 1]).actions.push(a);
}

const VERBS: [string, string][] = [
  ['', 'Tüm işlem türleri'],
  ['create', 'Ekleme / oluşturma'],
  ['update', 'Güncelleme'],
  ['delete', 'Silme'],
  ['status', 'Durum değişikliği'],
  ['reveal', 'Şifre görüntüleme'],
];

function tone(action: string) {
  const v = action.split('.')[1] || '';
  if (v === 'unlock_failed' || v === 'delete') return 'bg-rose-500';
  if (v === 'create' || v === 'install' || v === 'bulk_import' || v === 'duplicate' || v === 'revise') return 'bg-emerald-500';
  if (v === 'reveal' || v === 'unlock' || v === 'restore' || v === 'export') return 'bg-amber-500';
  if (v === 'approve_discount' || v === 'status') return 'bg-violet-500';
  return 'bg-sky-500';
}

const pad = (n: number) => String(n).padStart(2, '0');
const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
function dayLabel(key: string) {
  const now = new Date();
  const today = dayKey(now.toISOString());
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`;
  const [yy, mm, dd] = key.split('-');
  const date = `${dd}.${mm}.${yy}`;
  const wd = new Date(`${key}T12:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' });
  if (key === today) return `Bugün · ${date}`;
  if (key === yesterday) return `Dün · ${date}`;
  return `${date} · ${wd}`;
}

interface Filters {
  entity: string;
  action: string;
  verb: string;
  user: string;
  range: DateRange;
}
const EMPTY: Filters = { entity: '', action: '', verb: '', user: '', range: EMPTY_RANGE };
const PAGE = 200;

export default function AuditPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[] | null>(null);
  const [users, setUsers] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [f, setF] = usePersisted<Filters>('ose.audit.filters', EMPTY, true);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const reqId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const query = useMemo(() => {
    const sp = new URLSearchParams({ limit: String(PAGE) });
    if (f.entity) sp.set('entity', f.entity);
    if (f.action) sp.set('action', f.action);
    if (f.verb) sp.set('verb', f.verb);
    if (f.user) sp.set('user', f.user);
    const { fromIso, toIso } = rangeToIso(f.range);
    if (fromIso) sp.set('from', fromIso);
    if (toIso) sp.set('to', toIso);
    if (debounced) sp.set('q', debounced);
    return sp;
  }, [f, debounced]);

  useEffect(() => {
    const id = ++reqId.current;
    setItems(null);
    setError('');
    api
      .get<{ items: Item[]; hasMore?: boolean; users?: string[] }>(`/admin/audit?${query}`)
      .then((r) => {
        if (id !== reqId.current) return;
        setItems(r.items);
        setHasMore(!!r.hasMore);
        if (r.users) setUsers(r.users);
      })
      .catch((e) => id === reqId.current && setError(errMsg(e)));
  }, [query]);

  const loadMore = async () => {
    if (!items?.length) return;
    setMore(true);
    try {
      const sp = new URLSearchParams(query);
      sp.set('before', String(items[items.length - 1].id));
      const r = await api.get<{ items: Item[]; hasMore?: boolean }>(`/admin/audit?${sp}`);
      setItems((prev) => [...(prev || []), ...r.items]);
      setHasMore(!!r.hasMore);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setMore(false);
    }
  };

  const link = (i: Item) => {
    if (!i.entityId) return null;
    if (i.entity === 'quote' && i.action !== 'quote.delete') return `/teklifler/${i.entityId}`;
    if (i.entity === 'customer' && i.action !== 'customer.delete') return `/musteriler/${i.entityId}`;
    if (i.entity === 'kit' && i.action !== 'kit.delete') return '/paketler';
    if (i.entity === 'purchase_order' || i.entity === 'supplier') return '/satin-alma';
    if (i.entity === 'device' || i.entity === 'service_record') return '/servis';
    return null;
  };

  const exportCsv = () => {
    if (!items?.length) return;
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    const rows = [
      ['Tarih', 'Saat', 'Kullanıcı', 'İşlem', 'Kayıt türü', 'Detay', 'Kod'].map(esc).join(';'),
      ...items.map((i) => {
        const [y, m, d] = dayKey(i.createdAt).split('-');
        return [`${d}.${m}.${y}`, timeOf(i.createdAt), i.userName, LABELS[i.action] || i.action, ENTITY_LABEL[i.entity] || i.entity, i.detail, i.action].map(esc).join(';');
      }),
    ];
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `islem-kaydi-${dayKey(new Date().toISOString())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const chips = [
    f.range.preset && { key: 'r', label: `Tarih: ${rangeLabel(f.range)}`, onRemove: () => setF({ ...f, range: EMPTY_RANGE }) },
    f.action && { key: 'a', label: `İşlem: ${f.action.endsWith('.*') ? `${ACTION_GROUPS.find((g) => `${g.prefix}.*` === f.action)?.label || f.action} (tümü)` : LABELS[f.action] || f.action}`, onRemove: () => setF({ ...f, action: '' }) },
    f.verb && { key: 'v', label: VERBS.find((v) => v[0] === f.verb)?.[1] || f.verb, onRemove: () => setF({ ...f, verb: '' }) },
    f.user && { key: 'u', label: `Kullanıcı: ${f.user}`, onRemove: () => setF({ ...f, user: '' }) },
  ].filter(Boolean) as { key: string; label: ReactNode; onRemove: () => void }[];

  // Gün ayraçlarıyla satırlar
  const rows: ({ day: string } | Item)[] = [];
  let last = '';
  for (const i of items || []) {
    const k = dayKey(i.createdAt);
    if (k !== last) {
      rows.push({ day: k });
      last = k;
    }
    rows.push(i);
  }

  const selectCls = 'input-sm sm:!w-auto min-w-0 font-semibold';

  return (
    <div>
      <PageHeader
        title="İşlem Kaydı"
        subtitle="Kim, ne zaman, neyi değiştirdi"
        actions={
          <button className="btn-secondary" onClick={exportCsv} disabled={!items?.length}>
            <Download className="w-4 h-4" /> CSV indir
          </button>
        }
      />

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar mb-2">
        {ENTITY_FILTERS.map(([v, l]) => (
          <button key={v} onClick={() => setF({ ...f, entity: v, action: '' })} className={`btn-sm btn shrink-0 border ${f.entity === v ? 'bg-primary text-primary-fg border-primary' : 'bg-surface border-line text-muted hover:text-fg'}`}>
            {l}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center mb-3 [&>div:nth-child(2)>button]:w-full sm:[&>div:nth-child(2)>button]:w-auto">
        <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="input-sm pl-9" placeholder="Detay, kullanıcı veya işlem kodu ara..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Popover label={f.range.preset ? rangeLabel(f.range) : 'Tarih'} icon={CalendarRange} active={!!f.range.preset} align="left" width="sm:w-[340px]">
          {(close) => (
            <div className="space-y-3">
              <DateRangePicker value={f.range} onChange={(range) => setF({ ...f, range })} />
              <button className="btn-primary btn-sm w-full" onClick={close}>
                Uygula
              </button>
            </div>
          )}
        </Popover>
        <select className={selectCls} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} aria-label="İşlem">
          <option value="">Tüm işlemler</option>
          {ACTION_GROUPS.filter((g) => g.actions.length).map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.prefix && <option value={`${g.prefix}.*`}>{g.label} – tüm işlemler</option>}
              {g.actions.map((a) => (
                <option key={a} value={a}>
                  {LABELS[a]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select className={selectCls} value={f.verb} onChange={(e) => setF({ ...f, verb: e.target.value })} aria-label="İşlem türü">
          {VERBS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select className={selectCls} value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} aria-label="Kullanıcı">
          <option value="">Tüm kullanıcılar</option>
          {users.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      <ActiveFilters items={chips} onClear={() => setF({ ...EMPTY, entity: f.entity })} />

      {error ? (
        <div className="card p-4 text-rose-500 text-sm">{error}</div>
      ) : !items ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <Empty icon={History} title="Kayıt yok" text={chips.length || debounced || f.entity ? 'Bu filtrelere uyan kayıt bulunamadı.' : undefined} />
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden md:grid grid-cols-[72px_120px_minmax(200px,1.1fr)_90px_minmax(0,1.6fr)_20px] gap-3 px-4 py-2 border-b border-line table-head bg-surface-2/50">
            <span>Saat</span>
            <span>Kullanıcı</span>
            <span>İşlem</span>
            <span>Kayıt</span>
            <span>Detay</span>
            <span />
          </div>
          <div className="text-[13px]">
            {rows.map((r) => {
              if ('day' in r)
                return (
                  <div key={`d-${r.day}`} className="px-4 py-1 bg-surface-2 border-y border-line text-[11px] font-bold uppercase tracking-wide text-muted first:border-t-0">
                    {dayLabel(r.day)}
                  </div>
                );
              const to = link(r);
              return (
                <div
                  key={r.id}
                  onClick={to ? () => navigate(to) : undefined}
                  className={`grid grid-cols-[64px_minmax(0,1fr)] md:grid-cols-[72px_120px_minmax(200px,1.1fr)_90px_minmax(0,1.6fr)_20px] gap-x-3 px-4 py-1.5 md:py-1 border-b border-line/60 last:border-0 items-center ${to ? 'cursor-pointer hover:bg-surface-2' : 'hover:bg-surface-2/40'}`}
                  title={new Date(r.createdAt).toLocaleString('tr-TR')}
                >
                  <span className="font-mono text-[12px] text-muted tabular-nums row-span-2 md:row-span-1 self-start md:self-center pt-0.5 md:pt-0">{timeOf(r.createdAt)}</span>
                  <span className="font-semibold truncate hidden md:block">{r.userName}</span>
                  <span className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tone(r.action)}`} />
                    <span className="truncate">
                      <span className="md:hidden font-semibold">{r.userName} </span>
                      {LABELS[r.action] || r.action}
                    </span>
                  </span>
                  <span className="hidden md:block">
                    <span className="chip bg-surface-3 text-muted normal-case">{ENTITY_LABEL[r.entity] || r.entity || '—'}</span>
                  </span>
                  <span className="text-muted truncate text-[12px] md:text-[13px]" title={r.detail}>
                    <span className="md:hidden">{ENTITY_LABEL[r.entity] ? `${ENTITY_LABEL[r.entity]}${r.detail ? ' · ' : ''}` : ''}</span>
                    {r.detail || <span className="hidden md:inline">—</span>}
                  </span>
                  <span className="hidden md:flex justify-end text-muted">{to && <ChevronRight className="w-4 h-4" />}</span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-line text-xs text-muted">
            <span>{items.length} kayıt gösteriliyor</span>
            {hasMore && (
              <button className="btn-secondary btn-sm" onClick={loadMore} disabled={more}>
                {more && <Spinner className="w-4 h-4" />} Daha eski kayıtları yükle
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
