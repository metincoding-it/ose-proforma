import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Plus, Search, PencilLine, Trash2, FileSpreadsheet, Settings2, Percent, AlertTriangle, Package, Copy, Truck, ListFilter } from 'lucide-react';
import { useSuppliers } from '../../lib/suppliers';
import type { Category, CategoryGroup, Currency, Product, Rates } from '../../../shared/types';
import { CURRENCIES, GROUP_LABEL, MAIN_GROUPS } from '../../../shared/types';
import { convert } from '../../../shared/calc';
import { ActiveFilters, FilterRow, Pills, Popover, SortHeader, SortSelect, sortList, usePersisted, type SortState } from '../../components/listTools';
import { productSummary, productTitle } from '../../../shared/catalog';
import { api, errMsg } from '../../lib/api';
import { useAuth, useData, useUi } from '../../lib/store';
import { fmtMoney, fmtNum, fmtRelative } from '../../lib/format';
import { PageHeader, Thumb, DynIcon, Empty, Modal, Field, NumberInput, Segmented } from '../../components/ui';
import ProductForm from './ProductForm';
import CategoryForm from './CategoryForm';
import ImportExport from './ImportExport';

type SortKey = 'default' | 'name' | 'brand' | 'category' | 'sale' | 'cost' | 'margin' | 'updated';
interface Filters {
  status: '' | 'active' | 'passive';
  brand: string;
  currency: '' | Currency;
  supplier: string; // '' | '__none' | id
  missing: '' | 'cost' | 'photo' | 'sku';
}
const EMPTY: Filters = { status: '', brand: '', currency: '', supplier: '', missing: '' };

const marginOf = (p: Product) =>
  p.costPrice && p.costCurrency === p.saleCurrency && p.salePrice ? ((p.salePrice - p.costPrice) / p.salePrice) * 100 : p.pricingMode === 'margin' && p.marginPct != null ? (p.marginPct / (100 + p.marginPct)) * 100 : null;

