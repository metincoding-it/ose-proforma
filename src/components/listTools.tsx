import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronUp, Columns3, Eye, EyeOff, GripVertical, ListFilter, RotateCcw, X } from 'lucide-react';

// ---------------- Kalıcı durum (tarayıcıda) ----------------

/** localStorage (veya sessionStorage) ile kalıcı state. Depolama kapalıysa sessizce bellekte çalışır. */
export function usePersisted<T>(key: string, initial: T, session = false): [T, (v: T | ((p: T) => T)) => void] {
  const store = () => {
    try {
      return session ? window.sessionStorage : window.localStorage;
    } catch {
      return null;
    }
  };
  const [val, setVal] = useState<T>(() => {
    try {
      const raw = store()?.getItem(key);
      if (raw == null) return initial;
      const parsed = JSON.parse(raw);
      // Nesnelerde yeni eklenen alanlar varsayılanla tamamlansın
      return initial && typeof initial === 'object' && !Array.isArray(initial) ? { ...initial, ...parsed } : parsed;
    } catch {
      return initial;
    }
  });
  const set = (v: T | ((p: T) => T)) =>
    setVal((prev) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
      try {
        store()?.setItem(key, JSON.stringify(next));
      } catch {
        /* depolama dolu/kapalı */
      }
      return next;
    });
  return [val, set];
}

// ---------------- Sıralama ----------------

export type SortDir = 'asc' | 'desc';
export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

const collator = new Intl.Collator('tr', { sensitivity: 'base', numeric: true });

/** Değer karşılaştırıcı: boş değerler her zaman sona */
export function compareValues(a: unknown, b: unknown, dir: SortDir): number {
  const ea = a == null || a === '';
  const eb = b == null || b === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const r = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
  return dir === 'asc' ? r : -r;
}

export function sortList<T>(list: T[], get: (x: T) => unknown, dir: SortDir): T[] {
  return [...list].sort((x, y) => compareValues(get(x), get(y), dir));
}

/** Tablo başlığında tıklanabilir sıralama */
export function SortHeader<K extends string>({
  k,
  sort,
  onSort,
  children,
  align = 'left',
  defaultDir = 'asc',
}: {
  k: K;
  sort: SortState<K>;
  onSort: (s: SortState<K>) => void;
  children: ReactNode;
  align?: 'left' | 'right';
  defaultDir?: SortDir;
}) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort({ key: k, dir: active ? (sort.dir === 'asc' ? 'desc' : 'asc') : defaultDir })}
      className={`group inline-flex items-center gap-1 uppercase tracking-wide hover:text-fg transition min-w-0 ${align === 'right' ? 'justify-start flex-row-reverse w-full' : ''} ${active ? 'text-fg' : ''}`}
      title="Sıralamak için tıklayın"
    >
      <span className="truncate">{children}</span>
      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-primary' : 'opacity-0 group-hover:opacity-60'}`} />
    </button>
  );
}

