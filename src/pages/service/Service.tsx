/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { BellRing, Cpu, ClipboardCheck, Plus, Search, FileDown } from 'lucide-react';
import type { Device, DueItem, ServiceRecord } from '../../../shared/types';
import { SERVICE_KIND_LABEL, SERVICE_RESULT_LABEL } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useData, useUi } from '../../lib/store';
import { fmtDate } from '../../lib/format';
import { PageHeader, PageLoader, Empty, Spinner } from '../../components/ui';
import { DeviceForm, MaintenanceBadge, ServiceRecordForm, WarrantyBadge, deviceLabel, downloadServicePdf } from './serviceUi';
import { DueList } from './DueList';

type Tab = 'due' | 'devices' | 'records';

export function RecordList({ records }: { records: ServiceRecord[] }) {
  const { settings } = useData();
  const { toast } = useUi();
  const [busy, setBusy] = useState('');
  const pdf = async (id: string) => {
    setBusy(id);
    try {
      await downloadServicePdf(id, settings);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="divide-y divide-line">
      {records.map((r) => (
        <div key={r.id} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-sm">{r.number}</span>
              <span className="chip bg-primary/10 text-primary">{SERVICE_KIND_LABEL[r.kind]}</span>
              {r.result !== 'resolved' && <span className="chip bg-amber-500/15 text-amber-600 dark:text-amber-400">{SERVICE_RESULT_LABEL[r.result]}</span>}
              {r.underWarranty && <span className="chip bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">garanti</span>}
              {r.hasSignature && <span className="chip bg-sky-500/15 text-sky-600 dark:text-sky-300">imzalı</span>}
            </div>
            <div className="text-xs text-muted truncate">
              {fmtDate(r.date)} • {r.technician}
              {r.customerName ? ` • ${r.customerName}` : ''}
              {r.workDone ? ` • ${r.workDone.replace(/\s+/g, ' ').slice(0, 80)}` : ''}
            </div>
          </div>
          <button className="btn-icon" onClick={() => pdf(r.id)} disabled={busy === r.id} aria-label="PDF" title="Servis formu PDF">
            {busy === r.id ? <Spinner className="w-4 h-4" /> : <FileDown className="w-5 h-5" />}
          </button>
        </div>
      ))}
    </div>
  );
}

export function DeviceRow({ d, onClick, showCustomer }: { d: Device; onClick: () => void; showCustomer?: boolean }) {
  const { settings } = useData();
  return (
    <button onClick={onClick} className={`w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-surface-2 ${d.status !== 'active' ? 'opacity-55' : ''}`}>
      <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <Cpu className="w-[18px] h-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold truncate">
          {deviceLabel(d)} {d.categoryLabel && <span className="text-muted font-semibold">• {d.categoryLabel}</span>}
        </div>
        <div className="text-xs text-muted truncate font-mono">
          {d.serialNo ? `SN ${d.serialNo}` : 'seri no girilmemiş'}
          {d.location ? ` • ${d.location}` : ''}
          {showCustomer && d.customerName ? ` • ${d.customerName}` : ''}
        </div>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          <WarrantyBadge d={d} windowDays={settings.service.reminderDays} />
          <MaintenanceBadge d={d} windowDays={settings.service.reminderDays} />
          {d.quoteNumber && <span className="chip bg-surface-2 text-muted">{d.quoteNumber}</span>}
        </div>
      </div>
    </button>
  );
}

export default function ServicePage() {
  const { settings } = useData();
  const { toast } = useUi();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('sekme') as Tab) || 'due';
  const setTab = (t: Tab) => setParams(t === 'due' ? {} : { sekme: t }, { replace: true });
  const [due, setDue] = useState<DueItem[] | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [records, setRecords] = useState<ServiceRecord[] | null>(null);
  const [q, setQ] = useState('');
  const [devForm, setDevForm] = useState<{ open: boolean; d: Device | null }>({ open: false, d: null });
  const [recForm, setRecForm] = useState<{ open: boolean; customerId?: string; deviceIds?: string[]; kind?: 'maintenance' | 'fault' }>({ open: false });

  const loadDue = () =>
    api
      .get<{ items: DueItem[] }>('/service/due')
      .then((r) => setDue(r.items))
      .catch((e) => toast(errMsg(e), 'error'));
  const loadRecords = () =>
    api
      .get<{ records: ServiceRecord[] }>('/service/records')
      .then((r) => setRecords(r.records))
      .catch((e) => toast(errMsg(e), 'error'));
  useEffect(() => {
    if (tab === 'due') loadDue();
    if (tab === 'records') loadRecords();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab !== 'devices') return;
    const t = setTimeout(
      () =>
        api
          .get<{ devices: Device[] }>(`/service/devices${q ? `?q=${encodeURIComponent(q)}` : ''}`)
          .then((r) => setDevices(r.devices))
          .catch((e) => toast(errMsg(e), 'error')),
      q ? 300 : 0
    );
    return () => clearTimeout(t);
  }, [tab, q, toast]);

  const tabs: { id: Tab; label: string; icon: typeof Cpu; n?: number }[] = [
    { id: 'due', label: 'Hatırlatmalar', icon: BellRing, n: due?.length },
    { id: 'devices', label: 'Cihazlar', icon: Cpu },
    { id: 'records', label: 'Servis Kayıtları', icon: ClipboardCheck },
  ];

  return (
    <div>
      <PageHeader
        title="Servis & Bakım"
        subtitle="Seri numaraları, garanti bitişleri, periyodik bakımlar ve imzalı servis formları"
        actions={
          <>
            <button className="btn-secondary" onClick={() => setDevForm({ open: true, d: null })}>
              <Plus className="w-4 h-4" /> Cihaz
            </button>
            <button className="btn-primary" onClick={() => setRecForm({ open: true })}>
              <ClipboardCheck className="w-4 h-4" /> Servis formu
            </button>
          </>
        }
      />
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 mb-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold border transition ${tab === t.id ? 'bg-primary/12 text-primary border-primary/30' : 'text-muted hover:text-fg bg-surface border-line'}`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
            {!!t.n && <span className="chip bg-rose-500 text-white">{t.n}</span>}
          </button>
        ))}
      </div>

      {tab === 'due' &&
        (!due ? (
          <PageLoader />
        ) : due.length === 0 ? (
          <Empty icon={BellRing} title="Yaklaşan bakım veya garanti bitişi yok" text={`Önümüzdeki ${settings.service.reminderDays} gün içinde bakımı gelen ya da garantisi biten cihaz bulunmuyor.`} />
        ) : (
          <div className="card overflow-hidden">
            <DueList items={due} onMaintenance={(d) => setRecForm({ open: true, customerId: d.customerId, deviceIds: [d.id], kind: 'maintenance' })} />
          </div>
        ))}

      {tab === 'devices' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="input pl-9" placeholder="Seri no, model, marka veya müşteri ara…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!devices ? (
            <PageLoader />
          ) : devices.length === 0 ? (
            <Empty icon={Cpu} title={q ? 'Eşleşen cihaz yok' : 'Henüz cihaz kaydı yok'} text="Onaylı bir teklifte “Kurulumu tamamla” ile cihazları seri numaralarıyla toplu kaydedebilirsiniz." />
          ) : (
            <div className="card overflow-hidden divide-y divide-line">
              {devices.map((d) => (
                <DeviceRow key={d.id} d={d} showCustomer onClick={() => setDevForm({ open: true, d })} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'records' &&
        (!records ? (
          <PageLoader />
        ) : records.length === 0 ? (
          <Empty icon={ClipboardCheck} title="Henüz servis kaydı yok" />
        ) : (
          <div className="card overflow-hidden">
            <RecordList records={records} />
          </div>
        ))}

      <DeviceForm
        open={devForm.open}
        initial={devForm.d}
        onClose={() => setDevForm({ open: false, d: null })}
        onSaved={(d) => setDevices((x) => (x ? (x.some((y) => y.id === d.id) ? x.map((y) => (y.id === d.id ? d : y)) : [d, ...x]) : x))}
        onDeleted={(id) => setDevices((x) => x?.filter((y) => y.id !== id) || x)}
      />
      <ServiceRecordForm
        open={recForm.open}
        onClose={() => setRecForm({ open: false })}
        customerId={recForm.customerId}
        initialDeviceIds={recForm.deviceIds}
        initialKind={recForm.kind}
        onSaved={(r, pdf) => {
          loadDue();
          if (tab === 'records') loadRecords();
          if (pdf) downloadServicePdf(r.id, settings).catch((e) => toast(errMsg(e), 'error'));
        }}
      />
    </div>
  );
}
