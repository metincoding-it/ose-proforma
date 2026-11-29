import { useEffect, useState } from 'react';
import { Plus, ClipboardCheck, Cpu, KeyRound } from 'lucide-react';
import type { Customer, Device, ServiceRecord, VaultItem } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useAuth, useData, useUi } from '../../lib/store';
import { Spinner } from '../../components/ui';
import { DeviceForm, ServiceRecordForm, downloadServicePdf, emptyDevice } from '../service/serviceUi';
import { DeviceRow, RecordList } from '../service/Service';
import { LockBar, VaultItemForm, VaultList, VaultSetup, useVault } from '../vault/vaultUi';

export function CustomerDevices({ customer, onCount }: { customer: Customer; onCount?: (n: number) => void }) {
  const { settings } = useData();
  const { toast } = useUi();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [records, setRecords] = useState<ServiceRecord[] | null>(null);
  const [devForm, setDevForm] = useState<{ open: boolean; d: Device | null }>({ open: false, d: null });
  const [recForm, setRecForm] = useState<{ open: boolean; ids: string[]; kind: 'maintenance' | 'fault' }>({ open: false, ids: [], kind: 'fault' });

  const load = () => {
    api
      .get<{ devices: Device[] }>(`/service/devices?customerId=${customer.id}`)
      .then((r) => {
        setDevices(r.devices);
        onCount?.(r.devices.length);
      })
      .catch((e) => toast(errMsg(e), 'error'));
    api
      .get<{ records: ServiceRecord[] }>(`/service/records?customerId=${customer.id}`)
      .then((r) => setRecords(r.records))
      .catch(() => setRecords([]));
  };
  useEffect(() => {
    load();
  }, [customer.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = (devices || []).filter((d) => d.status === 'active');
  const dueMaint = active.filter((d) => d.nextMaintenanceAt && d.nextMaintenanceAt <= new Date(Date.now() + settings.service.reminderDays * 864e5).toISOString().slice(0, 10));

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-line flex items-center gap-2">
          <span className="font-extrabold flex-1">Cihazlar & Garanti</span>
          <button className="btn-secondary btn-sm" onClick={() => setDevForm({ open: true, d: { ...emptyDevice(settings, customer.id) } })}>
            <Plus className="w-4 h-4" /> Cihaz
          </button>
        </div>
        {!devices ? (
          <div className="p-6 flex justify-center">
            <Spinner />
          </div>
        ) : devices.length === 0 ? (
          <p className="p-5 text-sm text-muted">Kayıtlı cihaz yok. Onaylı teklifte “Kurulumu tamamla” ile seri numaralarını toplu girebilirsiniz.</p>
        ) : (
          <div className="divide-y divide-line">
            {devices.map((d) => (
              <DeviceRow key={d.id} d={d} onClick={() => setDevForm({ open: true, d })} />
            ))}
          </div>
        )}
        {dueMaint.length > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-line bg-amber-500/5 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold flex-1">{dueMaint.length} cihazın bakım zamanı geldi</span>
            <button className="btn-primary btn-sm" onClick={() => setRecForm({ open: true, ids: dueMaint.map((d) => d.id), kind: 'maintenance' })}>
              <ClipboardCheck className="w-4 h-4" /> Bakım formu
            </button>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-line flex items-center gap-2">
          <span className="font-extrabold flex-1">Servis Geçmişi</span>
          <button className="btn-primary btn-sm" onClick={() => setRecForm({ open: true, ids: [], kind: 'fault' })}>
            <Plus className="w-4 h-4" /> Servis formu
          </button>
        </div>
        {!records ? (
          <div className="p-6 flex justify-center">
            <Spinner />
          </div>
        ) : records.length === 0 ? (
          <p className="p-5 text-sm text-muted">Henüz servis kaydı yok.</p>
        ) : (
          <RecordList records={records} />
        )}
      </div>

      <DeviceForm
        open={devForm.open}
        initial={devForm.d}
        onClose={() => setDevForm({ open: false, d: null })}
        onSaved={() => load()}
        onDeleted={() => load()}
      />
      <ServiceRecordForm
        open={recForm.open}
        onClose={() => setRecForm({ open: false, ids: [], kind: 'fault' })}
        customerId={customer.id}
        initialDeviceIds={recForm.ids}
        initialKind={recForm.kind}
        onSaved={(r, pdf) => {
          load();
          if (pdf) downloadServicePdf(r.id, settings).catch((e) => toast(errMsg(e), 'error'));
        }}
      />
    </div>
  );
}

export function CustomerVault({ customer }: { customer: Customer }) {
  const { status } = useVault();
  const { toast } = useUi();
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [form, setForm] = useState<{ open: boolean; item: VaultItem | null }>({ open: false, item: null });
  useEffect(() => {
    if (!status?.enabled) return;
    api
      .get<{ items: VaultItem[] }>(`/vault?customerId=${customer.id}`)
      .then((r) => setItems(r.items))
      .catch((e) => toast(errMsg(e), 'error'));
  }, [customer.id, status?.enabled, toast]);

  if (!status)
    return (
      <div className="p-6 flex justify-center">
        <Spinner />
      </div>
    );
  if (!status.enabled) return <VaultSetup />;
  return (
    <div className="space-y-3">
      <LockBar />
      <div className="card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-line flex items-center gap-2">
          <span className="font-extrabold flex-1">Şifreler</span>
          <button className="btn-primary btn-sm" onClick={() => setForm({ open: true, item: null })}>
            <Plus className="w-4 h-4" /> Kayıt ekle
          </button>
        </div>
        {!items ? (
          <div className="p-6 flex justify-center">
            <Spinner />
          </div>
        ) : items.length === 0 ? (
          <p className="p-5 text-sm text-muted">Bu müşteriye ait kayıtlı şifre yok (NVR, inverter bulut hesabı, Wi-Fi…).</p>
        ) : (
          <VaultList items={items} onEdit={(item) => setForm({ open: true, item })} onDeleted={(id) => setItems((x) => x?.filter((y) => y.id !== id) || x)} />
        )}
      </div>
      <VaultItemForm
        open={form.open}
        initial={form.item}
        customerId={customer.id}
        onClose={() => setForm({ open: false, item: null })}
        onSaved={(i) => setItems((x) => (x ? (x.some((y) => y.id === i.id) ? x.map((y) => (y.id === i.id ? i : y)) : [i, ...x]) : [i]))}
      />
    </div>
  );
}

export type CustomerTab = 'quotes' | 'devices' | 'vault';

export function CustomerTabs({ tab, onChange, quoteCount }: { tab: CustomerTab; onChange: (t: CustomerTab) => void; quoteCount: number }) {
  const { user } = useAuth();
  const tabs: { id: CustomerTab; label: string; icon: typeof Cpu }[] = [
    { id: 'quotes', label: `Teklifler (${quoteCount})`, icon: ClipboardCheck },
    { id: 'devices', label: 'Cihazlar & Servis', icon: Cpu },
    ...(user?.vaultAccess ? [{ id: 'vault' as CustomerTab, label: 'Kasa', icon: KeyRound }] : []),
  ];
  return (
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold border transition ${tab === t.id ? 'bg-primary/12 text-primary border-primary/30' : 'text-muted hover:text-fg bg-surface border-line'}`}
        >
          <t.icon className="w-4 h-4" /> {t.label}
        </button>
      ))}
    </div>
  );
}
