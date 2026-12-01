import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Plus, Search, Users, Phone, Building2, UserRound, LayoutGrid, List, ListFilter, MapPin } from 'lucide-react';
import type { Customer } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { fmtTry, fmtRelative, fmtDate } from '../../lib/format';
import { PageHeader, PageLoader, Empty } from '../../components/ui';
import { ActiveFilters, FilterRow, Pills, Popover, SortHeader, SortSelect, inRange, rangeLabel, sortList, usePersisted, DateRangePicker, EMPTY_RANGE, type DateRange, type SortState } from '../../components/listTools';
import CustomerForm from './CustomerForm';

type View = 'grid' | 'list';
type SortKey = 'activity' | 'name' | 'quotes' | 'revenue' | 'created' | 'city';
const SORTS: { key: SortKey; label: string; dir: 'asc' | 'desc' }[] = [
  { key: 'activity', label: 'Son hareket', dir: 'desc' },
  { key: 'name', label: 'Ad (A-Z)', dir: 'asc' },
  { key: 'quotes', label: 'Teklif sayısı', dir: 'desc' },
  { key: 'revenue', label: 'Onaylı ciro', dir: 'desc' },
  { key: 'created', label: 'Kayıt tarihi', dir: 'desc' },
  { key: 'city', label: 'Konum', dir: 'asc' },
];

interface Filters {
  kind: '' | 'person' | 'company';
  quotes: '' | 'with' | 'without' | 'approved';
  city: string;
  range: DateRange;
  missing: '' | 'phone' | 'email';
}
const EMPTY: Filters = { kind: '', quotes: '', city: '', range: EMPTY_RANGE, missing: '' };

const displayName = (c: Customer) => (c.kind === 'company' && c.company ? c.company : c.name || c.company);
const activity = (c: Customer) => c.lastQuoteAt || c.updatedAt || c.createdAt || '';

