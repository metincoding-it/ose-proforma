import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Plus, Search, Eye, ShieldAlert, FileText, GitBranch, Trash2, ListFilter } from 'lucide-react';
import type { Currency, QuoteSummary } from '../../../shared/types';
import { CURRENCIES, STATUS_LABEL } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useAuth, useUi } from '../../lib/store';
import { fmtMoney, fmtDate, fmtTry, daysUntil, fmtRelative, parseNum } from '../../lib/format';
import { PageHeader, PageLoader, StatusBadge, Empty, Toggle } from '../../components/ui';
import { OfflineDraftsCard } from '../../components/OfflineStatus';
import {
  ActiveFilters,
  ColumnsMenu,
  DateRangePicker,
  EMPTY_RANGE,
  FilterRow,
  Pills,
  Popover,
  SortHeader,
  SortSelect,
  inRange,
  normalizeColumns,
  rangeLabel,
  sortList,
  useColumnDrag,
  usePersisted,
  type ColumnPref,
  type DateRange,
  type SortState,
} from '../../components/listTools';

const FILTERS = [
  { v: '', label: 'Tümü' },
  { v: 'draft', label: STATUS_LABEL.draft },
  { v: 'pending', label: 'Bekleyen' },
  { v: 'approved', label: STATUS_LABEL.approved },
  { v: 'revision', label: STATUS_LABEL.revision },
  { v: 'cancelled', label: STATUS_LABEL.cancelled },
  { v: 'approval', label: 'İskonto Onayı' },
];

type ColKey = 'number' | 'customer' | 'status' | 'createdBy' | 'date' | 'updated' | 'total' | 'profit' | 'valid' | 'views';

const COLUMNS: { key: ColKey; label: string; width: string; align?: 'right'; admin?: boolean; sort?: SortState<ColKey>['dir'] }[] = [
  { key: 'number', label: 'Teklif No', width: '128px' },
  { key: 'customer', label: 'Müşteri / Proje', width: 'minmax(180px,1fr)' },
  { key: 'status', label: 'Durum', width: '128px' },
  { key: 'createdBy', label: 'Hazırlayan', width: '110px' },
  { key: 'date', label: 'Tarih', width: '92px', sort: 'desc' },
  { key: 'updated', label: 'Güncelleme', width: '100px', sort: 'desc' },
  { key: 'total', label: 'Tutar', width: '120px', align: 'right', sort: 'desc' },
  { key: 'profit', label: 'Kâr', width: '100px', align: 'right', admin: true, sort: 'desc' },
  { key: 'valid', label: 'Geçerlilik', width: '92px', align: 'right' },
  { key: 'views', label: 'Görüntülenme', width: '70px', align: 'right', sort: 'desc' },
];
const DEFAULT_COLS: ColumnPref<ColKey> = { order: COLUMNS.map((c) => c.key), hidden: ['createdBy', 'updated', 'views'] };

interface Filters {
  range: DateRange;
  createdBy: string;
  currency: '' | Currency;
  validity: '' | 'expired' | 'soon' | 'valid';
  viewed: '' | 'yes' | 'no';
  min: string;
  max: string;
  showAll: boolean;
}
const EMPTY_FILTERS: Filters = { range: EMPTY_RANGE, createdBy: '', currency: '', validity: '', viewed: '', min: '', max: '', showAll: false };

const sortValue = (x: QuoteSummary, k: ColKey): unknown => {
  switch (k) {
    case 'number':
      return x.number;
    case 'customer':
      return x.customerName;
    case 'status':
      return STATUS_LABEL[x.status];
    case 'createdBy':
      return x.createdByName || '';
    case 'date':
      return x.createdAt;
    case 'updated':
      return x.updatedAt;
    case 'total':
      return x.grandTry;
    case 'profit':
      return x.profitTry ?? null;
    case 'valid':
      return x.validUntil || '';
    case 'views':
      return x.viewCount;
  }
};

