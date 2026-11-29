/* eslint-disable react-refresh/only-export-components */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2, ShieldCheck, ShieldOff, Wrench, ChevronDown } from 'lucide-react';
import type { AppSettings, CategoryGroup, Customer, Device, DeviceStatus, ServiceKind, ServicePart, ServiceRecord, ServiceResult } from '../../../shared/types';
import { DEVICE_STATUS_LABEL, GROUP_LABEL, MAIN_GROUPS, SERVICE_KIND_LABEL, SERVICE_RESULT_LABEL } from '../../../shared/types';
import { dueState, isUnderWarranty, nextMaintenance, serviceDefaults, warrantyUntil } from '../../../shared/service';
import { productTitle } from '../../../shared/catalog';
import { api, errMsg } from '../../lib/api';
import { useAuth, useData, useUi } from '../../lib/store';
import { fmtDate, todayIso } from '../../lib/format';
import { Modal, Field, NumberInput, Segmented, Spinner, Toggle } from '../../components/ui';
import SignaturePad from '../../components/SignaturePad';
import SerialScanButton from '../../components/SerialScanner';
import { deviceLabel } from './DueList';

// ---------------- ortak ----------------

export { deviceLabel };

export function WarrantyBadge({ d, today = todayIso(), windowDays = 30 }: { d: Device; today?: string; windowDays?: number }) {
  if (!d.warrantyUntil) return <span className="chip bg-zinc-500/15 text-zinc-500">Garanti yok</span>;
  const st = dueState(d.warrantyUntil, today, windowDays);
  if (st === 'overdue')
    return (
      <span className="chip bg-zinc-500/15 text-zinc-500">
        <ShieldOff className="w-3.5 h-3.5" /> Garanti bitti {fmtDate(d.warrantyUntil)}
      </span>
    );
  return (
    <span className={`chip ${st === 'soon' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'}`}>
      <ShieldCheck className="w-3.5 h-3.5" /> Garanti {fmtDate(d.warrantyUntil)}
    </span>
  );
}

export function MaintenanceBadge({ d, today = todayIso(), windowDays = 30 }: { d: Device; today?: string; windowDays?: number }) {
  if (!d.nextMaintenanceAt) return null;
  const st = dueState(d.nextMaintenanceAt, today, windowDays);
  const cls = st === 'overdue' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : st === 'soon' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-sky-500/15 text-sky-600 dark:text-sky-300';
  return (
    <span className={`chip ${cls}`}>
      <Wrench className="w-3.5 h-3.5" /> {st === 'overdue' ? 'Bakım gecikti' : 'Bakım'} {fmtDate(d.nextMaintenanceAt)}
    </span>
  );
}

let customerCache: Customer[] | null = null;
export function useCustomers(enabled = true) {
  const [list, setList] = useState<Customer[]>(customerCache || []);
  useEffect(() => {
    if (!enabled) return;
    api
      .get<{ customers: Customer[] }>('/customers')
      .then((r) => {
        customerCache = r.customers;
        setList(r.customers);
      })
      .catch(() => null);
  }, [enabled]);
  return list;
}

