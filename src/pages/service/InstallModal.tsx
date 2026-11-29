import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { CategoryGroup, Device, Quote } from '../../../shared/types';
import { GROUP_LABEL } from '../../../shared/types';
import { SERIAL_ROLES, serviceDefaults, warrantyUntil } from '../../../shared/service';
import { api, errMsg } from '../../lib/api';
import { useAuth, useData, useUi } from '../../lib/store';
import { fmtDate, todayIso } from '../../lib/format';
import { Modal, Field, NumberInput, Spinner, Toggle } from '../../components/ui';
import { SerialInput } from './serviceUi';

interface Row {
  lineId: string;
  productId: string | null;
  title: string;
  brand: string;
  model: string;
  sku: string;
  categoryLabel: string;
  group: CategoryGroup;
  qty: number;
  include: boolean;
  warrantyMonths: number;
  maintenanceMonths: number;
  location: string;
  serials: string[];
}

const MAX_UNITS = 60;

/** Onaylı teklif → kurulumu tamamla: cihazları seri numaralarıyla müşteri kartına bağlar */
export default function InstallModal({ open, onClose, quote, onDone }: { open: boolean; onClose: () => void; quote: Quote; onDone: (count: number) => void }) {
  const { settings, productMap, categoryMap } = useData();
  const { user } = useAuth();
  const { toast } = useUi();
  const [rows, setRows] = useState<Row[]>([]);
  const [installedAt, setInstalledAt] = useState(todayIso());
  const [technician, setTechnician] = useState(user?.name || '');
  const [createRecord, setCreateRecord] = useState(true);
  const [existing, setExisting] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInstalledAt(todayIso());
    const out: Row[] = [];
    for (const l of quote.lines) {
      if (l.type !== 'product' || !l.productId || !(l.qty > 0)) continue;
      const p = productMap.get(l.productId);
      const cat = p ? categoryMap.get(p.categoryId) : undefined;
      const group = (cat?.group || '') as CategoryGroup;
      const role = cat?.role || '';
      if (['service', 'ws-service', 'el-service', 'infra', 'ws-accessory', 'el-accessory'].includes(role)) continue;
      const def = serviceDefaults(settings.service, group);
      const units = Number.isInteger(l.qty) && l.qty <= MAX_UNITS ? l.qty : 1;
      out.push({
        lineId: l.id,
        productId: l.productId,
        title: l.title,
        brand: p?.brand || '',
        model: p?.name || l.title,
        sku: p?.sku || l.sku || '',
        categoryLabel: cat?.label || l.category || '',
        group,
        qty: l.qty,
        include: SERIAL_ROLES.has(role),
        ...def,
        location: '',
        serials: Array(units).fill(''),
      });
    }
    setRows(out);
    if (quote.customerId) {
      api
        .get<{ devices: Device[] }>(`/service/devices?customerId=${quote.customerId}`)
        .then((r) => setExisting(r.devices.filter((d) => d.quoteId === quote.id)))
        .catch(() => setExisting([]));
    }
  }, [open, quote, productMap, categoryMap, settings]);

  const up = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setSerial = (i: number, k: number, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, serials: r.serials.map((s, n) => (n === k ? v : s)) } : r)));
  const included = rows.filter((r) => r.include);
  const deviceCount = included.reduce((s, r) => s + r.serials.length, 0);
  const missing = included.reduce((s, r) => s + r.serials.filter((x) => !x.trim()).length, 0);
  const dupes = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of included) for (const s of r.serials) if (s.trim()) seen.set(s.trim().toUpperCase(), (seen.get(s.trim().toUpperCase()) || 0) + 1);
    return [...seen.entries()].filter(([, n]) => n > 1).map(([s]) => s);
  }, [included]);

  const save = async () => {
    if (!quote.customerId) return toast('Teklif bir müşteri kartına bağlı değil. Önce teklifi kaydedip müşteri kartı oluşturun.', 'error');
    if (dupes.length) return toast(`Aynı seri no birden fazla girilmiş: ${dupes.join(', ')}`, 'error');
    setBusy(true);
    try {
      const devices: Partial<Device>[] = included.flatMap((r) =>
        r.serials.map((serialNo) => ({
          productId: r.productId,
          brand: r.brand,
          model: r.model,
          sku: r.sku,
          categoryLabel: r.categoryLabel,
          group: r.group,
          serialNo: serialNo.trim(),
          location: r.location,
          installedAt,
          warrantyMonths: r.warrantyMonths,
          maintenanceMonths: r.maintenanceMonths,
          notes: r.serials.length === 1 && r.qty !== 1 ? `${r.qty} ${productMap.get(r.productId || '')?.unit || 'adet'}` : '',
        }))
      );
      const res = await api.post<{ count: number }>('/service/install', { customerId: quote.customerId, quoteId: quote.id, devices, createRecord, technician });
      toast(`${res.count} cihaz müşteri kartına kaydedildi.`);
      onDone(res.count);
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
      title="Kurulumu Tamamla"
      size="lg"
      footer={
        <button className="btn-primary" onClick={save} disabled={busy || !deviceCount}>
          {busy ? <Spinner className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />} {deviceCount} cihazı kaydet
        </button>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-muted">
          Teklifteki cihazların seri numaralarını girin. Garanti bitişi ve periyodik bakım tarihleri otomatik hesaplanır; cihazlar <b>{quote.customer.company || quote.customer.name}</b> müşteri kartında görünür.
        </p>
        {existing.length > 0 && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm flex gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" /> Bu teklif için zaten {existing.length} cihaz kayıtlı. Tekrar kaydederseniz cihazlar çift görünür.
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Kurulum tarihi">
            <input type="date" className="input" value={installedAt} onChange={(e) => setInstalledAt(e.target.value)} />
          </Field>
          <Field label="Teknisyen">
            <input className="input" value={technician} onChange={(e) => setTechnician(e.target.value)} />
          </Field>
        </div>
        {rows.length === 0 && <p className="text-sm text-muted">Teklifte servis takibine uygun katalog ürünü yok.</p>}
        {rows.map((r, i) => (
          <div key={r.lineId} className={`card overflow-hidden ${r.include ? '' : 'opacity-60'}`}>
            <label className="flex items-center gap-3 px-4 py-3 border-b border-line cursor-pointer">
              <input type="checkbox" className="w-5 h-5 md:w-4 md:h-4" checked={r.include} onChange={(e) => up(i, { include: e.target.checked })} />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm truncate">{r.title}</div>
                <div className="text-xs text-muted">
                  {r.categoryLabel} • {GROUP_LABEL[r.group]} • {r.qty} adet
                </div>
              </div>
            </label>
            {r.include && (
              <div className="p-4 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <Field label="Garanti" hint={warrantyUntil(installedAt, r.warrantyMonths) ? `→ ${fmtDate(warrantyUntil(installedAt, r.warrantyMonths))}` : 'Garanti yok'}>
                    <NumberInput className="input-sm" value={r.warrantyMonths} onChange={(v) => up(i, { warrantyMonths: v })} suffix="ay" />
                  </Field>
                  <Field label="Bakım aralığı">
                    <NumberInput className="input-sm" value={r.maintenanceMonths} onChange={(v) => up(i, { maintenanceMonths: v })} suffix="ay" />
                  </Field>
                  <Field label="Konum" className="col-span-2 sm:col-span-1">
                    <input className="input-sm" value={r.location} onChange={(e) => up(i, { location: e.target.value })} placeholder="Çatı, elektrik odası…" />
                  </Field>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {r.serials.map((s, k) => (
                    <div key={k} className="flex items-start gap-2">
                      <span className="w-7 pt-3 text-xs font-bold text-muted text-right shrink-0">{k + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <SerialInput value={s} onChange={(v) => setSerial(i, k, v)} />
                      </div>
                    </div>
                  ))}
                </div>
                {r.serials.length === 1 && r.qty !== 1 && <p className="text-xs text-muted">Miktar ({r.qty}) tek kayıt olarak tutulur.</p>}
              </div>
            )}
          </div>
        ))}
        {deviceCount > 0 && (
          <div className="space-y-2">
            <Toggle checked={createRecord} onChange={setCreateRecord} label="Kurulum servis kaydı oluştur" hint="Müşteri kartındaki servis geçmişine “Kurulum / Devreye Alma” kaydı düşer" />
            {missing > 0 && <p className="text-xs text-amber-600 dark:text-amber-400">{missing} cihazın seri numarası boş; sonradan müşteri kartından girebilirsiniz.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