export default function QuotesList() {
  const [params, setParams] = useSearchParams();
  const status = params.get('durum') || '';
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [error, setError] = useState('');
  const { isAdmin, user } = useAuth();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState('');
  const [f, setF] = usePersisted<Filters>('ose.quotes.filters', EMPTY_FILTERS, true);
  const [sort, setSort] = usePersisted<SortState<ColKey>>('ose.quotes.sort', { key: 'date', dir: 'desc' });
  const [colPref, setColPref] = usePersisted<ColumnPref<ColKey>>('ose.quotes.columns', DEFAULT_COLS);

  const available = useMemo(() => COLUMNS.filter((c) => !c.admin || isAdmin), [isAdmin]);
  const cols = useMemo(() => normalizeColumns(colPref, available.map((c) => c.key), DEFAULT_COLS.hidden), [colPref, available]);
  const visible = cols.order.filter((k) => !cols.hidden.includes(k)).map((k) => available.find((c) => c.key === k)!);
  const grid = `${visible.map((c) => c.width).join(' ')} 36px`;
  const drag = useColumnDrag(cols.order, (order) => setColPref({ ...cols, order }));

  const canDelete = (x: QuoteSummary) => isAdmin || (!!user && x.createdBy === user.id && x.status === 'draft');
  const remove = async (x: QuoteSummary) => {
    const ok = await confirm({
      title: `${x.number} silinsin mi?`,
      message: `${x.customerName}${x.title ? ` – ${x.title}` : ''} teklifi ve geçmişi kalıcı olarak silinecek. Müşteriye gönderilen link de çalışmaz hale gelir. Bu işlem geri alınamaz.`,
      confirmText: 'Kalıcı olarak sil',
      danger: true,
    });
    if (!ok) return;
    setDeleting(x.id);
    try {
      await api.del(`/quotes/${x.id}`);
      setQuotes((qs) => (qs || []).filter((y) => y.id !== x.id));
      toast(`${x.number} silindi.`, 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setDeleting('');
    }
  };

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (status) sp.set('status', status);
    if (debounced) sp.set('q', debounced);
    if (f.showAll) sp.set('all', '1');
    api
      .get<{ quotes: QuoteSummary[] }>(`/quotes?${sp}`)
      .then((r) => {
        setQuotes(r.quotes);
        setError('');
      })
      .catch((e) => setError(errMsg(e)));
  }, [status, debounced, f.showAll]);

  const creators = useMemo(() => [...new Set((quotes || []).map((x) => x.createdByName).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'tr')), [quotes]);

  const list = useMemo(() => {
    const min = f.min ? parseNum(f.min) : null;
    const max = f.max ? parseNum(f.max) : null;
    const filtered = (quotes || []).filter((x) => {
      if (!inRange(x.createdAt, f.range)) return false;
      if (f.createdBy && x.createdByName !== f.createdBy) return false;
      if (f.currency && x.currency !== f.currency) return false;
      if (min != null && x.grandTry < min) return false;
      if (max != null && x.grandTry > max) return false;
      if (f.viewed === 'yes' && !x.viewCount) return false;
      if (f.viewed === 'no' && x.viewCount) return false;
      if (f.validity) {
        const d = daysUntil(x.validUntil);
        if (f.validity === 'expired' && !(d != null && d < 0)) return false;
        if (f.validity === 'soon' && !(d != null && d >= 0 && d <= 7)) return false;
        if (f.validity === 'valid' && !(d == null || d >= 0)) return false;
      }
      return true;
    });
    return sortList(filtered, (x) => sortValue(x, sort.key), sort.dir);
  }, [quotes, f, sort]);

  const sum = useMemo(() => list.filter((x) => x.status !== 'cancelled').reduce((s, x) => s + x.grandTry, 0), [list]);

  const chips = [
    f.range.preset && { key: 'range', label: `Tarih: ${rangeLabel(f.range)}`, onRemove: () => setF({ ...f, range: EMPTY_RANGE }) },
    f.createdBy && { key: 'by', label: `Hazırlayan: ${f.createdBy}`, onRemove: () => setF({ ...f, createdBy: '' }) },
    f.currency && { key: 'cur', label: `Para birimi: ${f.currency}`, onRemove: () => setF({ ...f, currency: '' }) },
    (f.min || f.max) && { key: 'amt', label: `Tutar: ${f.min ? fmtTry(parseNum(f.min), true) : '0'} – ${f.max ? fmtTry(parseNum(f.max), true) : '∞'}`, onRemove: () => setF({ ...f, min: '', max: '' }) },
    f.validity && { key: 'val', label: { expired: 'Süresi dolmuş', soon: '7 gün içinde doluyor', valid: 'Geçerli' }[f.validity], onRemove: () => setF({ ...f, validity: '' }) },
    f.viewed && { key: 'view', label: f.viewed === 'yes' ? 'Müşteri açtı' : 'Müşteri açmadı', onRemove: () => setF({ ...f, viewed: '' }) },
    f.showAll && { key: 'all', label: 'Eski revizyonlar dahil', onRemove: () => setF({ ...f, showAll: false }) },
  ].filter(Boolean) as { key: string; label: ReactNode; onRemove: () => void }[];

  const sortOptions = available.map((c) => ({ key: c.key, label: c.label, dir: c.sort || 'asc' }));

  const cell = (x: QuoteSummary, k: ColKey) => {
    const d = daysUntil(x.validUntil);
    const expired = d != null && d < 0 && (x.status === 'sent' || x.status === 'draft');
    switch (k) {
      case 'number':
        return (
          <div className="font-bold text-[13px] flex items-center gap-1 tabular-nums truncate">
            {x.revision > 1 && <GitBranch className="w-3.5 h-3.5 text-primary shrink-0" />}
            {x.number}
          </div>
        );
      case 'customer':
        return (
          <div className="min-w-0 truncate text-sm" title={[x.customerName, x.title, x.createdByName].filter(Boolean).join(' • ')}>
            <span className="font-bold">{x.customerName}</span>
            {x.title && <span className="text-muted"> · {x.title}</span>}
            {!cols.order.includes('createdBy') || cols.hidden.includes('createdBy') ? x.createdByName && <span className="text-muted text-xs"> · {x.createdByName}</span> : null}
          </div>
        );
      case 'status':
        return (
          <div className="flex items-center gap-1.5 min-w-0">
            <StatusBadge status={x.status} />
            {x.approvalRequired && <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />}
            {x.viewCount > 0 && cols.hidden.includes('views') && (
              <span className="inline-flex items-center gap-0.5 text-[11px] text-muted" title={`${x.viewCount} görüntülenme`}>
                <Eye className="w-3.5 h-3.5" />
                {x.viewCount}
              </span>
            )}
          </div>
        );
      case 'createdBy':
        return <div className="text-[13px] text-muted truncate">{x.createdByName || '—'}</div>;
      case 'date':
        return <div className="text-[13px] text-muted tabular-nums">{fmtDate(x.createdAt)}</div>;
      case 'updated':
        return <div className="text-[13px] text-muted truncate">{fmtRelative(x.updatedAt)}</div>;
      case 'total':
        return <div className="text-right font-extrabold tabular-nums text-sm">{fmtMoney(x.grand, x.currency)}</div>;
      case 'profit':
        return (
          <div className={`text-right text-[13px] font-semibold tabular-nums ${x.profitTry == null || x.profitTry === 0 ? 'text-muted' : x.profitTry < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {x.profitTry == null || x.profitTry === 0 ? '—' : fmtTry(x.profitTry, true)}
          </div>
        );
      case 'valid':
        return <div className={`text-right text-[13px] tabular-nums ${expired ? 'text-rose-500 font-semibold' : 'text-muted'}`}>{fmtDate(x.validUntil)}</div>;
      case 'views':
        return <div className="text-right text-[13px] text-muted tabular-nums">{x.viewCount || '—'}</div>;
    }
  };

  const delBtn = (x: QuoteSummary) =>
    canDelete(x) ? (
      <button
        type="button"
        className="btn-icon w-8 h-8 text-muted hover:text-rose-500 hover:bg-rose-500/10"
        aria-label={`${x.number} teklifini sil`}
        title="Teklifi sil"
        disabled={deleting === x.id}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          remove(x);
        }}
      >
        <Trash2 className="w-4 h-4" />
      </button>
    ) : null;

  const filtersActive = chips.length > 0;

  return (
    <div>
      <PageHeader
        title="Teklifler"
        subtitle={quotes ? `${list.length}${list.length !== quotes.length ? ` / ${quotes.length}` : ''} teklif • toplam ${fmtTry(sum, true)} (KDV dahil)` : 'Teklif arşivi'}
        actions={
          <button className="btn-primary" onClick={() => navigate('/teklifler/yeni')}>
            <Plus className="w-4 h-4" /> Yeni Teklif
          </button>
        }
      />
      <OfflineDraftsCard />
      <div className="flex flex-col lg:flex-row gap-2 mb-2">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="input pl-10" placeholder="Teklif no, müşteri veya proje ara..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {FILTERS.filter((x) => x.v !== 'approval' || isAdmin).map((x) => (
            <button
              key={x.v}
              onClick={() => setParams(x.v ? { durum: x.v } : {})}
              className={`btn-sm btn shrink-0 border ${status === x.v ? 'bg-primary text-primary-fg border-primary' : 'bg-surface border-line text-muted hover:text-fg'}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Popover label="Filtrele" icon={ListFilter} badge={chips.length} active={filtersActive} align="left" width="sm:w-[380px]">
          {(close) => (
            <div className="space-y-4">
              <FilterRow label="Teklif tarihi">
                <DateRangePicker value={f.range} onChange={(range) => setF({ ...f, range })} />
              </FilterRow>
              {creators.length > 1 && (
                <FilterRow label="Hazırlayan">
                  <select className="input-sm" value={f.createdBy} onChange={(e) => setF({ ...f, createdBy: e.target.value })}>
                    <option value="">Herkes</option>
                    {creators.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </FilterRow>
              )}
              <FilterRow label="Tutar (₺, KDV dahil)">
                <div className="grid grid-cols-2 gap-2">
                  <input className="input-sm" inputMode="decimal" placeholder="En az" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
                  <input className="input-sm" inputMode="decimal" placeholder="En çok" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} />
                </div>
              </FilterRow>
              <FilterRow label="Para birimi">
                <Pills value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={[{ value: '' as const, label: 'Hepsi' }, ...CURRENCIES.map((c) => ({ value: c, label: c }))]} />
              </FilterRow>
              <FilterRow label="Geçerlilik">
                <Pills
                  value={f.validity}
                  onChange={(validity) => setF({ ...f, validity })}
                  options={[
                    { value: '', label: 'Hepsi' },
                    { value: 'valid', label: 'Geçerli' },
                    { value: 'soon', label: '7 gün içinde doluyor' },
                    { value: 'expired', label: 'Süresi dolmuş' },
                  ]}
                />
              </FilterRow>
              <FilterRow label="Müşteri linki">
                <Pills
                  value={f.viewed}
                  onChange={(viewed) => setF({ ...f, viewed })}
                  options={[
                    { value: '', label: 'Hepsi' },
                    { value: 'yes', label: 'Açtı' },
                    { value: 'no', label: 'Açmadı' },
                  ]}
                />
              </FilterRow>
              <Toggle checked={f.showAll} onChange={(showAll) => setF({ ...f, showAll })} label="Eski revizyonları da göster" />
              <div className="flex gap-2 pt-1">
                <button className="btn-secondary btn-sm flex-1" onClick={() => setF(EMPTY_FILTERS)}>
                  Temizle
                </button>
                <button className="btn-primary btn-sm flex-1" onClick={close}>
                  {list.length} sonucu göster
                </button>
              </div>
            </div>
          )}
        </Popover>
        <div className="md:hidden">
          <SortSelect sort={sort} onSort={setSort} options={sortOptions} />
        </div>
        <div className="hidden md:block ml-auto">
          <ColumnsMenu columns={available} pref={cols} onChange={setColPref} onReset={() => setColPref(DEFAULT_COLS)} locked={['number', 'customer']} />
        </div>
      </div>
      <ActiveFilters items={chips} onClear={() => setF(EMPTY_FILTERS)} />

      {error ? (
        <div className="card p-4 text-rose-500 text-sm">{error}</div>
      ) : !quotes ? (
        <PageLoader />
      ) : list.length === 0 ? (
        <Empty
          icon={FileText}
          title={q || status || filtersActive ? 'Sonuç bulunamadı' : 'Henüz teklif yok'}
          text={q || status || filtersActive ? 'Filtreleri değiştirin.' : 'İlk teklifinizi oluşturarak başlayın.'}
          action={
            filtersActive ? (
              <button className="btn-secondary" onClick={() => setF(EMPTY_FILTERS)}>
                Filtreleri temizle
              </button>
            ) : !q && !status ? (
              <button className="btn-primary" onClick={() => navigate('/teklifler/yeni')}>
                <Plus className="w-4 h-4" /> Yeni Teklif
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          {/* Masaüstü: sütunlu tablo */}
          <div className="hidden md:block overflow-x-auto">
            <div className="min-w-max md:min-w-0">
              <div className="grid gap-3 px-4 py-2 border-b border-line table-head bg-surface-2/50 items-center" style={{ gridTemplateColumns: grid }}>
                {visible.map((c) => {
                  const dp = drag(c.key);
                  return (
                    <div key={c.key} {...dp} className={`min-w-0 ${c.align === 'right' ? 'text-right' : ''} ${dp.className}`}>
                      <SortHeader k={c.key} sort={sort} onSort={setSort} align={c.align} defaultDir={c.sort}>
                        {c.label}
                      </SortHeader>
                    </div>
                  );
                })}
                <span />
              </div>
              <div className="divide-y divide-line">
                {list.map((x) => (
                  <Link key={x.id} to={`/teklifler/${x.id}`} className={`grid gap-3 px-4 py-1.5 min-h-[44px] hover:bg-surface-2 transition items-center ${x.supersededBy ? 'opacity-60' : ''}`} style={{ gridTemplateColumns: grid }}>
                    {visible.map((c) => (
                      <div key={c.key} className="min-w-0">
                        {cell(x, c.key)}
                      </div>
                    ))}
                    <div className="justify-self-end">{delBtn(x)}</div>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Mobil: sıkı kart satırları */}
          <div className="md:hidden divide-y divide-line">
            {list.map((x) => (
              <Link key={x.id} to={`/teklifler/${x.id}`} className={`flex items-start gap-2 px-3.5 py-2.5 active:bg-surface-2 ${x.supersededBy ? 'opacity-60' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold truncate">{x.customerName}</span>
                    <span className="font-extrabold tabular-nums text-sm shrink-0">{fmtMoney(x.grand, x.currency)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-xs text-muted min-w-0">
                    <StatusBadge status={x.status} className="!text-[10px] !px-1.5" />
                    {x.approvalRequired && <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                    <span className="tabular-nums shrink-0">{x.number}</span>
                    <span className="shrink-0">· {fmtDate(x.createdAt)}</span>
                    {x.title && <span className="truncate">· {x.title}</span>}
                    {isAdmin && x.profitTry != null && x.profitTry !== 0 && (
                      <span className={`ml-auto shrink-0 font-semibold ${x.profitTry < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>kâr {fmtTry(x.profitTry, true)}</span>
                    )}
                  </div>
                </div>
                {delBtn(x)}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
