// Sunucu (Cloudflare Functions) ve istemci (React) tarafından ortak kullanılan tipler

export type Role = 'admin' | 'sales';
export type Currency = 'TRY' | 'USD' | 'EUR';
export const CURRENCIES: Currency[] = ['TRY', 'USD', 'EUR'];
export const CURRENCY_SYMBOL: Record<Currency, string> = { TRY: '₺', USD: '$', EUR: '€' };

/** 1 birim dövizin TL karşılığı. TRY her zaman 1'dir. */
export type Rates = Record<Currency, number>;

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'revision' | 'cancelled';
export const QUOTE_STATUSES: QuoteStatus[] = ['draft', 'sent', 'approved', 'revision', 'cancelled'];
export const STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: 'Taslak',
  sent: 'Gönderildi',
  approved: 'Onaylandı',
  revision: 'Revize İstendi',
  cancelled: 'İptal',
};

export type VatMode = 'excluded' | 'included';
export type DiscountType = 'pct' | 'amt';
export const VAT_RATES = [0, 1, 10, 20];

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  discountLimit: number | null;
  mustChangePassword?: boolean;
  /** Credential kasasına erişim (yöneticiler her zaman erişir) */
  vaultAccess?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
}

// ---------------- KATALOG ----------------

export type SpecFieldType = 'text' | 'number' | 'select';
export interface SpecField {
  key: string;
  label: string;
  unit?: string;
  type?: SpecFieldType;
  options?: string[];
  /** Teknik özet satırında etiketsiz, kısa biçimde gösterilir (ör. "20 kW") */
  short?: boolean;
}

/** Ana kategori (iş kolu). '' = Genel / atanmamış */
export type CategoryGroup = '' | 'zayif' | 'solar' | 'elektronik';
export type MainGroup = Exclude<CategoryGroup, ''>;
export const MAIN_GROUPS: MainGroup[] = ['zayif', 'solar', 'elektronik'];
export const GROUP_LABEL: Record<CategoryGroup, string> = {
  '': 'Genel',
  zayif: 'Zayıf Akım',
  solar: 'Solar',
  elektronik: 'Ev Elektroniği',
};
export const GROUP_ICON: Record<CategoryGroup, string> = {
  '': 'Box',
  zayif: 'Cctv',
  solar: 'Sun',
  elektronik: 'Tv',
};

/**
 * Kategori rolü. Solar rolleri GES asistanı tarafından kullanılır;
 * diğerleri sınıflandırma ve ileride eklenecek asistanlar içindir.
 */
export type CategoryRole =
  | ''
  // Solar
  | 'inverter'
  | 'pv'
  | 'battery'
  | 'infra'
  | 'service'
  // Zayıf akım
  | 'camera'
  | 'recorder'
  | 'network'
  | 'alarm'
  | 'intercom'
  | 'ws-accessory'
  | 'ws-service'
  // Ev elektroniği
  | 'appliance'
  | 'tv'
  | 'climate'
  | 'smarthome'
  | 'small-appliance'
  | 'el-accessory'
  | 'el-service';

export interface Category {
  id: string;
  label: string;
  icon: string;
  group: CategoryGroup;
  role: CategoryRole;
  fields: SpecField[];
  sort: number;
}

export type PricingMode = 'fixed' | 'margin';

export interface Product {
  id: string;
  categoryId: string;
  sku: string;
  brand: string;
  name: string;
  description: string;
  specs: Record<string, string>;
  unit: string;
  photo: string;
  /** Varsayılan tedarikçi (satın alma listesi bu alana göre gruplanır) */
  supplierId?: string | null;
  /** Sadece admin rolüne gönderilir */
  costPrice?: number | null;
  costCurrency?: Currency;
  pricingMode?: PricingMode;
  marginPct?: number | null;
  salePrice: number;
  saleCurrency: Currency;
  vatRate: number;
  active: boolean;
  priceUpdatedAt: string | null;
  updatedAt: string | null;
  version: number;
}

export interface KitItem {
  productId: string;
  qty: number;
}
export interface Kit {
  id: string;
  name: string;
  description: string;
  icon: string;
  items: KitItem[];
  updatedAt?: string;
}

// ---------------- CRM ----------------

export interface Customer {
  id: string;
  kind: 'company' | 'person';
  name: string; // Yetkili / Ad Soyad
  company: string; // Firma unvanı
  phone: string;
  email: string;
  address: string;
  city: string;
  taxOffice: string;
  taxNo: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
  quoteCount?: number;
  approvedTotalTry?: number;
  lastQuoteAt?: string | null;
}

