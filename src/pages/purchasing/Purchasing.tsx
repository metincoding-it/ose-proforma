import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ClipboardList,
  Truck,
  PackageCheck,
  Plus,
  PencilLine,
  Trash2,
  FileDown,
  FileSpreadsheet,
  MessageCircle,
  Mail,
  Copy,
  CheckCircle2,
  RefreshCw,
  Search,
  Phone,
  ListChecks,
  Send,
  Ban,
} from 'lucide-react';
import type { BomItem, PoItem, PoStatus, PurchaseOrder, Supplier } from '../../../shared/types';
import { PO_STATUS_LABEL } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useData, useUi } from '../../lib/store';
import { useSuppliers } from '../../lib/suppliers';
import { fmtDate, fmtNum, fmtTry, todayIso, waLink } from '../../lib/format';
import { PageHeader, PageLoader, Empty, Modal, Field, Toggle, NumberInput, Spinner } from '../../components/ui';
import { buildPoPdf, exportPoExcel, mailtoLink, poFileName, poText, poTotals, type PoDoc } from './poExport';

type Tab = 'needs' | 'orders' | 'suppliers';

interface PQ {
  id: string;
  number: string;
  status: string;
  title: string;
  customerName: string;
  approvedAt: string | null;
  createdAt: string;
  grandTry: number;
  orders: string[];
}

const UNASSIGNED = { name: 'Tedarikçi atanmamış', contact: '', phone: '', email: '' };

const PO_STYLE: Record<PoStatus, string> = {
  draft: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300',
  sent: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  received: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  cancelled: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
};

async function downloadPdf(po: PoDoc, company: Parameters<typeof buildPoPdf>[1], accent: string) {
  const blob = await buildPoPdf(po, company, accent);
  const { savePdf } = await import('../../pdf/quotePdf');
  await savePdf(blob, poFileName(po, 'pdf'), 'download');
}

const orderToDoc = (o: PurchaseOrder): PoDoc => ({
  number: o.number,
  date: o.createdAt,
  supplier: o.supplier,
  items: o.items,
  note: o.note,
  quoteNumbers: o.quoteNumbers,
  showPrices: o.showPrices,
});

// =============== İHTİYAÇ LİSTESİ ===============