/** Mobil/dar ekran için sıralama seçici */
export function SortSelect<K extends string>({
  sort,
  onSort,
  options,
}: {
  sort: SortState<K>;
  onSort: (s: SortState<K>) => void;
  options: { key: K; label: string; dir?: SortDir }[];
}) {
  return (
    <div className="flex items-center gap-1">
      <select
        className="input-sm !w-auto pr-8 font-semibold"
        value={sort.key}
        onChange={(e) => {
          const o = options.find((x) => x.key === e.target.value)!;
          onSort({ key: o.key, dir: o.dir || 'asc' });
        }}
        aria-label="Sıralama"
      >
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn-icon border border-line bg-surface-2 w-9 h-9 shrink-0"
        onClick={() => onSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}
        title={sort.dir === 'asc' ? 'Artan' : 'Azalan'}
        aria-label="Sıralama yönünü değiştir"
      >
        {sort.dir === 'asc' ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
      </button>
    </div>
  );
}

// ---------------- Açılır panel ----------------

export function Popover({
  label,
  icon: Icon,
  badge,
  children,
  align = 'right',
  width = 'sm:w-[320px]',
  active = false,
}: {
  label: ReactNode;
  icon?: typeof ListFilter;
  badge?: number;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right';
  width?: string;
  active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`btn btn-sm border ${active || open ? 'border-primary/50 text-primary bg-primary/5' : 'bg-surface border-line text-muted hover:text-fg'}`}
        aria-expanded={open}
      >
        {Icon && <Icon className="w-4 h-4" />}
        {label}
        {!!badge && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-fg text-[11px] leading-[18px] text-center tabular-nums">{badge}</span>}
        <ChevronDown className={`w-3.5 h-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <>
          {/* Mobilde alttan sayfa, masaüstünde açılır panel */}
          <div className="sm:hidden fixed inset-0 z-[60] bg-black/40" onClick={close} />
          <div
            className={`fixed sm:absolute z-[61] inset-x-0 bottom-0 sm:bottom-auto sm:inset-x-auto ${align === 'right' ? 'sm:right-0' : 'sm:left-0'} sm:top-full sm:mt-1.5 ${width} max-w-none sm:max-w-[calc(100vw-2rem)] card shadow-2xl rounded-b-none sm:rounded-b-2xl rounded-t-3xl sm:rounded-t-2xl p-4 max-h-[80dvh] overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 animate-in`}
          >
            <div className="sm:hidden mx-auto -mt-1 mb-3 w-10 h-1.5 rounded-full bg-line" />
            {typeof children === 'function' ? children(close) : children}
          </div>
        </>
      )}
    </div>
  );
}

/** Filtre panelinde başlıklı satır */
export function FilterRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[12px] font-bold uppercase tracking-wide text-muted">{label}</div>
      {children}
    </div>
  );
}

/** Seçenek düğmeleri (tek seçim) */
export function Pills<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1.5 rounded-lg text-[13px] font-semibold border transition ${value === o.value ? 'bg-primary text-primary-fg border-primary' : 'bg-surface-2 border-line text-muted hover:text-fg'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Uygulanan filtrelerin çipleri */
export function ActiveFilters({ items, onClear }: { items: { key: string; label: ReactNode; onRemove: () => void }[]; onClear: () => void }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 mb-3">
      {items.map((i) => (
        <span key={i.key} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-primary/10 text-primary text-[12px] font-semibold">
          {i.label}
          <button type="button" onClick={i.onRemove} className="w-5 h-5 rounded hover:bg-primary/15 inline-flex items-center justify-center" aria-label="Filtreyi kaldır">
            <X className="w-3.5 h-3.5" />
          </button>
        </span>
      ))}
      <button type="button" onClick={onClear} className="text-[12px] font-bold text-muted hover:text-fg px-1.5">
        Tümünü temizle
      </button>
    </div>
  );
}

// ---------------- Tarih aralığı ----------------

export type DatePreset = '' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'year' | 'custom';
export interface DateRange {
  preset: DatePreset;
  from: string; // YYYY-MM-DD (yerel)
  to: string;
}
export const EMPTY_RANGE: DateRange = { preset: '', from: '', to: '' };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Ön ayarı somut tarih aralığına çevirir (yerel saat, dahil) */
export function resolveRange(r: DateRange): { from: string; to: string } | null {
  const now = new Date();
  const d = (y: number, m: number, day: number) => ymd(new Date(y, m, day));
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (r.preset) {
    case 'today':
      return { from: ymd(now), to: ymd(now) };
    case 'yesterday': {
      const t = new Date(y, m, now.getDate() - 1);
      return { from: ymd(t), to: ymd(t) };
    }
    case '7d':
      return { from: d(y, m, now.getDate() - 6), to: ymd(now) };
    case '30d':
      return { from: d(y, m, now.getDate() - 29), to: ymd(now) };
    case 'month':
      return { from: d(y, m, 1), to: ymd(now) };
    case 'lastMonth':
      return { from: d(y, m - 1, 1), to: d(y, m, 0) };
    case 'year':
      return { from: d(y, 0, 1), to: ymd(now) };
    case 'custom':
      return r.from || r.to ? { from: r.from, to: r.to } : null;
    default:
      return null;
  }
}

/** Yerel gün aralığını ISO (UTC) sınırlarına çevirir: [fromIso, toIso) */
export function rangeToIso(r: DateRange): { fromIso?: string; toIso?: string } {
  const x = resolveRange(r);
  if (!x) return {};
  const out: { fromIso?: string; toIso?: string } = {};
  if (x.from) out.fromIso = new Date(`${x.from}T00:00:00`).toISOString();
  if (x.to) {
    const t = new Date(`${x.to}T00:00:00`);
    t.setDate(t.getDate() + 1);
    out.toIso = t.toISOString();
  }
  return out;
}

export function inRange(iso: string | null | undefined, r: DateRange): boolean {
  const { fromIso, toIso } = rangeToIso(r);
  if (!fromIso && !toIso) return true;
  if (!iso) return false;
  const t = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).getTime();
  if (fromIso && t < new Date(fromIso).getTime()) return false;
  if (toIso && t >= new Date(toIso).getTime()) return false;
  return true;
}

export const PRESET_LABEL: Record<DatePreset, string> = {
  '': 'Tüm zamanlar',
  today: 'Bugün',
  yesterday: 'Dün',
  '7d': 'Son 7 gün',
  '30d': 'Son 30 gün',
  month: 'Bu ay',
  lastMonth: 'Geçen ay',
  year: 'Bu yıl',
  custom: 'Özel aralık',
};

export function rangeLabel(r: DateRange): string {
  if (r.preset !== 'custom') return PRESET_LABEL[r.preset];
  const f = (s: string) => (s ? s.split('-').reverse().join('.') : '…');
  return `${f(r.from)} – ${f(r.to)}`;
}

export function DateRangePicker({ value, onChange, presets = ['', 'today', 'yesterday', '7d', '30d', 'month', 'lastMonth', 'year', 'custom'] }: { value: DateRange; onChange: (r: DateRange) => void; presets?: DatePreset[] }) {
  return (
    <div className="space-y-2">
      <Pills value={value.preset} onChange={(p) => onChange(p === 'custom' ? { preset: 'custom', from: value.from || resolveRange(value)?.from || '', to: value.to || resolveRange(value)?.to || '' } : { preset: p, from: '', to: '' })} options={presets.map((p) => ({ value: p, label: PRESET_LABEL[p] }))} />
      {value.preset === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">
            Başlangıç
            <input type="date" className="input-sm mt-1" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          </label>
          <label className="text-xs text-muted">
            Bitiş
            <input type="date" className="input-sm mt-1" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

// ---------------- Sütun düzeni ----------------

export interface ColumnPref<K extends string = string> {
  order: K[];
  hidden: K[];
}

/** Kayıtlı sütun tercihini, koddaki güncel sütun listesiyle uzlaştırır */
export function normalizeColumns<K extends string>(pref: ColumnPref<K>, all: K[], defaultsHidden: K[] = []): ColumnPref<K> {
  const order = pref.order.filter((k) => all.includes(k));
  for (const k of all) if (!order.includes(k)) order.push(k);
  const hidden = (pref.hidden ?? defaultsHidden).filter((k) => all.includes(k));
  return { order, hidden };
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length || from === to) return arr;
  const a = [...arr];
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
  return a;
}

/** Sütunları göster/gizle ve sırala (yukarı/aşağı veya sürükle-bırak) */
export function ColumnsMenu<K extends string>({
  columns,
  pref,
  onChange,
  onReset,
  locked = [],
}: {
  columns: { key: K; label: string }[];
  pref: ColumnPref<K>;
  onChange: (p: ColumnPref<K>) => void;
  onReset: () => void;
  locked?: K[];
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const label = (k: K) => columns.find((c) => c.key === k)?.label || k;
  const keys = pref.order.filter((k) => columns.some((c) => c.key === k));
  return (
    <Popover label="Sütunlar" icon={Columns3} width="sm:w-[310px]">
      <div className="space-y-1">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[12px] font-bold uppercase tracking-wide text-muted">Sütun düzeni</span>
          <button type="button" className="text-[12px] font-bold text-primary inline-flex items-center gap-1" onClick={onReset}>
            <RotateCcw className="w-3.5 h-3.5" /> Varsayılan
          </button>
        </div>
        <p className="text-xs text-muted mb-2">Sürükleyin veya oklarla sıralayın. Başlıkları tablo üzerinde de sürükleyebilirsiniz.</p>
        {keys.map((k, i) => {
          const hidden = pref.hidden.includes(k);
          const isLocked = locked.includes(k);
          return (
            <div
              key={k}
              draggable
              onDragStart={() => setDrag(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (drag != null) onChange({ ...pref, order: moveItem(keys, drag, i) });
                setDrag(null);
              }}
              className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border ${drag === i ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-surface-2'}`}
            >
              <GripVertical className="w-4 h-4 text-muted cursor-grab shrink-0" />
              <span className={`flex-1 text-sm font-semibold truncate ${hidden ? 'text-muted line-through' : ''}`}>{label(k)}</span>
              <button type="button" className="btn-icon w-7 h-7" disabled={i === 0} onClick={() => onChange({ ...pref, order: moveItem(keys, i, i - 1) })} aria-label="Yukarı">
                <ChevronUp className="w-4 h-4" />
              </button>
              <button type="button" className="btn-icon w-7 h-7" disabled={i === keys.length - 1} onClick={() => onChange({ ...pref, order: moveItem(keys, i, i + 1) })} aria-label="Aşağı">
                <ChevronDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={`btn-icon w-7 h-7 ${isLocked ? 'invisible' : ''}`}
                onClick={() => onChange({ ...pref, hidden: hidden ? pref.hidden.filter((x) => x !== k) : [...pref.hidden, k] })}
                aria-label={hidden ? 'Göster' : 'Gizle'}
                title={hidden ? 'Göster' : 'Gizle'}
              >
                {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4 text-primary" />}
              </button>
            </div>
          );
        })}
      </div>
    </Popover>
  );
}

/** Tablo başlığında sürükle-bırak ile sütun sırası değiştirme için yardımcı */
export function useColumnDrag<K extends string>(order: K[], onOrder: (o: K[]) => void) {
  const [dragKey, setDragKey] = useState<K | null>(null);
  const [overKey, setOverKey] = useState<K | null>(null);
  const props = (k: K) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      setDragKey(k);
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (e: DragEvent) => {
      if (!dragKey) return;
      e.preventDefault();
      if (overKey !== k) setOverKey(k);
    },
    onDragEnd: () => {
      setDragKey(null);
      setOverKey(null);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragKey && dragKey !== k) onOrder(moveItem(order, order.indexOf(dragKey), order.indexOf(k)));
      setDragKey(null);
      setOverKey(null);
    },
    className: `${dragKey === k ? 'opacity-40' : ''} ${overKey === k && dragKey !== k ? 'outline outline-2 outline-primary/50 rounded' : ''} cursor-grab`,
  });
  return props;
}