export type CustomerSnapshot = Omit<Customer, 'id' | 'createdAt' | 'updatedAt' | 'version' | 'notes' | 'quoteCount' | 'approvedTotalTry' | 'lastQuoteAt'>;

// ---------------- TEKLİF ----------------

export type LineType = 'product' | 'custom' | 'section';

export interface QuoteLine {
  id: string;
  type: LineType;
  productId?: string | null;
  sku?: string;
  title: string;
  summary?: string;
  category?: string;
  unit: string;
  photo?: string;
  qty: number;
  unitPrice: number;
  currency: Currency;
  /** Ürünün teklife eklendiği andaki liste (satış) fiyatı – iskonto limiti kontrolü için */
  listPrice?: number | null;
  discountType: DiscountType;
  discountValue: number;
  vatRate: number;
  /** Sadece admin rolüne gönderilir */
  unitCost?: number | null;
  costCurrency?: Currency;
}

export interface PaymentPlanRow {
  label: string;
  pct: number;
  note?: string;
}

export interface QuoteTerms {
  /** PDF'te kalem tablosundan önce görünen ön yazı */
  intro?: string;
  paymentPlan: PaymentPlanRow[];
  delivery: string;
  warranty: string;
  notes: string;
}

export interface QuoteOptions {
  showUnitPrices: boolean;
  showPhotos: boolean;
  showTryEquivalent: boolean;
  brochureIds: string[];
  /** Teklif türü – PDF metin şablonu bu ana kategoriye göre seçilir */
  group?: CategoryGroup;
}

export interface GesInfo {
  kwp: number;
  panelCount: number;
  panelW: number;
  inverterKw: number;
  yearlyKwh: number;
}

export interface VatBreakdownRow {
  rate: number;
  base: number;
  vat: number;
}

export interface QuoteTotals {
  gross: number;
  lineDiscount: number;
  generalDiscount: number;
  discountTotal: number;
  net: number;
  vatBreakdown: VatBreakdownRow[];
  vat: number;
  grand: number;
  listGross: number;
  effectiveDiscountPct: number;
  grandTry: number;
  netTry: number;
  // admin
  cost?: number;
  profit?: number;
  marginPct?: number;
  costMissing?: number;
  profitTry?: number;
}