function NeedsTab({ preselect, onOrdersCreated }: { preselect: string[]; onOrdersCreated: () => void }) {
  const { settings } = useData();
  const { toast } = useUi();
  const { suppliers, reload: reloadSuppliers } = useSuppliers();
  const supMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const [quotes, setQuotes] = useState<PQ[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [hideOrdered, setHideOrdered] = useState(true);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set(preselect));
  const [includeCustom, setIncludeCustom] = useState(false);
  const [includeServices, setIncludeServices] = useState(false);
  const [bom, setBom] = useState<{ items: BomItem[]; quotes: { id: string; number: string; customerName: string }[] } | null>(null);
  const [busy, setBusy] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showPrices, setShowPrices] = useState(false);
  const [created, setCreated] = useState<Record<string, PurchaseOrder>>({});

  const loadQuotes = () =>
    api
      .get<{ quotes: PQ[] }>(`/purchasing/quotes${showAll ? '?status=all' : ''}`)
      .then((r) => setQuotes(r.quotes))
      .catch((e) => toast(errMsg(e), 'error'));
  useEffect(() => {
    loadQuotes();
  }, [showAll]); // eslint-disable-line react-hooks/exhaustive-deps

  const build = async (ids = [...sel]) => {
    if (!ids.length) return toast('En az bir proje (teklif) seçin.', 'info');
    setBusy('bom');
    try {
      const r = await api.post<{ items: BomItem[]; quotes: { id: string; number: string; customerName: string }[] }>('/purchasing/bom', { quoteIds: ids, includeCustom, includeServices });
      setBom(r);
      setQty(Object.fromEntries(r.items.map((i) => [i.key, i.qty])));
      setCreated({});
      if (!r.items.length) toast('Seçili tekliflerde satın alınacak katalog ürünü bulunamadı.', 'info');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  // Teklif ekranından ?teklif= ile gelindiyse listeyi hemen çıkar
  useEffect(() => {
    if (preselect.length) build(preselect);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = (quotes || []).filter((x) => (!hideOrdered || !x.orders.length || sel.has(x.id)) && (!q || `${x.number} ${x.customerName} ${x.title}`.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'))));

  const groups = useMemo(() => {
    const m = new Map<string, BomItem[]>();
    for (const i of bom?.items || []) {
      const k = i.supplierId && supMap.has(i.supplierId) ? i.supplierId : '';
      m.set(k, [...(m.get(k) || []), i]);
    }
    return [...m.entries()].sort(([a], [b]) => (a ? (supMap.get(a)?.name || '') : '~').localeCompare(b ? (supMap.get(b)?.name || '') : '~', 'tr'));
  }, [bom, supMap]);

  const quoteNumbers = (bom?.quotes || []).map((x) => x.number);
  const toPoItems = (items: BomItem[]): PoItem[] =>
    items
      .map((i) => ({ productId: i.productId, sku: i.sku, brand: i.brand, model: i.model, unit: i.unit, qty: qty[i.key] ?? i.qty, unitCost: i.unitCost ?? null, costCurrency: i.costCurrency }))
      .filter((i) => i.qty > 0);
  const docFor = (key: string, items: BomItem[]): PoDoc => {
    const s = key ? supMap.get(key) : undefined;
    return {
      number: created[key]?.number,
      date: created[key]?.createdAt || new Date().toISOString(),
      supplier: s ? { name: s.name, contact: s.contact, phone: s.phone, email: s.email } : UNASSIGNED,
      items: toPoItems(items),
      note: notes[key] || '',
      quoteNumbers,
      showPrices,
    };
  };

  const createOrders = async (keys: string[], status: PoStatus = 'draft') => {
    const todo = keys.filter((k) => !created[k]);
    if (!todo.length) return created;
    const body = {
      quoteIds: bom?.quotes.map((x) => x.id) || [],
      orders: todo.map((k) => ({ supplierId: k || null, items: toPoItems(groups.find(([g]) => g === k)?.[1] || []), note: notes[k] || '', showPrices, status })),
    };
    const r = await api.post<{ orders: PurchaseOrder[] }>('/purchasing/orders', body);
    const next = { ...created };
    r.orders.forEach((o) => (next[o.supplierId || ''] = o));
    setCreated(next);
    loadQuotes();
    onOrdersCreated();
    return next;
  };

  const createAll = async () => {
    const keys = groups.map(([k]) => k).filter((k) => k);
    if (!keys.length) return toast('Önce ürünlere tedarikçi atayın.', 'info');
    setBusy('create');
    try {
      const next = await createOrders(keys);
      toast(`${keys.filter((k) => next[k]).length} tedarikçi için sipariş oluşturuldu.`);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const sendWhatsApp = async (key: string, items: BomItem[]) => {
    const w = window.open('about:blank', '_blank');
    try {
      const next = key ? await createOrders([key], 'sent') : created;
      if (key && next[key] && next[key].status === 'draft') {
        await api.put(`/purchasing/orders/${next[key].id}`, { status: 'sent' });
      }
      const doc = { ...docFor(key, items), number: next[key]?.number };
      const url = waLink(doc.supplier.phone, poText(doc, settings.company));
      if (w) w.location.href = url;
      else location.href = url;
    } catch (e) {
      w?.close();
      toast(errMsg(e), 'error');
    }
  };
  const sendMail = async (key: string, items: BomItem[]) => {
    try {
      const next = key ? await createOrders([key], 'sent') : created;
      location.href = mailtoLink({ ...docFor(key, items), number: next[key]?.number }, settings.company);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const pdf = async (key: string, items: BomItem[]) => {
    setBusy('pdf:' + key);
    try {
      await downloadPdf(docFor(key, items), settings.company, settings.quote.accentColor);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const excelAll = async () => {
    setBusy('xlsx');
    try {
      await exportPoExcel(
        groups.map(([k, items]) => docFor(k, items)),
        settings.company,
        `Satin_Alma_${todayIso()}.xlsx`
      );
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const assign = async (item: BomItem, supplierId: string) => {
    if (!item.productId) return;
    try {
      await api.post('/purchasing/assign', { productIds: [item.productId], supplierId: supplierId || null });
      setBom((b) => (b ? { ...b, items: b.items.map((x) => (x.productId === item.productId ? { ...x, supplierId: supplierId || null } : x)) } : b));
      reloadSuppliers();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  if (!quotes) return <PageLoader />;

  return (
    <div className="space-y-5">
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex flex-wrap items-center gap-3">
          <div className="font-extrabold flex-1 min-w-[160px]">1. Projeleri seçin</div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="input-sm pl-9" placeholder="Teklif no, müşteri..." value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="px-4 py-2.5 border-b border-line flex flex-wrap gap-x-6 gap-y-2.5">
          <Toggle checked={hideOrdered} onChange={setHideOrdered} label="Siparişi verilmişleri gizle" />
          <Toggle checked={showAll} onChange={setShowAll} label="Bekleyen teklifleri de göster" hint="Onay beklerken malzemeyi önceden planlamak için" />
        </div>
        {visible.length === 0 ? (
          <p className="p-6 text-sm text-muted">{quotes.length ? 'Filtreye uyan teklif yok.' : 'Henüz onaylanmış teklif yok. Teklif onaylandığında burada listelenir.'}</p>
        ) : (
          <div className="divide-y divide-line max-h-[380px] overflow-y-auto">
            {visible.map((x) => (
              <label key={x.id} className={`flex items-center gap-3 px-4 py-3 cursor-pointer ${sel.has(x.id) ? 'bg-primary/5' : 'hover:bg-surface-2'}`}>
                <input
                  type="checkbox"
                  className="w-5 h-5 md:w-4 md:h-4 shrink-0"
                  checked={sel.has(x.id)}
                  onChange={() =>
                    setSel((s) => {
                      const n = new Set(s);
                      if (n.has(x.id)) n.delete(x.id);
                      else n.add(x.id);
                      return n;
                    })
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm">{x.number}</span>
                    {x.status !== 'approved' && <span className="chip bg-amber-500/15 text-amber-600 dark:text-amber-400">onay bekliyor</span>}
                    {x.orders.map((o) => (
                      <span key={o} className="chip bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        {o}
                      </span>
                    ))}
                  </div>
                  <div className="text-xs text-muted truncate">
                    {x.customerName}
                    {x.title ? ` • ${x.title}` : ''} • {fmtDate(x.approvedAt || x.createdAt)}
                  </div>
                </div>
                <div className="text-sm font-extrabold tabular-nums shrink-0">{fmtTry(x.grandTry, true)}</div>
              </label>
            ))}
          </div>
        )}
        <div className="px-4 py-3 border-t border-line flex flex-wrap items-center gap-x-6 gap-y-3">
          <Toggle checked={includeCustom} onChange={setIncludeCustom} label="Serbest kalemleri ekle" />
          <Toggle checked={includeServices} onChange={setIncludeServices} label="Hizmet / işçilik kalemlerini ekle" />
          <button className="btn-primary sm:ml-auto w-full sm:w-auto" onClick={() => build()} disabled={busy === 'bom' || !sel.size}>
            {busy === 'bom' ? <Spinner className="w-4 h-4" /> : <ListChecks className="w-4 h-4" />} {sel.size ? `${sel.size} projenin listesini çıkar` : 'Liste çıkar'}
          </button>
        </div>
      </div>

      {bom && bom.items.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-extrabold">2. Tedarikçilere gönderin</div>
              <div className="text-xs text-muted">
                {bom.items.length} kalem • {groups.filter(([k]) => k).length} tedarikçi • {bom.quotes.map((x) => x.number).join(', ')}
              </div>
            </div>
            <Toggle checked={showPrices} onChange={setShowPrices} label="Alış fiyatlarını belgede göster" />
          </div>
          <div className="flex flex-wrap gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
            <button className="btn-primary" onClick={createAll} disabled={!!busy || groups.every(([k]) => !k || created[k])}>
              {busy === 'create' ? <Spinner className="w-4 h-4" /> : <PackageCheck className="w-4 h-4" />} Siparişleri oluştur
            </button>
            <button className="btn-secondary" onClick={excelAll} disabled={!!busy}>
              {busy === 'xlsx' ? <Spinner className="w-4 h-4" /> : <FileSpreadsheet className="w-4 h-4" />} Tümünü Excel'e aktar
            </button>
          </div>

          {groups.map(([key, items]) => {
            const s: Supplier | undefined = key ? supMap.get(key) : undefined;
            const po = created[key];
            const doc = docFor(key, items);
            const totals = poTotals(doc.items);
            return (
              <div key={key || 'none'} className={`card overflow-hidden ${!key ? 'border-amber-500/50' : ''}`}>
                <div className="px-4 py-3 border-b border-line flex flex-wrap items-center gap-3">
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${key ? 'bg-primary/12 text-primary' : 'bg-amber-500/15 text-amber-600'}`}>
                    <Truck className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold truncate">{s?.name || UNASSIGNED.name}</div>
                    <div className="text-xs text-muted truncate">
                      {key ? [s?.contact, s?.phone, s?.email].filter(Boolean).join(' • ') || 'İletişim bilgisi yok' : 'Aşağıdaki ürünlere tedarikçi seçin; seçim ürün kartına kaydedilir.'}
                    </div>
                  </div>
                  {po && (
                    <span className="chip bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {po.number}
                    </span>
                  )}
                </div>
                <div className="divide-y divide-line">
                  {items.map((i) => (
                    <div key={i.key} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold">
                          {i.brand && <span className="text-muted font-semibold">{i.brand} </span>}
                          {i.model}
                        </div>
                        <div className="text-xs text-muted flex flex-wrap gap-x-2">
                          {i.sku && <span className="font-mono">{i.sku}</span>}
                          {i.categoryLabel && <span>{i.categoryLabel}</span>}
                          <span>{i.sources.map((x) => `${x.number} (${fmtNum(x.qty, 3)})`).join(', ')}</span>
                          {showPrices && i.unitCost != null && i.costCurrency && <span>alış {fmtNum(i.unitCost)} {i.costCurrency}</span>}
                        </div>
                        {!key && i.productId && (
                          <select className="input-sm mt-2 max-w-xs" value="" onChange={(e) => e.target.value && assign(i, e.target.value)}>
                            <option value="">Tedarikçi seç…</option>
                            {suppliers.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                        )}
                        {!key && !i.productId && <div className="text-[11px] text-amber-600 mt-1">Serbest kalem – kataloğa bağlı olmadığı için tedarikçi atanamaz.</div>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {(qty[i.key] ?? i.qty) !== i.qty && <span className="text-[11px] text-muted line-through">{fmtNum(i.qty, 3)}</span>}
                        <NumberInput className="input-sm w-24 text-right font-bold" value={qty[i.key] ?? i.qty} onChange={(v) => setQty((x) => ({ ...x, [i.key]: v }))} min={0} />
                        <span className="text-xs text-muted w-12">{i.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-4 py-3 border-t border-line space-y-3 bg-surface-2/40">
                  <input className="input-sm" placeholder="Tedarikçiye not (teslim adresi, tarih...)" value={notes[key] || ''} onChange={(e) => setNotes((x) => ({ ...x, [key]: e.target.value }))} />
                  {showPrices && totals.length > 0 && (
                    <div className="text-sm font-bold text-right">
                      {totals.map(([c, v]) => (
                        <div key={c}>
                          Toplam: {fmtNum(v)} {c}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                    <button className="btn bg-[#25D366] text-white" onClick={() => sendWhatsApp(key, items)} disabled={!doc.items.length}>
                      <MessageCircle className="w-4 h-4" /> WhatsApp
                    </button>
                    <button className="btn-secondary" onClick={() => sendMail(key, items)} disabled={!doc.items.length}>
                      <Mail className="w-4 h-4" /> E-posta
                    </button>
                    <button className="btn-secondary" onClick={() => pdf(key, items)} disabled={busy === 'pdf:' + key || !doc.items.length}>
                      {busy === 'pdf:' + key ? <Spinner className="w-4 h-4" /> : <FileDown className="w-4 h-4" />} PDF
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(poText(doc, settings.company))
                          .then(() => toast('Sipariş metni kopyalandı.'))
                          .catch(() => toast('Kopyalanamadı', 'error'))
                      }
                    >
                      <Copy className="w-4 h-4" /> Metni kopyala
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// =============== SİPARİŞLER ===============

function OrdersTab({ version }: { version: number }) {
  const { settings } = useData();
  const { toast, confirm } = useUi();
  const [orders, setOrders] = useState<PurchaseOrder[] | null>(null);
  const [open, setOpen] = useState<PurchaseOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .get<{ orders: PurchaseOrder[] }>('/purchasing/orders')
      .then((r) => setOrders(r.orders))
      .catch((e) => toast(errMsg(e), 'error'));
  useEffect(() => {
    load();
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const setStatus = async (o: PurchaseOrder, status: PoStatus) => {
    try {
      const r = await api.put<{ order: PurchaseOrder }>(`/purchasing/orders/${o.id}`, { status });
      setOpen(r.order);
      setOrders((x) => x?.map((y) => (y.id === o.id ? r.order : y)) || null);
      toast(`${o.number}: ${PO_STATUS_LABEL[status]}`);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const del = async (o: PurchaseOrder) => {
    if (!(await confirm({ title: `${o.number} silinsin mi?`, message: 'Sipariş kaydı kalıcı olarak silinir; ilgili projeler yeniden "sipariş verilmemiş" görünür.', danger: true, confirmText: 'Sil' }))) return;
    try {
      await api.del(`/purchasing/orders/${o.id}`);
      setOpen(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  if (!orders) return <PageLoader />;
  if (!orders.length) return <Empty icon={ClipboardList} title="Henüz sipariş yok" text="İhtiyaç listesi sekmesinden onaylı projeleri seçip tedarikçilere sipariş oluşturun." />;

  return (
    <>
      <div className="card overflow-hidden divide-y divide-line">
        {orders.map((o) => (
          <button key={o.id} className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-surface-2" onClick={() => setOpen(o)}>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm">{o.number}</span>
                <span className={`chip ${PO_STYLE[o.status]}`}>{PO_STATUS_LABEL[o.status]}</span>
              </div>
              <div className="text-xs text-muted truncate">
                {o.supplier.name} • {o.items.length} kalem • {fmtDate(o.createdAt)}
                {o.quoteNumbers.length ? ` • ${o.quoteNumbers.join(', ')}` : ''}
              </div>
            </div>
          </button>
        ))}
      </div>
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? `${open.number} – ${open.supplier.name}` : ''}
        size="lg"
        footer={
          open && (
            <>
              <button className="btn-danger" onClick={() => del(open)}>
                <Trash2 className="w-4 h-4" />
              </button>
              <a className="btn bg-[#25D366] text-white" href={waLink(open.supplier.phone, poText(orderToDoc(open), settings.company))} target="_blank" rel="noreferrer">
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>
              <a className="btn-secondary" href={mailtoLink(orderToDoc(open), settings.company)}>
                <Mail className="w-4 h-4" /> E-posta
              </a>
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await downloadPdf(orderToDoc(open), settings.company, settings.quote.accentColor);
                  } catch (e) {
                    toast(errMsg(e), 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Spinner className="w-4 h-4" /> : <FileDown className="w-4 h-4" />} PDF
              </button>
              <button className="btn-secondary" onClick={() => exportPoExcel([orderToDoc(open)], settings.company, poFileName(orderToDoc(open), 'xlsx')).catch((e) => toast(errMsg(e), 'error'))}>
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
            </>
          )
        }
      >
        {open && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['sent', 'received', 'cancelled'] as PoStatus[]).map((s) => (
                <button key={s} className={open.status === s ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setStatus(open, s)} disabled={open.status === s}>
                  {s === 'sent' ? <Send className="w-4 h-4" /> : s === 'received' ? <PackageCheck className="w-4 h-4" /> : <Ban className="w-4 h-4" />} {PO_STATUS_LABEL[s]}
                </button>
              ))}
            </div>
            <div className="text-sm text-muted">
              {fmtDate(open.createdAt)} • {open.createdByName || ''}
              {open.sentAt ? ` • gönderildi ${fmtDate(open.sentAt)}` : ''}
              {open.receivedAt ? ` • teslim ${fmtDate(open.receivedAt)}` : ''}
            </div>
            {open.quoteNumbers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {open.quoteIds.map((id, i) => (
                  <Link key={id} to={`/teklifler/${id}`} className="chip bg-primary/10 text-primary">
                    {open.quoteNumbers[i] || id}
                  </Link>
                ))}
              </div>
            )}
            <div className="card divide-y divide-line">
              {open.items.map((i, n) => (
                <div key={n} className="px-4 py-2.5 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">
                      {i.brand} {i.model}
                    </div>
                    {i.sku && <div className="text-xs text-muted font-mono">{i.sku}</div>}
                  </div>
                  <div className="text-sm font-extrabold tabular-nums">
                    {fmtNum(i.qty, 3)} {i.unit}
                  </div>
                </div>
              ))}
            </div>
            {open.note && <div className="p-3 rounded-xl bg-surface-2 border border-line text-sm whitespace-pre-line">{open.note}</div>}
          </div>
        )}
      </Modal>
    </>
  );
}

// =============== TEDARİKÇİLER ===============

const emptySupplier = (): Supplier => ({ id: '', name: '', contact: '', phone: '', email: '', notes: '' });

function SuppliersTab() {
  const { toast, confirm } = useUi();
  const { suppliers, reload } = useSuppliers();
  const [form, setForm] = useState<Supplier | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      if (form.id) await api.put(`/purchasing/suppliers/${form.id}`, form);
      else await api.post('/purchasing/suppliers', form);
      await reload();
      setForm(null);
      toast('Tedarikçi kaydedildi.');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const del = async (s: Supplier) => {
    if (!(await confirm({ title: `${s.name} silinsin mi?`, message: `${s.productCount || 0} üründen tedarikçi bağlantısı kaldırılır. Geçmiş siparişler korunur.`, danger: true, confirmText: 'Sil' }))) return;
    try {
      await api.del(`/purchasing/suppliers/${s.id}`);
      await reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <>
      <div className="flex justify-end mb-3">
        <button className="btn-primary w-full sm:w-auto" onClick={() => setForm(emptySupplier())}>
          <Plus className="w-4 h-4" /> Tedarikçi ekle
        </button>
      </div>
      {!suppliers.length ? (
        <Empty icon={Truck} title="Tedarikçi yok" text="Tedarikçi ekleyin, ardından Ürünler sayfasında ürünleri seçip “Tedarikçi ata” ile bağlayın veya Excel'deki Tedarikçi sütununu doldurun." />
      ) : (
        <div className="card overflow-hidden divide-y divide-line">
          {suppliers.map((s) => (
            <div key={s.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm">{s.name}</div>
                <div className="text-xs text-muted truncate">{[s.contact, s.phone, s.email].filter(Boolean).join(' • ') || '—'}</div>
                <Link to="/urunler" className="text-[11px] text-primary font-bold">
                  {s.productCount || 0} ürün
                </Link>
              </div>
              {s.phone && (
                <a className="btn-icon" href={`tel:${s.phone}`} aria-label="Ara">
                  <Phone className="w-4 h-4" />
                </a>
              )}
              <button className="btn-icon" onClick={() => setForm(s)} aria-label="Düzenle">
                <PencilLine className="w-4 h-4" />
              </button>
              <button className="btn-icon text-rose-500" onClick={() => del(s)} aria-label="Sil">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? 'Tedarikçiyi Düzenle' : 'Yeni Tedarikçi'}
        size="sm"
        footer={
          <button className="btn-primary" onClick={save} disabled={busy || !form?.name.trim()}>
            {busy && <Spinner className="w-4 h-4" />} Kaydet
          </button>
        }
      >
        {form && (
          <div className="space-y-4">
            <Field label="Firma adı">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Örn: Solar Dağıtım A.Ş." autoFocus />
            </Field>
            <Field label="Yetkili">
              <input className="input" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Telefon (WhatsApp)">
                <input className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="05xx xxx xx xx" />
              </Field>
              <Field label="E-posta">
                <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Field>
            </div>
            <Field label="Notlar">
              <textarea className="input min-h-[70px]" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Ödeme vadesi, temsilci, bayi kodu..." />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}

// =============== SAYFA ===============

export default function Purchasing() {
  const [params, setParams] = useSearchParams();
  const preselect = useMemo(() => (params.get('teklif') || '').split(',').filter(Boolean), []); // eslint-disable-line react-hooks/exhaustive-deps
  const tab = (params.get('sekme') as Tab) || 'needs';
  const [ordersVersion, setOrdersVersion] = useState(0);
  const setTab = (t: Tab) => setParams(t === 'needs' ? {} : { sekme: t }, { replace: true });
  const tabs: { id: Tab; label: string; icon: typeof Truck }[] = [
    { id: 'needs', label: 'İhtiyaç Listesi', icon: ListChecks },
    { id: 'orders', label: 'Siparişler', icon: ClipboardList },
    { id: 'suppliers', label: 'Tedarikçiler', icon: Truck },
  ];
  return (
    <div>
      <PageHeader
        title="Satın Alma"
        subtitle="Onaylı projelerin malzeme listesini tedarikçilere sipariş olarak gönderin"
        actions={
          tab === 'orders' && (
            <button className="btn-secondary" onClick={() => setOrdersVersion((v) => v + 1)}>
              <RefreshCw className="w-4 h-4" /> Yenile
            </button>
          )
        }
      />
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 mb-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold border transition ${
              tab === t.id ? 'bg-primary/12 text-primary border-primary/30' : 'text-muted hover:text-fg bg-surface border-line'
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      {/* İhtiyaç listesi sekmesi değiştirildiğinde seçimler kaybolmasın diye gizlenerek tutulur */}
      <div className={tab === 'needs' ? '' : 'hidden'}>
        <NeedsTab preselect={preselect} onOrdersCreated={() => setOrdersVersion((v) => v + 1)} />
      </div>
      {tab === 'orders' && <OrdersTab version={ordersVersion} />}
      {tab === 'suppliers' && <SuppliersTab />}
    </div>
  );
}