export default function Products() {
  const { isAdmin } = useAuth();
  const { categories, products, reloadCatalog, setProducts, settings, categoryMap } = useData();
  const { toast, confirm } = useUi();
  const [params, setParams] = useSearchParams();
  const cat = params.get('kategori') || 'all';
  const grp = (params.get('grup') || 'all') as CategoryGroup | 'all';
  const staleOnly = params.get('eski') === '1';
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [catForm, setCatForm] = useState<{ open: boolean; cat: Category | null }>({ open: false, cat: null });
  const [io, setIo] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adjust, setAdjust] = useState(false);
  const [assign, setAssign] = useState<string | null>(null);
  const { suppliers, reload: reloadSuppliers } = useSuppliers(isAdmin);
  const [pct, setPct] = useState(5);
  const [sort, setSort] = usePersisted<SortState<SortKey>>('ose.products.sort', { key: 'default', dir: 'asc' });
  const [f, setF] = usePersisted<Filters>('ose.products.filters', EMPTY, true);
  const [rates, setRates] = useState<Rates | null>(null);
  const needsRates = sort.key === 'sale' || sort.key === 'cost';
  useEffect(() => {
    if (!needsRates || rates) return;
    api
      .get<{ rates: Rates }>('/rates')
      .then((r) => setRates(r.rates))
      .catch(() => null);
  }, [needsRates, rates]);
  const brands = useMemo(() => [...new Set(products.map((p) => p.brand.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')), [products]);
  const [target, setTarget] = useState<'sale' | 'cost' | 'both'>('sale');

  const staleBefore = Date.now() - settings.quote.stalePriceDays * 864e5;
  const isStale = (p: Product) => !p.priceUpdatedAt || new Date(p.priceUpdatedAt).getTime() < staleBefore;

  const groupCats = useMemo(() => (grp === 'all' ? categories : categories.filter((c) => c.group === grp)), [categories, grp]);
  const groupCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of products) {
      const g = categoryMap.get(p.categoryId)?.group || '';
      m[g] = (m[g] || 0) + 1;
    }
    return m;
  }, [products, categoryMap]);
  const usedGroups = useMemo(() => {
    const set = new Set(categories.map((c) => c.group));
    return (['', ...MAIN_GROUPS] as CategoryGroup[]).filter((g) => g !== '' || set.has(''));
  }, [categories]);

  const list = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr');
    const out = products.filter((p) => {
      if (staleOnly && !isStale(p)) return false;
      if (grp !== 'all' && (categoryMap.get(p.categoryId)?.group || '') !== grp) return false;
      if (f.status === 'active' && !p.active) return false;
      if (f.status === 'passive' && p.active) return false;
      if (f.brand && p.brand.trim() !== f.brand) return false;
      if (f.currency && p.saleCurrency !== f.currency) return false;
      if (f.supplier === '__none' && p.supplierId) return false;
      if (f.supplier && f.supplier !== '__none' && p.supplierId !== f.supplier) return false;
      if (f.missing === 'cost' && p.costPrice != null && p.costPrice > 0) return false;
      if (f.missing === 'photo' && p.photo) return false;
      if (f.missing === 'sku' && p.sku) return false;
      if (!s && cat !== 'all' && p.categoryId !== cat) return false;
      if (!s) return true;
      return `${p.sku} ${p.brand} ${p.name} ${p.description} ${Object.values(p.specs).join(' ')}`.toLocaleLowerCase('tr').includes(s);
    });
    if (sort.key === 'default') return sort.dir === 'asc' ? out : [...out].reverse();
    const toTry = (v: number | null | undefined, c?: Currency) => (v == null ? null : rates ? convert(v, c || 'USD', 'TRY', rates) : c === 'TRY' ? v : null);
    const get = (p: Product): unknown => {
      switch (sort.key) {
        case 'name':
          return productTitle(p);
        case 'brand':
          return `${p.brand} ${p.name}`;
        case 'category':
          return categoryMap.get(p.categoryId)?.label || '';
        case 'sale':
          return toTry(p.salePrice, p.saleCurrency) ?? p.salePrice;
        case 'cost':
          return p.costPrice == null ? null : (toTry(p.costPrice, p.costCurrency) ?? p.costPrice);
        case 'margin':
          return marginOf(p);
        case 'updated':
          return p.priceUpdatedAt || '';
      }
    };
    return sortList(out, get, sort.dir);
  }, [products, q, cat, grp, staleOnly, categoryMap, f, sort, rates]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortOptions: { key: SortKey; label: string; dir: 'asc' | 'desc' }[] = [
    { key: 'default', label: 'Varsayılan sıra', dir: 'asc' },
    { key: 'name', label: 'Ürün adı', dir: 'asc' },
    { key: 'brand', label: 'Marka', dir: 'asc' },
    { key: 'category', label: 'Kategori', dir: 'asc' },
    { key: 'sale', label: 'Satış fiyatı', dir: 'desc' },
    ...(isAdmin
      ? ([
          { key: 'cost', label: 'Alış fiyatı', dir: 'desc' },
          { key: 'margin', label: 'Marj', dir: 'desc' },
        ] as const)
      : []),
    { key: 'updated', label: 'Fiyat güncelleme', dir: 'desc' },
  ];

  const supplierName = (id: string) => (id === '__none' ? 'Tedarikçisiz' : suppliers.find((x) => x.id === id)?.name || 'Tedarikçi');
  const chips = [
    f.status && { key: 'st', label: f.status === 'active' ? 'Aktif' : 'Pasif', onRemove: () => setF({ ...f, status: '' }) },
    f.brand && { key: 'br', label: `Marka: ${f.brand}`, onRemove: () => setF({ ...f, brand: '' }) },
    f.currency && { key: 'cur', label: `Para birimi: ${f.currency}`, onRemove: () => setF({ ...f, currency: '' }) },
    f.supplier && { key: 'sup', label: supplierName(f.supplier), onRemove: () => setF({ ...f, supplier: '' }) },
    f.missing && { key: 'mis', label: { cost: 'Alış fiyatı yok', photo: 'Fotoğrafı yok', sku: 'Stok kodu yok' }[f.missing], onRemove: () => setF({ ...f, missing: '' }) },
  ].filter(Boolean) as { key: string; label: ReactNode; onRemove: () => void }[];

  const setFilter = (next: { grup?: string; kategori?: string }) => {
    const o: Record<string, string> = {};
    const g = next.grup ?? (grp === 'all' ? undefined : grp);
    if (g && g !== 'all') o.grup = g;
    if (next.kategori && next.kategori !== 'all') o.kategori = next.kategori;
    setParams(o);
  };

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of products) m[p.categoryId] = (m[p.categoryId] || 0) + 1;
    return m;
  }, [products]);

  const openNew = () => {
    setEditing(activeCatFor(cat) ? (emptyFor(cat, settings.quote.defaultVatRate) as Product) : null);
    setFormOpen(true);
  };
  const openEdit = (p: Product) => {
    setEditing(p);
    setFormOpen(true);
  };
  const duplicate = (p: Product) => {
    setEditing({ ...p, id: '', sku: p.sku ? `${p.sku}-KOPYA` : '', name: `${p.name} (kopya)`, version: 0 });
    setFormOpen(true);
  };
  const del = async (p: Product) => {
    if (!(await confirm({ title: 'Ürün silinsin mi?', message: `${productTitle(p)} silinecek. Mevcut tekliflerdeki kalemler etkilenmez.`, danger: true, confirmText: 'Sil' }))) return;
    try {
      await api.del(`/products/${p.id}`);
      setProducts((ps) => ps.filter((x) => x.id !== p.id));
      toast('Ürün silindi.');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const onSaved = (p: Product) => setProducts((ps) => (ps.some((x) => x.id === p.id) ? ps.map((x) => (x.id === p.id ? p : x)) : [p, ...ps]));

  const runAdjust = async () => {
    try {
      await api.post('/products/adjust', { ids: [...selected], pct, target });
      await reloadCatalog();
      toast(`${selected.size} ürünün fiyatı %${pct} güncellendi.`);
      setSelected(new Set());
      setAdjust(false);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const runAssign = async () => {
    try {
      await api.post('/purchasing/assign', { productIds: [...selected], supplierId: assign || null });
      await Promise.all([reloadCatalog(), reloadSuppliers()]);
      toast(`${selected.size} ürünün tedarikçisi güncellendi.`);
      setSelected(new Set());
      setAssign(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const activeCat = categoryMap.get(cat);
  function activeCatFor(id: string) {
    return categoryMap.get(id);
  }

  return (
    <div>
      <PageHeader
        title="Ürünler"
        subtitle={`${products.length} ürün • ${categories.length} kategori`}
        actions={
          isAdmin && (
            <>
              <button className="btn-secondary" onClick={() => setIo(true)}>
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
              <button className="btn-primary" onClick={openNew} disabled={!categories.length}>
                <Plus className="w-4 h-4" /> Yeni Ürün
              </button>
            </>
          )
        }
      />

      {/* ANA KATEGORİLER */}
      <div className="flex gap-1 p-1 mb-4 rounded-2xl bg-surface-2 border border-line overflow-x-auto no-scrollbar">
        {(['all', ...usedGroups] as (CategoryGroup | 'all')[]).map((g) => (
          <button
            key={g || 'genel'}
            onClick={() => setFilter({ grup: g, kategori: 'all' })}
            className={`flex-1 shrink-0 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[13px] sm:text-sm font-bold whitespace-nowrap transition ${
              grp === g ? 'bg-primary text-primary-fg shadow' : 'text-muted hover:text-fg'
            }`}
          >
            {g === 'all' ? 'Tümü' : GROUP_LABEL[g]}
            <span className="text-[11px] opacity-70 tabular-nums">{g === 'all' ? products.length : groupCounts[g] || 0}</span>
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-[240px_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
        {/* KATEGORİLER */}
        <aside className="min-w-0 lg:sticky lg:top-6">
          <div className="flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 lg:card lg:p-2">
            {[{ id: 'all', label: grp === 'all' ? 'Tüm Ürünler' : `Tüm ${GROUP_LABEL[grp]}`, icon: 'Package' } as Category, ...groupCats].map((c) => (
              <div key={c.id} className="group flex items-center shrink-0">
                <button
                  onClick={() => setFilter({ kategori: c.id })}
                  className={`flex-1 flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold transition whitespace-nowrap ${
                    cat === c.id && !staleOnly ? 'bg-primary/12 text-primary border border-primary/30 lg:border-0' : 'text-muted hover:text-fg hover:bg-surface-2 bg-surface lg:bg-transparent border border-line lg:border-0'
                  }`}
                >
                  <DynIcon name={c.icon} className="w-[18px] h-[18px]" />
                  <span className="flex-1 text-left">{c.label}</span>
                  <span className="text-xs opacity-70">{c.id === 'all' ? (grp === 'all' ? products.length : groupCounts[grp] || 0) : counts[c.id] || 0}</span>
                </button>
                {isAdmin && c.id !== 'all' && (
                  <button className="hidden lg:flex btn-icon w-8 h-8 opacity-0 group-hover:opacity-100" onClick={() => setCatForm({ open: true, cat: c })} title="Kategoriyi düzenle">
                    <Settings2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
            {isAdmin && (
              <button onClick={() => setCatForm({ open: true, cat: null })} className="shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-primary border border-dashed border-primary/40 hover:bg-primary/5">
                <Plus className="w-4 h-4" /> Kategori
              </button>
            )}
          </div>
        </aside>

        <div className="min-w-0 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input className="input pl-10" placeholder="Marka, model, stok kodu, özellik..." value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {isAdmin && activeCat && (
              <button className="btn-secondary lg:hidden" onClick={() => setCatForm({ open: true, cat: activeCat })}>
                <Settings2 className="w-4 h-4" /> Kategori ayarı
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Popover label="Filtrele" icon={ListFilter} badge={chips.length} active={chips.length > 0} align="left" width="sm:w-[360px]">
              {(close) => (
                <div className="space-y-4">
                  <FilterRow label="Durum">
                    <Pills
                      value={f.status}
                      onChange={(status) => setF({ ...f, status })}
                      options={[
                        { value: '', label: 'Hepsi' },
                        { value: 'active', label: 'Aktif' },
                        { value: 'passive', label: 'Pasif' },
                      ]}
                    />
                  </FilterRow>
                  {brands.length > 0 && (
                    <FilterRow label="Marka">
                      <select className="input-sm" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
                        <option value="">Tüm markalar</option>
                        {brands.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </FilterRow>
                  )}
                  <FilterRow label="Satış para birimi">
                    <Pills value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={[{ value: '' as const, label: 'Hepsi' }, ...CURRENCIES.map((c) => ({ value: c, label: c }))]} />
                  </FilterRow>
                  {isAdmin && (
                    <FilterRow label="Tedarikçi">
                      <select className="input-sm" value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })}>
                        <option value="">Hepsi</option>
                        <option value="__none">Tedarikçi atanmamış</option>
                        {suppliers.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </FilterRow>
                  )}
                  <FilterRow label="Eksik bilgi">
                    <Pills
                      value={f.missing}
                      onChange={(missing) => setF({ ...f, missing })}
                      options={[
                        { value: '' as const, label: 'Hepsi' },
                        ...(isAdmin ? [{ value: 'cost' as const, label: 'Alış fiyatı yok' }] : []),
                        { value: 'photo' as const, label: 'Fotoğrafı yok' },
                        { value: 'sku' as const, label: 'Stok kodu yok' },
                      ]}
                    />
                  </FilterRow>
                  <div className="flex gap-2 pt-1">
                    <button className="btn-secondary btn-sm flex-1" onClick={() => setF(EMPTY)}>
                      Temizle
                    </button>
                    <button className="btn-primary btn-sm flex-1" onClick={close}>
                      {list.length} sonucu göster
                    </button>
                  </div>
                </div>
              )}
            </Popover>
            <SortSelect sort={sort} onSort={setSort} options={sortOptions} />
            <span className="ml-auto text-xs text-muted tabular-nums">{list.length} ürün</span>
          </div>
          <ActiveFilters items={chips} onClear={() => setF(EMPTY)} />
          {staleOnly && (
            <div className="card p-3 text-sm flex items-center gap-2 border-amber-500/40">
              <AlertTriangle className="w-4 h-4 text-amber-500" /> {settings.quote.stalePriceDays} günden uzun süredir fiyatı güncellenmeyen ürünler gösteriliyor.
              <button className="ml-auto text-primary font-bold" onClick={() => setParams({})}>
                Filtreyi kaldır
              </button>
            </div>
          )}
          {isAdmin && selected.size > 0 && (
            <div className="card p-3 flex flex-wrap items-center gap-3 border-primary/40 bg-primary/95 lg:bg-primary/5 text-primary-fg lg:text-fg fixed lg:sticky left-3 right-3 bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-auto lg:top-2 z-30 shadow-2xl lg:shadow-none">
              <span className="text-sm font-bold">{selected.size} ürün seçildi</span>
              <button className="btn-sm btn bg-white text-primary lg:bg-primary lg:text-primary-fg" onClick={() => setAdjust(true)}>
                <Percent className="w-4 h-4" /> Toplu fiyat güncelle
              </button>
              <button className="btn-sm btn bg-white text-primary lg:bg-primary lg:text-primary-fg" onClick={() => setAssign(suppliers[0]?.id || '')}>
                <Truck className="w-4 h-4" /> Tedarikçi ata
              </button>
              <button className="btn-sm btn text-current opacity-90 hover:opacity-100" onClick={() => setSelected(new Set())}>
                Seçimi temizle
              </button>
            </div>
          )}

          {list.length === 0 ? (
            <Empty
              icon={Package}
              title={products.length ? 'Ürün bulunamadı' : 'Henüz ürün yok'}
              text={products.length ? 'Arama, kategori veya filtreleri değiştirin.' : 'Ürünleri tek tek ekleyebilir veya Excel ile toplu yükleyebilirsiniz.'}
              action={
                chips.length ? (
                  <button className="btn-secondary" onClick={() => setF(EMPTY)}>
                    Filtreleri temizle
                  </button>
                ) : isAdmin && !products.length ? (
                  <div className="flex gap-2">
                    <button className="btn-primary" onClick={openNew}>
                      <Plus className="w-4 h-4" /> Ürün Ekle
                    </button>
                    <button className="btn-secondary" onClick={() => setIo(true)}>
                      <FileSpreadsheet className="w-4 h-4" /> Excel'den Yükle
                    </button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <div className="card overflow-hidden">
              {isAdmin && (
                <div className="hidden md:grid grid-cols-[28px_52px_minmax(0,1fr)_120px_130px_100px_100px] gap-3 px-4 py-2.5 border-b border-line table-head items-center">
                  <input type="checkbox" checked={list.length > 0 && list.every((p) => selected.has(p.id))} onChange={(e) => setSelected(e.target.checked ? new Set(list.map((p) => p.id)) : new Set())} />
                  <span />
                  <SortHeader k="name" sort={sort} onSort={setSort}>
                    Ürün
                  </SortHeader>
                  <SortHeader k="cost" sort={sort} onSort={setSort} align="right" defaultDir="desc">
                    Alış
                  </SortHeader>
                  <SortHeader k="sale" sort={sort} onSort={setSort} align="right" defaultDir="desc">
                    Satış
                  </SortHeader>
                  <SortHeader k="margin" sort={sort} onSort={setSort} align="right" defaultDir="desc">
                    Marj
                  </SortHeader>
                  <span />
                </div>
              )}
              <div className="divide-y divide-line">
                {list.map((p) => {
                  const c = categoryMap.get(p.categoryId);
                  const stale = isStale(p);
                  const marginPct = marginOf(p);
                  return (
                    <div
                      key={p.id}
                      className={`grid ${isAdmin ? 'grid-cols-[28px_52px_minmax(0,1fr)_auto] md:grid-cols-[28px_52px_minmax(0,1fr)_120px_130px_100px_100px]' : 'grid-cols-[52px_minmax(0,1fr)_auto]'} gap-3 px-4 py-2 items-center hover:bg-surface-2/60 ${!p.active ? 'opacity-50' : ''}`}
                    >
                      {isAdmin && <input type="checkbox" className="w-5 h-5 md:w-4 md:h-4" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />}
                      <Thumb src={p.photo} icon={c?.icon} className="w-12 h-12" />
                      <div className={`min-w-0 ${isAdmin ? 'cursor-pointer md:cursor-auto' : ''}`} onClick={isAdmin ? () => window.innerWidth < 768 && openEdit(p) : undefined}>
                        <div className="text-[11px] font-bold text-primary uppercase truncate">
                          {c?.label}
                          {p.sku && <span className="text-muted"> • {p.sku}</span>}
                          {!p.active && <span className="text-muted"> • Pasif</span>}
                        </div>
                        <div className="font-bold leading-snug line-clamp-2 md:line-clamp-none md:truncate break-words">{productTitle(p)}</div>
                        <div className="text-xs text-muted truncate">{productSummary(p, c) || '—'}</div>
                      </div>
                      {isAdmin ? (
                        <>
                          <div className="hidden md:block text-right text-sm tabular-nums text-muted">{p.costPrice != null ? fmtMoney(p.costPrice, p.costCurrency || 'USD') : '—'}</div>
                          <div className="text-right">
                            <div className="font-extrabold tabular-nums">{fmtMoney(p.salePrice, p.saleCurrency)}</div>
                            <div className={`text-[11px] ${stale ? 'text-amber-500 font-semibold' : 'text-muted'}`} title="Son fiyat güncellemesi">
                              {stale && <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" />}
                              {p.priceUpdatedAt ? fmtRelative(p.priceUpdatedAt) : 'tarih yok'}
                            </div>
                          </div>
                          <div className={`hidden md:block text-right text-sm font-bold ${marginPct == null ? 'text-muted' : marginPct < 10 ? 'text-rose-500' : marginPct < 20 ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            {marginPct == null ? '—' : `%${fmtNum(marginPct, 1)}`}
                          </div>
                          <div className="col-start-3 col-span-2 md:col-start-auto md:col-span-1 flex justify-end gap-1 -mt-2 md:mt-0 [&>button]:w-9 [&>button]:h-9 md:[&>button]:w-8 md:[&>button]:h-8">
                            <button className="btn-icon w-8 h-8" onClick={() => duplicate(p)} title="Kopyala">
                              <Copy className="w-4 h-4" />
                            </button>
                            <button className="btn-icon w-8 h-8" onClick={() => openEdit(p)} title="Düzenle">
                              <PencilLine className="w-4 h-4" />
                            </button>
                            <button className="btn-icon w-8 h-8 hover:text-rose-500" onClick={() => del(p)} title="Sil">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="text-right">
                          <div className="font-extrabold tabular-nums">{fmtMoney(p.salePrice, p.saleCurrency)}</div>
                          <div className="text-[11px] text-muted">{p.vatRate > 0 ? `+ KDV %${p.vatRate}` : 'KDV yok'}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {isAdmin && (
        <>
          <ProductForm open={formOpen} onClose={() => setFormOpen(false)} initial={editing} categories={categories} onSaved={onSaved} defaultGroup={grp === 'all' ? '' : grp} />
          <CategoryForm open={catForm.open} initial={catForm.cat} defaultGroup={grp === 'all' ? '' : grp} onClose={() => setCatForm({ open: false, cat: null })} onSaved={reloadCatalog} />
          <ImportExport open={io} onClose={() => setIo(false)} products={products} categories={categories} onDone={reloadCatalog} />
          <Modal
            open={adjust}
            onClose={() => setAdjust(false)}
            title="Toplu Fiyat Güncelleme"
            size="sm"
            footer={
              <button className="btn-primary" onClick={runAdjust}>
                Uygula
              </button>
            }
          >
            <div className="space-y-4">
              <p className="text-sm text-muted">Seçili {selected.size} ürünün fiyatı yüzde olarak artırılır (zam) veya negatif değerle düşürülür.</p>
              <Field label="Oran">
                <NumberInput value={pct} onChange={setPct} suffix="%" />
              </Field>
              <Field label="Uygulanacak fiyat">
                <Segmented
                  size="sm"
                  value={target}
                  onChange={setTarget}
                  options={[
                    { value: 'sale', label: 'Satış' },
                    { value: 'cost', label: 'Alış' },
                    { value: 'both', label: 'İkisi de' },
                  ]}
                />
              </Field>
              <p className="text-xs text-muted">“Kâr % ile hesapla” modundaki ürünlerde alış fiyatı değişince satış fiyatı otomatik yeniden hesaplanır.</p>
            </div>
          </Modal>
          <Modal
            open={assign !== null}
            onClose={() => setAssign(null)}
            title="Tedarikçi Ata"
            size="sm"
            footer={
              <button className="btn-primary" onClick={runAssign}>
                Uygula
              </button>
            }
          >
            <div className="space-y-4">
              <p className="text-sm text-muted">Seçili {selected.size} ürün satın alma listesinde bu tedarikçi altında gruplanır.</p>
              <Field label="Tedarikçi" hint={suppliers.length ? undefined : 'Henüz tedarikçi yok – Satın Alma → Tedarikçiler bölümünden ekleyin.'}>
                <select className="input" value={assign || ''} onChange={(e) => setAssign(e.target.value)}>
                  <option value="">— Tedarikçiyi kaldır —</option>
                  {suppliers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Modal>
        </>
      )}
    </div>
  );
}

function emptyFor(categoryId: string, vatRate: number): Partial<Product> {
  return {
    id: '',
    categoryId,
    sku: '',
    brand: '',
    name: '',
    description: '',
    specs: {},
    unit: 'Adet',
    photo: '',
    costPrice: null,
    costCurrency: 'USD',
    pricingMode: 'fixed',
    marginPct: null,
    salePrice: 0,
    saleCurrency: 'USD',
    vatRate,
    active: true,
    priceUpdatedAt: null,
    updatedAt: null,
    version: 0,
  };
}
