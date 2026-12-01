import { useEffect, useState } from 'react';
import type { Customer } from '../../../shared/types';
import { api, errMsg } from '../../lib/api';
import { useUi } from '../../lib/store';
import { Modal, Field, Segmented, Spinner } from '../../components/ui';
import { formatPhone } from '../../../shared/phone';

export const emptyCustomer = (): Customer => ({
  id: '',
  kind: 'person',
  name: '',
  company: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  taxOffice: '',
  taxNo: '',
  notes: '',
});

/** Telefon alanı: yazarken "0544 462 11 22" biçimine getirir */
export function PhoneInput({ value, onChange, className = 'input' }: { value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <input
      className={className}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      value={value}
      placeholder="0544 462 11 22"
      onChange={(e) => {
        let next = e.target.value;
        const digits = (s: string) => s.replace(/\D/g, '');
        // Boşluk silindiyse (rakamlar aynı kaldıysa) bir rakam sil – aksi halde biçimleme boşluğu geri koyar
        if (next.length < value.length && digits(next) === digits(value)) next = digits(next).slice(0, -1);
        onChange(formatPhone(next));
      }}
      onBlur={() => {
        const f = formatPhone(value);
        if (f !== value) onChange(f);
      }}
    />
  );
}

export function CustomerFields({
  value,
  onChange,
  showNotes = true,
  compact = false,
}: {
  value: Customer | Omit<Customer, 'id' | 'notes'>;
  onChange: (c: Customer) => void;
  showNotes?: boolean;
  /** Sade müşteri kartı: adres ve vergi dairesi gizli (dolu ise düzenlemede gösterilir) */
  compact?: boolean;
}) {
  const v = value as Customer;
  const set = (k: keyof Customer, val: string) => onChange({ ...v, [k]: val });
  const showAddress = !compact || !!v.address;
  const showTaxOffice = !compact || !!v.taxOffice;
  return (
    <div className="space-y-4">
      <Segmented
        value={v.kind}
        onChange={(k) => onChange({ ...v, kind: k })}
        options={[
          { value: 'person', label: 'Bireysel' },
          { value: 'company', label: 'Kurumsal' },
        ]}
      />
      <div className="grid sm:grid-cols-2 gap-3">
        {v.kind === 'company' && (
          <Field label="Firma unvanı" className="sm:col-span-2">
            <input className="input" value={v.company} onChange={(e) => set('company', e.target.value)} placeholder="Örn: ABC Enerji San. Tic. Ltd. Şti." />
          </Field>
        )}
        <Field label={v.kind === 'company' ? 'Yetkili kişi' : 'Ad soyad'}>
          <input className="input" value={v.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Telefon">
          <PhoneInput value={v.phone} onChange={(p) => set('phone', p)} />
        </Field>
        <Field label="E-posta">
          <input className="input" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field label="Konum">
          <input className="input" value={v.city} onChange={(e) => set('city', e.target.value)} />
        </Field>
        {showAddress && (
          <Field label="Adres" className="sm:col-span-2">
            <textarea className="input min-h-[64px]" value={v.address} onChange={(e) => set('address', e.target.value)} />
          </Field>
        )}
        {showTaxOffice && (
          <Field label="Vergi dairesi">
            <input className="input" value={v.taxOffice} onChange={(e) => set('taxOffice', e.target.value)} />
          </Field>
        )}
        <Field label={v.kind === 'company' ? 'Vergi no' : 'TC kimlik no'} className={showTaxOffice ? '' : 'sm:col-span-2'}>
          <input className="input" inputMode="numeric" value={v.taxNo} onChange={(e) => set('taxNo', e.target.value.replace(/[^\d]/g, '').slice(0, 11))} placeholder="İsteğe bağlı" />
        </Field>
        {showNotes && (
          <Field label="Notlar (sadece ekip görür)" className="sm:col-span-2">
            <textarea className="input min-h-[64px]" value={v.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        )}
      </div>
    </div>
  );
}

export default function CustomerForm({
  open,
  onClose,
  initial,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Customer | null;
  onSaved: (c: Customer) => void;
}) {
  const [c, setC] = useState<Customer>(initial || emptyCustomer());
  const [busy, setBusy] = useState(false);
  const { toast } = useUi();
  useEffect(() => {
    if (open) setC(initial || emptyCustomer());
  }, [open, initial]);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...c, phone: formatPhone(c.phone), company: c.kind === 'person' ? '' : c.company };
      const r = c.id ? await api.put<{ customer: Customer }>(`/customers/${c.id}`, body) : await api.post<{ customer: Customer }>('/customers', body);
      toast(c.id ? 'Müşteri kartı güncellendi.' : 'Müşteri kaydedildi.');
      onSaved(r.customer);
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
      title={c.id ? 'Müşteri Kartını Düzenle' : 'Yeni Müşteri'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" onClick={save} disabled={busy || (!c.name.trim() && !c.company.trim())}>
            {busy && <Spinner className="w-4 h-4" />} Kaydet
          </button>
        </>
      }
    >
      <CustomerFields value={c} onChange={setC} compact />
    </Modal>
  );
}