export default function Customers() {
  const [list, setList] = useState<Customer[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = usePersisted<View>('ose.customers.view', 'grid');
  const [sort, setSort] = usePersisted<SortState<SortKey>>('ose.customers.sort', { key: 'activity', dir: 'desc' });
  const [f, setF] = usePersisted<Filters>('ose.customers.filters', EMPTY, true);
  const load = () =>
    api
      .get<{ customers: Customer[] }>('/customers')
      .then((r) => setList(r.customers))
      .catch((e) => setError(errMsg(e)));
  useEffect(() => {
    load();
  }, []);

  const cities = useMemo(() => [...new Set((list || []).map((c) => c.city.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')), [list]);

  const filtered = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr');
    const digits = s.replace(/\D/g, '');
    const out = (list || []).filter((c) => {
      if (f.kind && c.kind !== f.kind) return false;
      if (f.city && c.city.trim() !== f.city) return false;
      if (f.quotes === 'with' && !c.quoteCount) return false;
      if (f.quotes === 'without' && c.quoteCount) return false;
      if (f.quotes === 'approved' && !(c.approvedTotalTry ?? 0)) return false;
      if (f.missing === 'phone' && c.phone) return false;
      if (f.missing === 'email' && c.email) return false;
      if (f.range.preset && !inRange(activity(c), f.range)) return false;
      if (!s) return true;
      const hay = `${c.company} ${c.name} ${c.phone} ${c.email} ${c.city} ${c.taxNo}`.toLocaleLowerCase('tr');
      return hay.includes(s) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits));
    });
    const get = (c: Customer): unknown => {
      switch (sort.key) {
        case 'name':
          return displayName(c);
        case 'quotes':
          return c.quoteCount ?? 0;
        case 'revenue':
          return c.approvedTotalTry ?? 0;
        case 'created':
          return c.createdAt || '';
        case 'city':
          return c.city;
        default:
          return activity(c);
      }
    };
    return sortList(out, get, sort.dir);
  }, [list, q, f, sort]);

  const chips = [
    f.kind && { key: 'kind', label: f.kind === 'person' ? 'Bireysel' : 'Kurumsal', onRemove: () => setF({ ...f, kind: '' }) },
    f.quotes && { key: 'q', label: { with: 'Teklifi olan', without: 'Teklifi olmayan', approved: 'Onaylı teklifi olan' }[f.quotes], onRemove: () => setF({ ...f, quotes: '' }) },
    f.city && { key: 'city', label: `Konum: ${f.city}`, onRemove: () => setF({ ...f, city: '' }) },
    f.range.preset && { key: 'range', label: `Son hareket: ${rangeLabel(f.range)}`, onRemove: () => setF({ ...f, range: EMPTY_RANGE }) },
    f.missing && { key: 'miss', label: f.missing === 'phone' ? 'Telefonu eksik' : 'E-postası eksik', onRemove: () => setF({ ...f, missing: '' }) },
  ].filter(Boolean) as { key: string; label: ReactNode; onRemove: () => void }[];

  const Icon = ({ c, small = false }: { c: Customer; small?: boolean }) => (
    <div className={`${small ? 'w-8 h-8 rounded-lg' : 'w-11 h-11 rounded-xl'} bg-primary/10 text-primary flex items-center justify-center shrink-0`}>
      {c.kind === 'company' ? <Building2 className={small ? 'w-4 h-4' : 'w-5 h-5'} /> : <UserRound className={small ? 'w-4 h-4' : 'w-5 h-5'} />}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Müşteriler"
        subtitle={list ? `${filtered.length !== list.length ? `${filtered.length} / ` : ''}${list.length} müşteri kartı` : undefined}
        actions={
          <button className="btn-primary" onClick={() => setForm(true)}>
            <Plus className="w-4 h-4" /> Yeni Müşteri
          </button>
        }
      />
      <div className="relative mb-2">
        <Search className="w-5 h-5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
        <input className="input pl-10" placeholder="Firma, isim, telefon, vergi no ara..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Popover label="Filtrele" icon={ListFilter} badge={chips.length} active={chips.length > 0} align="left" width="sm:w-[360px]">
          {(close) => (
            <div className="space-y-4">
              <FilterRow label="Müşteri türü">
                <Pills
                  value={f.kind}
                  onChange={(kind) => setF({ ...f, kind })}
                  options={[
                    { value: '', label: 'Hepsi' },
                    { value: 'person', label: 'Bireysel' },
                    { value: 'company', label: 'Kurumsal' },
                  ]}
                />
              </FilterRow>
              <FilterRow label="Teklif">
                <Pills
                  value={f.quotes}
                  onChange={(quotes) => setF({ ...f, quotes })}
                  options={[
                    { value: '', label: 'Hepsi' },
                    { value: 'with', label: 'Teklifi olan' },
                    { value: 'without', label: 'Teklifsiz' },
                    { value: 'approved', label: 'Onaylı teklifi olan' },
                  ]}
                />
              </FilterRow>
              {cities.length > 0 && (
                <FilterRow label="Konum">
                  <select className="input-sm" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>
                    <option value="">Tüm konumlar</option>
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </FilterRow>
              )}
              <FilterRow label="Son hareket">
                <DateRangePicker value={f.range} onChange={(range) => setF({ ...f, range })} presets={['', '7d', '30d', 'month', 'year', 'custom']} />
              </FilterRow>
              <FilterRow label="Eksik bilgi">
                <Pills
                  value={f.missing}
                  onChange={(missing) => setF({ ...f, missing })}
                  options={[
                    { value: '', label: 'Hepsi' },
                    { value: 'phone', label: 'Telefonu yok' },
                    { value: 'email', label: 'E-postası yok' },
                  ]}
                />
              </FilterRow>
              <div className="flex gap-2 pt-1">
                <button className="btn-secondary btn-sm flex-1" onClick={() => setF(EMPTY)}>
                  Temizle
                </button>
                <button className="btn-primary btn-sm flex-1" onClick={close}>
                  {filtered.length} sonucu göster
                </button>
              </div>
            </div>
          )}
        </Popover>
        <SortSelect sort={sort} onSort={setSort} options={SORTS} />
        <div className="ml-auto inline-flex p-1 rounded-xl bg-surface-2 border border-line">
          {(
            [
              ['grid', LayoutGrid, 'Kart'],
              ['list', List, 'Liste'],
            ] as const
          ).map(([v, I, l]) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-bold transition ${view === v ? 'bg-primary text-primary-fg shadow' : 'text-muted hover:text-fg'}`}
              aria-pressed={view === v}
              title={`${l} görünümü`}
            >
              <I className="w-4 h-4" />
              <span className="hidden sm:inline">{l}</span>
            </button>
          ))}
        </div>
      </div>
      <ActiveFilters items={chips} onClear={() => setF(EMPTY)} />

      {error ? (
        <div className="card p-4 text-rose-500 text-sm">{error}</div>
      ) : !list ? (
        <PageLoader />
      ) : filtered.length === 0 ? (
        <Empty
          icon={Users}
          title={q || chips.length ? 'Sonuç yok' : 'Henüz müşteri yok'}
          text={q || chips.length ? 'Arama veya filtreleri değiştirin.' : 'Müşteri kartları, teklif oluştururken otomatik de kaydedilebilir.'}
          action={
            chips.length ? (
              <button className="btn-secondary" onClick={() => setF(EMPTY)}>
                Filtreleri temizle
              </button>
            ) : (
              !q && (
                <button className="btn-primary" onClick={() => setForm(true)}>
                  <Plus className="w-4 h-4" /> Müşteri Ekle
                </button>
              )
            )
          }
        />
      ) : view === 'grid' ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((c) => (
            <Link key={c.id} to={`/musteriler/${c.id}`} className="card p-4 hover:border-primary/50 transition flex gap-3">
              <Icon c={c} />
              <div className="min-w-0 flex-1">
                <div className="font-extrabold truncate">{displayName(c)}</div>
                {c.kind === 'company' && c.company && c.name && c.name !== c.company && <div className="text-sm text-muted truncate">{c.name}</div>}
                <div className="text-xs text-muted mt-1 flex items-center gap-1 truncate">
                  {c.phone && (
                    <>
                      <Phone className="w-3 h-3" /> {c.phone}
                    </>
                  )}
                  {c.city && <span className="truncate">{c.phone ? '• ' : ''}{c.city}</span>}
                </div>
                <div className="flex items-center gap-3 mt-2.5 text-xs">
                  <span className="chip bg-surface-3 text-muted normal-case">{c.quoteCount} teklif</span>
                  {(c.approvedTotalTry ?? 0) > 0 && <span className="font-bold text-emerald-600 dark:text-emerald-400">{fmtTry(c.approvedTotalTry!, true)} ciro</span>}
                  {c.lastQuoteAt && <span className="text-muted ml-auto">{fmtRelative(c.lastQuoteAt)}</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden md:grid grid-cols-[32px_minmax(0,1.4fr)_140px_minmax(0,1fr)_70px_110px_110px] gap-3 px-4 py-2 border-b border-line table-head bg-surface-2/50 items-center">
            <span />
            <SortHeader k="name" sort={sort} onSort={setSort}>
              Müşteri
            </SortHeader>
            <span>Telefon</span>
            <SortHeader k="city" sort={sort} onSort={setSort}>
              Konum
            </SortHeader>
            <SortHeader k="quotes" sort={sort} onSort={setSort} align="right" defaultDir="desc">
              Teklif
            </SortHeader>
            <SortHeader k="revenue" sort={sort} onSort={setSort} align="right" defaultDir="desc">
              Ciro
            </SortHeader>
            <SortHeader k="activity" sort={sort} onSort={setSort} align="right" defaultDir="desc">
              Son hareket
            </SortHeader>
          </div>
          <div className="divide-y divide-line">
            {filtered.map((c) => (
              <Link
                key={c.id}
                to={`/musteriler/${c.id}`}
                className="grid grid-cols-[32px_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,1.4fr)_140px_minmax(0,1fr)_70px_110px_110px] gap-x-3 gap-y-0.5 px-4 py-1.5 min-h-[44px] items-center hover:bg-surface-2 transition"
              >
                <Icon c={c} small />
                <div className="min-w-0 text-sm truncate">
                  <span className="font-bold">{displayName(c)}</span>
                  {c.kind === 'company' && c.company && c.name && c.name !== c.company && <span className="text-muted"> · {c.name}</span>}
                  <div className="md:hidden text-xs text-muted truncate">{[c.phone, c.city].filter(Boolean).join(' • ') || '—'}</div>
                </div>
                <div className="hidden md:block text-[13px] text-muted tabular-nums truncate">{c.phone || '—'}</div>
                <div className="hidden md:flex items-center gap-1 text-[13px] text-muted truncate">
                  {c.city ? (
                    <>
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{c.city}</span>
                    </>
                  ) : (
                    '—'
                  )}
                </div>
                <div className="text-right text-[13px] tabular-nums md:text-muted">
                  <span className="md:hidden chip bg-surface-3 text-muted normal-case">{c.quoteCount} teklif</span>
                  <span className="hidden md:inline">{c.quoteCount || '—'}</span>
                </div>
                <div className={`hidden md:block text-right text-[13px] font-semibold tabular-nums ${(c.approvedTotalTry ?? 0) > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {(c.approvedTotalTry ?? 0) > 0 ? fmtTry(c.approvedTotalTry!, true) : '—'}
                </div>
                <div className="hidden md:block text-right text-[13px] text-muted" title={fmtDate(activity(c))}>
                  {fmtRelative(activity(c))}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
      <CustomerForm open={form} onClose={() => setForm(false)} onSaved={() => load()} />
    </div>
  );
}