export function CustomerSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const customers = useCustomers();
  const [q, setQ] = useState('');
  const sorted = useMemo(
    () =>
      customers
        .filter((c) => !q || `${c.company} ${c.name} ${c.phone}`.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')))
        .sort((a, b) => (a.company || a.name).localeCompare(b.company || b.name, 'tr')),
    [customers, q]
  );
  return (
    <div className="space-y-2">
      <input className="input-sm" placeholder="Müşteri ara (ad, firma, telefon)" value={q} onChange={(e) => setQ(e.target.value)} />
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Müşteri seçin —</option>
        {sorted.map((c) => (
          <option key={c.id} value={c.id}>
            {c.company ? `${c.company} (${c.name})` : c.name}
            {c.phone ? ` – ${c.phone}` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Aynı seri numarası başka kayıtta varsa uyarı */
function SerialWarning({ serial, selfId }: { serial: string; selfId?: string }) {
  const [hits, setHits] = useState<Device[]>([]);
  useEffect(() => {
    if (serial.replace(/[\s\-_.]/g, '').length < 4) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .get<{ devices: Device[] }>(`/service/serial-check?s=${encodeURIComponent(serial)}`)
        .then((r) => setHits(r.devices.filter((d) => d.id !== selfId)))
        .catch(() => null);
    }, 450);
    return () => clearTimeout(t);
  }, [serial, selfId]);
  if (!hits.length) return null;
  return (
    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 flex gap-1.5">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> Bu seri no başka kayıtta da var: {hits.map((h) => `${h.customerName} (${deviceLabel(h)})`).join(', ')}
    </p>
  );
}

export function SerialInput({ value, onChange, selfId, autoFocus }: { value: string; onChange: (v: string) => void; selfId?: string; autoFocus?: boolean }) {
  return (
    <div>
      <div className="flex gap-2">
        <input
          className="input font-mono uppercase"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Seri numarası"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
        />
        <SerialScanButton onResult={onChange} />
      </div>
      <SerialWarning serial={value} selfId={selfId} />
    </div>
  );
}

// ---------------- CİHAZ FORMU ----------------

export function emptyDevice(settings: AppSettings, customerId = '', group: CategoryGroup = ''): Device {
  const d = serviceDefaults(settings.service, group);
  return {
    id: '',
    customerId,
    quoteId: null,
    productId: null,
    group,
    categoryLabel: '',
    brand: '',
    model: '',
    sku: '',
    serialNo: '',
    location: '',
    installedAt: todayIso(),
    warrantyMonths: d.warrantyMonths,
    warrantyUntil: null,
    maintenanceMonths: d.maintenanceMonths,
    lastMaintenanceAt: null,
    nextMaintenanceAt: null,
    status: 'active',
    notes: '',
  };
}

export function DeviceForm({
  open,
  onClose,
  initial,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  initial: Device | null;
  onSaved: (d: Device) => void;
  onDeleted?: (id: string) => void;
}) {
  const { settings, products, categoryMap } = useData();
  const { isAdmin } = useAuth();
  const { toast, confirm } = useUi();
  const [d, setD] = useState<Device>(initial || emptyDevice(settings));
  const [manualWarranty, setManualWarranty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const x = initial || emptyDevice(settings);
    setD(x);
    setManualWarranty(!!x.id && !!x.warrantyUntil && x.warrantyUntil !== warrantyUntil(x.installedAt, x.warrantyMonths));
  }, [open, initial, settings]);
  const set = <K extends keyof Device>(k: K, v: Device[K]) => setD((x) => ({ ...x, [k]: v }));
  const computedWarranty = warrantyUntil(d.installedAt, d.warrantyMonths);
  const computedNext = nextMaintenance(d.installedAt, d.lastMaintenanceAt, d.maintenanceMonths);
  const productOptions = useMemo(() => products.filter((p) => p.active).map((p) => ({ p, label: productTitle(p) })), [products]);

  const pickProduct = (label: string) => {
    const hit = productOptions.find((o) => o.label === label);
    if (!hit) {
      set('model', label);
      return;
    }
    const cat = categoryMap.get(hit.p.categoryId);
    const group = (cat?.group || '') as CategoryGroup;
    const def = serviceDefaults(settings.service, group);
    setD((x) => ({
      ...x,
      productId: hit.p.id,
      brand: hit.p.brand,
      model: hit.p.name,
      sku: hit.p.sku,
      categoryLabel: cat?.label || x.categoryLabel,
      group,
      ...(x.id ? {} : def),
    }));
  };

  const save = async () => {
    if (!d.customerId) return toast('Müşteri seçin.', 'error');
    setBusy(true);
    try {
      const body = { ...d, warrantyUntil: manualWarranty ? d.warrantyUntil : null, nextMaintenanceAt: null };
      const r = d.id ? await api.put<{ device: Device }>(`/service/devices/${d.id}`, body) : await api.post<{ device: Device }>('/service/devices', body);
      onSaved(r.device);
      toast('Cihaz kaydedildi.');
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!(await confirm({ title: 'Cihaz kaydı silinsin mi?', message: 'Servis geçmişindeki kayıtlar korunur. Cihaz söküldüyse silmek yerine durumunu "Söküldü" yapabilirsiniz.', danger: true, confirmText: 'Sil' }))) return;
    try {
      await api.del(`/service/devices/${d.id}`);
      onDeleted?.(d.id);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={d.id ? 'Cihazı Düzenle' : 'Yeni Cihaz'}
      size="lg"
      footer={
        <>
          {d.id && isAdmin && (
            <button className="btn-danger sm:mr-auto" onClick={del}>
              <Trash2 className="w-4 h-4" /> Sil
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" onClick={save} disabled={busy || (!d.model.trim() && !d.brand.trim())}>
            {busy && <Spinner className="w-4 h-4" />} Kaydet
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {!d.id && !initial?.customerId && (
          <Field label="Müşteri">
            <CustomerSelect value={d.customerId} onChange={(v) => set('customerId', v)} />
          </Field>
        )}
        <Field label="Katalogdan ürün (isteğe bağlı)" hint="Seçince marka, model ve varsayılan garanti/bakım süreleri dolar">
          <input className="input" list="dev-products" placeholder="Ürün ara…" onChange={(e) => pickProduct(e.target.value)} defaultValue="" />
          <datalist id="dev-products">
            {productOptions.map((o) => (
              <option key={o.p.id} value={o.label} />
            ))}
          </datalist>
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Marka">
            <input className="input" value={d.brand} onChange={(e) => set('brand', e.target.value)} />
          </Field>
          <Field label="Model">
            <input className="input" value={d.model} onChange={(e) => set('model', e.target.value)} />
          </Field>
          <Field label="Seri numarası">
            <SerialInput value={d.serialNo} onChange={(v) => set('serialNo', v)} selfId={d.id} />
          </Field>
          <Field label="Cihaz türü">
            <input className="input" value={d.categoryLabel} onChange={(e) => set('categoryLabel', e.target.value)} placeholder="İnverter, NVR, Batarya…" />
          </Field>
          <Field label="Konum" hint="Ör: Çatı – kuzey dizi, Elektrik odası, Giriş kapısı">
            <input className="input" value={d.location} onChange={(e) => set('location', e.target.value)} />
          </Field>
          <Field label="Ana kategori">
            <select
              className="input"
              value={d.group}
              onChange={(e) => {
                const g = e.target.value as CategoryGroup;
                setD((x) => ({ ...x, group: g, ...(x.id ? {} : serviceDefaults(settings.service, g)) }));
              }}
            >
              {(['', ...MAIN_GROUPS] as CategoryGroup[]).map((g) => (
                <option key={g || 'genel'} value={g}>
                  {GROUP_LABEL[g]}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="card p-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Kurulum tarihi">
              <input type="date" className="input" value={d.installedAt} onChange={(e) => set('installedAt', e.target.value)} />
            </Field>
            <Field label="Garanti süresi" hint={!manualWarranty && computedWarranty ? `Bitiş: ${fmtDate(computedWarranty)}` : undefined}>
              <NumberInput value={d.warrantyMonths} onChange={(v) => set('warrantyMonths', v)} suffix="ay" />
            </Field>
          </div>
          <Toggle checked={manualWarranty} onChange={(v) => {
            setManualWarranty(v);
            if (v && !d.warrantyUntil) set('warrantyUntil', computedWarranty);
          }} label="Garanti bitişini elle gir" hint="Üretici garantisi kurulum tarihinden farklı başlıyorsa" />
          {manualWarranty && (
            <Field label="Garanti bitiş tarihi">
              <input type="date" className="input" value={d.warrantyUntil || ''} onChange={(e) => set('warrantyUntil', e.target.value || null)} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Periyodik bakım" hint={d.maintenanceMonths > 0 ? (computedNext ? `Sonraki: ${fmtDate(computedNext)}` : '') : 'Bakım hatırlatması yok'}>
              <NumberInput value={d.maintenanceMonths} onChange={(v) => set('maintenanceMonths', v)} suffix="ayda bir" />
            </Field>
            <Field label="Son bakım">
              <input type="date" className="input" value={d.lastMaintenanceAt || ''} onChange={(e) => set('lastMaintenanceAt', e.target.value || null)} />
            </Field>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Durum">
            <Segmented
              size="sm"
              value={d.status}
              onChange={(v) => set('status', v as DeviceStatus)}
              options={(Object.keys(DEVICE_STATUS_LABEL) as DeviceStatus[]).map((s) => ({ value: s, label: DEVICE_STATUS_LABEL[s] }))}
            />
          </Field>
        </div>
        <Field label="Notlar">
          <textarea className="input min-h-[64px]" value={d.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Firmware sürümü, IP adresi, kurulum notu…" />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------- SERVİS FORMU ----------------

const QUICK_WORK: Record<string, string[]> = {
  solar: [
    'Panel yüzeyleri temizlendi',
    'DC/AC bağlantılar ve klemensler kontrol edildi',
    'İnverter hata kayıtları incelendi',
    'Topraklama ve parafudr kontrol edildi',
    'Üretim değerleri izleme uygulamasından kontrol edildi',
    'Konstrüksiyon ve vida torkları kontrol edildi',
  ],
  zayif: [
    'Kamera lensleri ve muhafazaları temizlendi',
    'Kayıt cihazı ve HDD sağlığı kontrol edildi',
    'Kayıt süresi ve gece görüşü kontrol edildi',
    'Uzaktan izleme (mobil uygulama) bağlantısı test edildi',
    'Adaptör, PoE switch ve bağlantılar kontrol edildi',
    'Firmware güncellemesi yapıldı',
  ],
  elektronik: ['Cihaz çalışma testi yapıldı', 'Bağlantılar kontrol edildi', 'Kullanıcıya kullanım bilgisi verildi'],
};

export function ServiceRecordForm({
  open,
  onClose,
  customerId: fixedCustomer,
  initialDeviceIds = [],
  initialKind = 'fault',
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  customerId?: string;
  initialDeviceIds?: string[];
  initialKind?: ServiceKind;
  onSaved: (r: { id: string; number: string }, pdf: boolean) => void;
}) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [customerId, setCustomerId] = useState(fixedCustomer || '');
  const [devices, setDevices] = useState<Device[]>([]);
  const [r, setR] = useState<ServiceRecord>(() => blankRecord(user?.name || '', initialKind, initialDeviceIds));
  const [warrantyTouched, setWarrantyTouched] = useState(false);
  const [techSig, setTechSig] = useState(false);
  const [updateMaint, setUpdateMaint] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCustomerId(fixedCustomer || '');
    setR(blankRecord(user?.name || '', initialKind, initialDeviceIds));
    setWarrantyTouched(false);
    setTechSig(false);
    setUpdateMaint(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !customerId) {
      setDevices([]);
      return;
    }
    api
      .get<{ devices: Device[] }>(`/service/devices?customerId=${customerId}`)
      .then((x) => setDevices(x.devices))
      .catch(() => setDevices([]));
  }, [open, customerId]);

  const selected = devices.filter((d) => r.deviceIds.includes(d.id));
  const autoWarranty = selected.length > 0 && selected.every((d) => isUnderWarranty(d, r.date));
  const underWarranty = warrantyTouched ? r.underWarranty : autoWarranty;
  const group = selected[0]?.group || devices[0]?.group || '';
  const quick = QUICK_WORK[group] || QUICK_WORK.solar.concat(QUICK_WORK.zayif).slice(0, 6);

  const set = <K extends keyof ServiceRecord>(k: K, v: ServiceRecord[K]) => setR((x) => ({ ...x, [k]: v }));
  const toggleDev = (id: string) => set('deviceIds', r.deviceIds.includes(id) ? r.deviceIds.filter((x) => x !== id) : [...r.deviceIds, id]);
  const addWork = (t: string) => set('workDone', r.workDone ? (r.workDone.includes(t) ? r.workDone : `${r.workDone.replace(/\s+$/, '')}\n• ${t}`) : `• ${t}`);
  const setPart = (i: number, p: Partial<ServicePart>) => set('parts', r.parts.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const save = async (pdf: boolean) => {
    if (!customerId) return toast('Müşteri seçin.', 'error');
    if (!r.workDone.trim() && !r.complaint.trim()) return toast('Yapılan işlemi veya arızayı yazın.', 'error');
    setBusy(true);
    try {
      const res = await api.post<{ id: string; number: string }>('/service/records', { ...r, customerId, underWarranty, updateMaintenance: updateMaint });
      toast(`${res.number} kaydedildi.`);
      onSaved(res, pdf);
      onClose();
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
      title="Servis Formu"
      size="lg"
      footer={
        <>
          <button className="btn-secondary" onClick={() => save(false)} disabled={busy}>
            Kaydet
          </button>
          <button className="btn-primary" onClick={() => save(true)} disabled={busy}>
            {busy && <Spinner className="w-4 h-4" />} Kaydet + PDF
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {!fixedCustomer && (
          <Field label="Müşteri">
            <CustomerSelect value={customerId} onChange={setCustomerId} />
          </Field>
        )}
        <Field label="İşlem türü">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(Object.keys(SERVICE_KIND_LABEL) as ServiceKind[]).map((k) => (
              <button key={k} type="button" onClick={() => set('kind', k)} className={`rounded-xl border px-2 py-2.5 text-sm font-bold ${r.kind === k ? 'bg-primary/12 border-primary/40 text-primary' : 'bg-surface-2 border-line'}`}>
                {SERVICE_KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Tarih">
            <input type="date" className="input" value={r.date} onChange={(e) => set('date', e.target.value)} />
          </Field>
          <Field label="Teknisyen">
            <input className="input" value={r.technician} onChange={(e) => set('technician', e.target.value)} />
          </Field>
        </div>

        {customerId && (
          <Field label="İlgili cihazlar" hint={devices.length ? undefined : 'Bu müşteriye kayıtlı cihaz yok. Önce müşteri kartından cihaz ekleyebilir veya formu cihazsız kaydedebilirsiniz.'}>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {devices
                .filter((d) => d.status === 'active' || r.deviceIds.includes(d.id))
                .map((d) => (
                  <label key={d.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 cursor-pointer ${r.deviceIds.includes(d.id) ? 'border-primary/40 bg-primary/5' : 'border-line'}`}>
                    <input type="checkbox" className="w-5 h-5 md:w-4 md:h-4" checked={r.deviceIds.includes(d.id)} onChange={() => toggleDev(d.id)} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold truncate">{deviceLabel(d)}</div>
                      <div className="text-xs text-muted font-mono truncate">
                        {d.serialNo || 'seri no yok'}
                        {d.location ? ` • ${d.location}` : ''}
                      </div>
                    </div>
                    <WarrantyBadge d={d} today={r.date} />
                  </label>
                ))}
            </div>
          </Field>
        )}

        <Toggle
          checked={underWarranty}
          onChange={(v) => {
            setWarrantyTouched(true);
            set('underWarranty', v);
          }}
          label="Garanti kapsamında"
          hint={warrantyTouched ? 'Elle belirlendi' : selected.length ? (autoWarranty ? 'Seçili cihazların garantisi devam ediyor' : 'Seçili cihazlardan en az birinin garantisi bitmiş') : 'Cihaz seçince otomatik belirlenir'}
        />

        {r.kind !== 'maintenance' && r.kind !== 'install' && (
          <Field label={r.kind === 'fault' ? 'Arıza / müşteri şikâyeti' : 'Talep'}>
            <textarea className="input min-h-[70px]" value={r.complaint} onChange={(e) => set('complaint', e.target.value)} placeholder="Ör: Inverter ekranında Grid Lost hatası, sabah üretim yok" />
          </Field>
        )}
        <Field label="Yapılan işlemler">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {quick.map((t) => (
              <button key={t} type="button" className="chip bg-surface-2 border border-line hover:border-primary/40" onClick={() => addWork(t)}>
                <Plus className="w-3 h-3" /> {t}
              </button>
            ))}
          </div>
          <textarea className="input min-h-[110px]" value={r.workDone} onChange={(e) => set('workDone', e.target.value)} />
        </Field>
        {r.kind === 'maintenance' && r.deviceIds.length > 0 && (
          <Toggle checked={updateMaint} onChange={setUpdateMaint} label="Seçili cihazların bakım takvimini güncelle" hint="Son bakım bu tarih olur, sonraki bakım aralığa göre yeniden hesaplanır" />
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="label mb-0">Kullanılan / değiştirilen parçalar</span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => set('parts', [...r.parts, { name: '', qty: 1, serialNo: '' }])}>
              <Plus className="w-4 h-4" /> Parça
            </button>
          </div>
          {r.parts.map((p, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_70px_40px] sm:grid-cols-[minmax(0,1fr)_80px_minmax(0,160px)_40px] gap-2 mb-2">
              <input className="input-sm" placeholder="Parça adı" value={p.name} onChange={(e) => setPart(i, { name: e.target.value })} />
              <NumberInput className="input-sm" value={p.qty} onChange={(v) => setPart(i, { qty: v })} />
              <input className="input-sm font-mono hidden sm:block" placeholder="Seri no" value={p.serialNo || ''} onChange={(e) => setPart(i, { serialNo: e.target.value })} />
              <button type="button" className="btn-icon text-rose-500" onClick={() => set('parts', r.parts.filter((_, j) => j !== i))} aria-label="Sil">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <Field label="Sonuç">
          <Segmented size="sm" value={r.result} onChange={(v) => set('result', v as ServiceResult)} options={(Object.keys(SERVICE_RESULT_LABEL) as ServiceResult[]).map((k) => ({ value: k, label: SERVICE_RESULT_LABEL[k] }))} />
        </Field>

        <div className="card p-4 space-y-4">
          <Field label="Müşteri adı soyadı (imzalayan)">
            <input className="input" value={r.signedName} onChange={(e) => set('signedName', e.target.value)} />
          </Field>
          <SignaturePad label="Müşteri imzası" value={r.signature || ''} onChange={(v) => set('signature', v)} />
          <button type="button" className="btn-ghost btn-sm" onClick={() => setTechSig((x) => !x)}>
            <ChevronDown className={`w-4 h-4 transition ${techSig ? 'rotate-180' : ''}`} /> Teknisyen imzası {techSig ? '' : '(isteğe bağlı)'}
          </button>
          {techSig && <SignaturePad label="Teknisyen imzası" height={130} value={r.technicianSignature || ''} onChange={(v) => set('technicianSignature', v)} />}
        </div>
      </div>
    </Modal>
  );
}

function blankRecord(technician: string, kind: ServiceKind, deviceIds: string[]): ServiceRecord {
  return {
    id: '',
    number: '',
    customerId: '',
    deviceIds: [...deviceIds],
    kind,
    date: todayIso(),
    technician,
    complaint: '',
    workDone: '',
    parts: [],
    result: 'resolved',
    underWarranty: false,
    signedName: '',
    signature: '',
    technicianSignature: '',
  };
}

/** Kayıtlı servis formunu PDF olarak indirir / paylaşır */
export async function downloadServicePdf(id: string, settings: AppSettings) {
  const [{ record, devices }, { buildServicePdf, servicePdfName }, { savePdf }] = await Promise.all([
    api.get<{ record: ServiceRecord; devices: Device[] }>(`/service/records/${id}`),
    import('../../pdf/servicePdf'),
    import('../../pdf/quotePdf'),
  ]);
  const customer = await api
    .get<{ customer: Customer }>(`/customers/${record.customerId}`)
    .then((x) => x.customer)
    .catch(() => null);
  const blob = await buildServicePdf({ record, devices, customer, settings });
  await savePdf(blob, servicePdfName(record), 'download');
}