export interface Quote {
  id: string;
  number: string;
  baseNumber: string;
  revision: number;
  status: QuoteStatus;
  customerId: string | null;
  customer: CustomerSnapshot;
  title: string;
  currency: Currency;
  rates: Rates;
  ratesSource: string;
  ratesDate: string;
  vatMode: VatMode;
  generalDiscountType: DiscountType;
  generalDiscountValue: number;
  lines: QuoteLine[];
  terms: QuoteTerms;
  options: QuoteOptions;
  ges: GesInfo | null;
  validUntil: string | null;
  publicToken: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  approvedAt: string | null;
  approvedName: string | null;
  customerNote: string | null;
  approvalRequired: boolean;
  discountApprovedBy: string | null;
  totals: QuoteTotals;
  sentAt: string | null;
  supersededBy: string | null;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export type QuoteSummary = Pick<
  Quote,
  | 'id'
  | 'number'
  | 'baseNumber'
  | 'revision'
  | 'status'
  | 'customerId'
  | 'title'
  | 'currency'
  | 'validUntil'
  | 'viewCount'
  | 'lastViewedAt'
  | 'approvalRequired'
  | 'supersededBy'
  | 'createdAt'
  | 'updatedAt'
  | 'createdBy'
  | 'createdByName'
> & {
  customerName: string;
  grand: number;
  net: number;
  grandTry: number;
  profitTry?: number;
};

export interface QuoteEvent {
  id: number;
  type: string;
  message: string;
  actor: string;
  createdAt: string;
}

// ---------------- AYARLAR ----------------

export interface BankAccount {
  bank: string;
  branch: string;
  holder: string;
  iban: string;
  currency: Currency;
}

export interface CompanySettings {
  name: string; // Kısa ad (OSE TEKNOLOJİ)
  title: string; // Ticari unvan
  slogan: string;
  phone: string;
  phone2: string;
  email: string;
  website: string;
  address: string;
  city: string;
  taxOffice: string;
  taxNo: string;
  mersis: string;
  logo: string;
  stamp: string;
}

/** Ana kategoriye özel proforma PDF metinleri */
export interface PdfTemplate {
  /** Sağ üstteki büyük başlık (örn: FİYAT TEKLİFİ) */
  title: string;
  /** Başlık altındaki küçük yazı (örn: PROFORMA) */
  subtitle: string;
  /** Antette firma adının altındaki faaliyet satırı; boşsa firma sloganı kullanılır */
  slogan: string;
  /** Kalem tablosundan önce müşteriye hitap paragrafı */
  intro: string;
  /** Boşsa genel vurgu rengi kullanılır */
  accentColor: string;
  paymentPlan: PaymentPlanRow[];
  delivery: string;
  warranty: string;
  notes: string;
}
export type PdfTemplateKey = 'genel' | MainGroup;
export const PDF_TEMPLATE_KEYS: PdfTemplateKey[] = ['genel', 'zayif', 'solar', 'elektronik'];
export const templateKey = (g?: CategoryGroup | null): PdfTemplateKey => (g ? g : 'genel');

export interface QuoteSettings {
  prefix: string;
  validityDays: number;
  defaultCurrency: Currency;
  defaultVatRate: number;
  defaultVatMode: VatMode;
  /** @deprecated v2.1'den itibaren AppSettings.pdf.genel kullanılır (eski kayıtlar için tutulur) */
  paymentPlan: PaymentPlanRow[];
  delivery: string;
  warranty: string;
  notes: string;
  showUnitPrices: boolean;
  showPhotos: boolean;
  showTryEquivalent: boolean;
  salesDiscountLimit: number | null;
  stalePriceDays: number;
  accentColor: string;
}

export interface NotifySettings {
  email: string;
  fromEmail: string;
  onApprove: boolean;
  onRevision: boolean;
  onView: boolean;
}

export interface GesSettings {
  specificYield: number; // kWh/kWp/yıl
  dcAcMax: number;
}

export interface AppSettings {
  company: CompanySettings;
  quote: QuoteSettings;
  banks: BankAccount[];
  notify: NotifySettings;
  ges: GesSettings;
  pdf: Record<PdfTemplateKey, PdfTemplate>;
  service: ServiceSettings;
}

export interface Brochure {
  id: string;
  title: string;
  kind: 'pdf' | 'image';
  fileKey: string;
  size: number;
  sort: number;
  defaultOn: boolean;
}

export interface RatesResponse {
  rates: Rates;
  source: string;
  date: string;
}

export interface DashboardData {
  period: { from: string; to: string; label: string };
  issued: { count: number; total: number };
  approved: { count: number; total: number; profit?: number };
  pending: { count: number; total: number };
  drafts: number;
  conversion: number;
  monthly: { month: string; issued: number; approved: number }[];
  recent: QuoteSummary[];
  expiring: QuoteSummary[];
  activity: (QuoteEvent & { quoteId: string; number: string; customerName: string })[];
  approvals: QuoteSummary[];
  stalePrices?: number;
  topCustomers: { id: string; name: string; total: number; count: number }[];
}

// ---------------- TEDARİK / SATIN ALMA ----------------

export interface Supplier {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  notes: string;
  productCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Satın alma listesine giren tek bir kalemin hangi tekliften ne kadar geldiği */
export interface BomSource {
  quoteId: string;
  number: string;
  customerName: string;
  qty: number;
}

export interface BomItem {
  /** Gruplama anahtarı: ürün ID'si, yoksa stok kodu, yoksa normalize başlık */
  key: string;
  productId: string | null;
  sku: string;
  brand: string;
  model: string;
  unit: string;
  categoryLabel: string;
  supplierId: string | null;
  qty: number;
  sources: BomSource[];
  /** Sadece admin */
  unitCost?: number | null;
  costCurrency?: Currency;
}

export type PoStatus = 'draft' | 'sent' | 'received' | 'cancelled';
export const PO_STATUSES: PoStatus[] = ['draft', 'sent', 'received', 'cancelled'];
export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  draft: 'Taslak',
  sent: 'Tedarikçiye gönderildi',
  received: 'Teslim alındı',
  cancelled: 'İptal',
};

export interface PoItem {
  productId: string | null;
  sku: string;
  brand: string;
  model: string;
  unit: string;
  qty: number;
  unitCost?: number | null;
  costCurrency?: Currency;
  note?: string;
}

export interface PurchaseOrder {
  id: string;
  number: string;
  supplierId: string | null;
  supplier: Pick<Supplier, 'name' | 'contact' | 'phone' | 'email'>;
  status: PoStatus;
  quoteIds: string[];
  quoteNumbers: string[];
  items: PoItem[];
  note: string;
  showPrices: boolean;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  receivedAt: string | null;
}

// ---------------- SERVİS / GARANTİ / BAKIM ----------------

export type DeviceStatus = 'active' | 'replaced' | 'removed';
export const DEVICE_STATUS_LABEL: Record<DeviceStatus, string> = {
  active: 'Çalışıyor',
  replaced: 'Değiştirildi',
  removed: 'Söküldü',
};

export interface Device {
  id: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  quoteId: string | null;
  quoteNumber?: string | null;
  productId: string | null;
  group: CategoryGroup;
  categoryLabel: string;
  brand: string;
  model: string;
  sku: string;
  serialNo: string;
  location: string;
  installedAt: string;
  warrantyMonths: number;
  warrantyUntil: string | null;
  /** 0 = periyodik bakım yok */
  maintenanceMonths: number;
  lastMaintenanceAt: string | null;
  nextMaintenanceAt: string | null;
  status: DeviceStatus;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
}

export type ServiceKind = 'install' | 'maintenance' | 'fault' | 'other';
export const SERVICE_KIND_LABEL: Record<ServiceKind, string> = {
  install: 'Kurulum / Devreye Alma',
  maintenance: 'Periyodik Bakım',
  fault: 'Arıza Servisi',
  other: 'Diğer',
};
export type ServiceResult = 'resolved' | 'pending' | 'parts';
export const SERVICE_RESULT_LABEL: Record<ServiceResult, string> = {
  resolved: 'Çözüldü',
  pending: 'Takipte',
  parts: 'Parça bekleniyor',
};

export interface ServicePart {
  name: string;
  qty: number;
  serialNo?: string;
}

export interface ServiceRecord {
  id: string;
  number: string;
  customerId: string;
  customerName?: string;
  deviceIds: string[];
  kind: ServiceKind;
  date: string;
  technician: string;
  complaint: string;
  workDone: string;
  parts: ServicePart[];
  result: ServiceResult;
  /** Garanti kapsamında mı */
  underWarranty: boolean;
  signedName: string;
  /** PNG data URL – sadece tekil kayıt isteğinde döner */
  signature?: string;
  hasSignature?: boolean;
  technicianSignature?: string;
  createdBy?: string | null;
  createdAt?: string;
}

export interface ServiceSettings {
  /** Varsayılan garanti süresi (ay) – ana kategoriye göre */
  warrantyMonths: Record<PdfTemplateKey, number>;
  /** Varsayılan periyodik bakım aralığı (ay, 0 = yok) */
  maintenanceMonths: Record<PdfTemplateKey, number>;
  /** Bakım / garanti hatırlatmasının kaç gün önceden listeye düşeceği */
  reminderDays: number;
  /** Servis formunda müşteriye gösterilen alt not */
  formFooter: string;
}

export interface DueItem {
  device: Device;
  kind: 'maintenance' | 'warranty';
  date: string;
  days: number;
}

// ---------------- CREDENTIAL KASASI ----------------

export type VaultKind = 'nvr' | 'camera' | 'inverter' | 'cloud' | 'wifi' | 'router' | 'alarm' | 'email' | 'other';
export const VAULT_KIND_LABEL: Record<VaultKind, string> = {
  nvr: 'NVR / DVR',
  camera: 'IP Kamera',
  inverter: 'İnverter (cihaz)',
  cloud: 'Bulut / Uygulama hesabı',
  wifi: 'Wi-Fi',
  router: 'Modem / Router',
  alarm: 'Alarm paneli',
  email: 'E-posta hesabı',
  other: 'Diğer',
};
export const VAULT_KIND_ICON: Record<VaultKind, string> = {
  nvr: 'HardDrive',
  camera: 'Cctv',
  inverter: 'Zap',
  cloud: 'Wifi',
  wifi: 'Wifi',
  router: 'Router',
  alarm: 'Siren',
  email: 'Lock',
  other: 'Lock',
};

/** Kasadaki kaydın açık (şifrelenmemiş) alanları */
export interface VaultItem {
  id: string;
  customerId: string | null;
  customerName?: string | null;
  deviceId: string | null;
  deviceLabel?: string | null;
  kind: VaultKind;
  title: string;
  username: string;
  url: string;
  /** IP / seri no / P2P ID gibi gizli olmayan tanımlayıcı */
  host: string;
  createdByName?: string | null;
  updatedAt: string;
  createdAt?: string;
  version: number;
}

/** Sunucuda AES-GCM ile şifreli saklanan alanlar */
export interface VaultSecret {
  password: string;
  pin?: string;
  notes?: string;
}
