import { useEffect, useState } from 'react';
import { Plus, Search, KeyRound } from 'lucide-react';
import type { VaultItem } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useUi } from '../../lib/store';
import { PageHeader, PageLoader, Empty } from '../../components/ui';
import { LockBar, VaultItemForm, VaultList, VaultSetup, useVault } from './vaultUi';

export default function VaultPage() {
  const { status } = useVault();
  const { toast } = useUi();
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<{ open: boolean; item: VaultItem | null }>({ open: false, item: null });

  useEffect(() => {
    if (!status?.enabled) return;
    const t = setTimeout(
      () =>
        api
          .get<{ items: VaultItem[] }>(`/vault${q ? `?q=${encodeURIComponent(q)}` : ''}`)
          .then((r) => setItems(r.items))
          .catch((e) => toast(errMsg(e), 'error')),
      q ? 250 : 0
    );
    return () => clearTimeout(t);
  }, [status?.enabled, q, toast]);

  if (!status) return <PageLoader />;
  return (
    <div>
      <PageHeader
        title="Credential Kasası"
        subtitle="Kurulan projelerin NVR, inverter, bulut ve modem şifreleri – şifreli saklanır, müşteri kartına bağlanır"
        actions={
          status.enabled && (
            <button className="btn-primary" onClick={() => setForm({ open: true, item: null })}>
              <Plus className="w-4 h-4" /> Yeni kayıt
            </button>
          )
        }
      />
      {!status.enabled ? (
        <VaultSetup />
      ) : (
        <div className="space-y-3">
          <LockBar />
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="input pl-9" placeholder="Başlık, müşteri, kullanıcı adı veya cihaz kimliği ara…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!items ? (
            <PageLoader />
          ) : items.length === 0 ? (
            <Empty icon={KeyRound} title={q ? 'Eşleşen kayıt yok' : 'Kasa boş'} text="NVR yönetici şifresi, inverter bulut hesabı, Wi-Fi bilgisi gibi kurulum şifrelerini buraya kaydedin." />
          ) : (
            <div className="card overflow-hidden">
              <VaultList items={items} showCustomer onEdit={(item) => setForm({ open: true, item })} onDeleted={(id) => setItems((x) => x?.filter((y) => y.id !== id) || x)} />
            </div>
          )}
        </div>
      )}
      <VaultItemForm
        open={form.open}
        initial={form.item}
        onClose={() => setForm({ open: false, item: null })}
        onSaved={(i) => setItems((x) => (x ? (x.some((y) => y.id === i.id) ? x.map((y) => (y.id === i.id ? i : y)) : [i, ...x]) : [i]))}
      />
    </div>
  );
}
