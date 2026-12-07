import {
  ActivationPricingPlan,
  AppFeatureKey,
  DeveloperLicenseConfig,
  DurationUnit,
  GlobalPromoConfig,
  LicenseStatus,
} from "../types";

export type FeatureCategory =
  | "Dashboard"
  | "Input Faktur"
  | "Riwayat Faktur"
  | "Riwayat Pembayaran"
  | "Data Konsumen"
  | "Laporan & Pelunasan"
  | "Ekspor & Cetak"
  | "Pengaturan & Utilitas";

export const FEATURE_CATEGORY_ORDER: FeatureCategory[] = [
  "Dashboard",
  "Input Faktur",
  "Riwayat Faktur",
  "Riwayat Pembayaran",
  "Data Konsumen",
  "Laporan & Pelunasan",
  "Ekspor & Cetak",
  "Pengaturan & Utilitas",
];

export interface FeatureMeta {
  key: AppFeatureKey;
  label: string;
  category: FeatureCategory;
  description: string;
  isModuleRoot?: boolean;
  parentKey?: AppFeatureKey;
}

export const APP_FEATURE_CATALOG: FeatureMeta[] = [
  // 1. Dashboard
  {
    key: "DASHBOARD",
    label: "Halaman Dashboard (Seluruh Modul)",
    category: "Dashboard",
    description: "Mengunci seluruh akses halaman Dashboard beserta statistiknya.",
    isModuleRoot: true,
  },
  {
    key: "DASHBOARD_KPI",
    label: "Kartu Ringkasan KPI Dashboard",
    category: "Dashboard",
    description: "Total Piutang, Jatuh Tempo, Pemasukan Bulan Ini, dan Total Faktur.",
    parentKey: "DASHBOARD",
  },
  {
    key: "DASHBOARD_CHART",
    label: "Grafik Statistik Pemasukan vs Tagihan",
    category: "Dashboard",
    description: "Area chart perbandingan tagihan & pemasukan 6 bulan terakhir.",
    parentKey: "DASHBOARD",
  },

  // 2. Input Faktur
  {
    key: "BULK_INPUT_INVOICE",
    label: "Halaman Input Faktur (Seluruh Modul)",
    category: "Input Faktur",
    description: "Mengunci penuh studio input faktur baru dan impor massal.",
    isModuleRoot: true,
  },
  {
    key: "BULK_INPUT_SAVE",
    label: "Simpan Faktur Baru",
    category: "Input Faktur",
    description: "Tombol Simpan Semua Faktur & proses penyimpanan ke database.",
    parentKey: "BULK_INPUT_INVOICE",
  },
  {
    key: "BULK_INPUT_ADD_GROUP",
    label: "Tambah Grup, Tambah Baris & Duplikat",
    category: "Input Faktur",
    description: "Tambah kelompok konsumen baru, +1/+5 baris, dan duplikat baris faktur.",
    parentKey: "BULK_INPUT_INVOICE",
  },
  {
    key: "BULK_INPUT_TERMIN",
    label: "Pengaturan Termin & Jatuh Tempo Cepat",
    category: "Input Faktur",
    description: "Preset termin 14/30/45/60 hari dan ubah jumlah hari termin faktur.",
    parentKey: "BULK_INPUT_INVOICE",
  },
  {
    key: "BULK_INPUT_EXCEL_IMPORT",
    label: "Impor Faktur Excel & Template Excel",
    category: "Input Faktur",
    description: "Tombol unduh template faktur .xlsx dan impor faktur dari Excel.",
    parentKey: "BULK_INPUT_INVOICE",
  },

  // 3. Riwayat Faktur
  {
    key: "INVOICE_HISTORY",
    label: "Halaman Riwayat Faktur (Seluruh Modul)",
    category: "Riwayat Faktur",
    description: "Mengunci penuh halaman daftar dan pengelolaan riwayat faktur.",
    isModuleRoot: true,
  },
  {
    key: "INVOICE_SEARCH_FILTER",
    label: "Cari, Filter Konsumen, Status & Tanggal Faktur",
    category: "Riwayat Faktur",
    description: "Kotak pencarian, filter status bayar, filter toko & pintasan tanggal.",
    parentKey: "INVOICE_HISTORY",
  },
  {
    key: "INVOICE_EDIT",
    label: "Edit Data Faktur",
    category: "Riwayat Faktur",
    description: "Mengubah nomor faktur, konsumen, tanggal, atau nominal tagihan.",
    parentKey: "INVOICE_HISTORY",
  },
  {
    key: "INVOICE_DELETE",
    label: "Hapus Faktur",
    category: "Riwayat Faktur",
    description: "Tombol hapus faktur dari daftar riwayat faktur.",
    parentKey: "INVOICE_HISTORY",
  },
  {
    key: "INVOICE_VIEW_PAYMENT_HISTORY",
    label: "Detail Riwayat Pembayaran per Faktur",
    category: "Riwayat Faktur",
    description: "Tombol popup Riwayat cicilan pada masing-masing baris faktur.",
    parentKey: "INVOICE_HISTORY",
  },
  {
    key: "INVOICE_CUSTOMER_REKAP_TAB",
    label: "Tab Rekap Total Tagihan per Konsumen",
    category: "Riwayat Faktur",
    description: "Tab peringkat & rekap akumulasi tagihan faktur tiap konsumen.",
    parentKey: "INVOICE_HISTORY",
  },

  // 4. Riwayat Pembayaran
  {
    key: "PAYMENT_HISTORY",
    label: "Halaman Riwayat Pembayaran (Seluruh Modul)",
    category: "Riwayat Pembayaran",
    description: "Mengunci penuh halaman daftar transaksi pembayaran dan rekap setoran.",
    isModuleRoot: true,
  },
  {
    key: "PAYMENT_SEARCH_FILTER",
    label: "Cari, Filter Konsumen & Tanggal Pembayaran",
    category: "Riwayat Pembayaran",
    description: "Pencarian faktur/konsumen dan filter rentang tanggal transaksi bayar.",
    parentKey: "PAYMENT_HISTORY",
  },
  {
    key: "PAYMENT_EDIT",
    label: "Edit Transaksi Pembayaran",
    category: "Riwayat Pembayaran",
    description: "Mengubah tanggal bayar maupun nominal cicilan yang tercatat.",
    parentKey: "PAYMENT_HISTORY",
  },
  {
    key: "PAYMENT_DELETE",
    label: "Hapus Transaksi Pembayaran",
    category: "Riwayat Pembayaran",
    description: "Menghapus catatan pembayaran dari riwayat transaksi.",
    parentKey: "PAYMENT_HISTORY",
  },
  {
    key: "PAYMENT_CUSTOMER_REKAP_TAB",
    label: "Tab Total Pembayaran per Konsumen",
    category: "Riwayat Pembayaran",
    description: "Tab rekap total setoran dan kontribusi pembayaran tiap konsumen.",
    parentKey: "PAYMENT_HISTORY",
  },

  // 5. Data Konsumen
  {
    key: "CUSTOMERS",
    label: "Halaman Data Konsumen (Seluruh Modul)",
    category: "Data Konsumen",
    description: "Mengunci penuh manajemen master pelanggan dan analitiknya.",
    isModuleRoot: true,
  },
  {
    key: "CUSTOMER_ADD",
    label: "Tambah Konsumen Baru",
    category: "Data Konsumen",
    description: "Tombol Tambah Konsumen dan formulir pendaftaran pelanggan baru.",
    parentKey: "CUSTOMERS",
  },
  {
    key: "CUSTOMER_EDIT",
    label: "Edit Konsumen & Pisah Sheet Excel",
    category: "Data Konsumen",
    description: "Mengubah nama, kontak, alamat, dan opsi sheet Excel terpisah.",
    parentKey: "CUSTOMERS",
  },
  {
    key: "CUSTOMER_DELETE",
    label: "Hapus Data Konsumen",
    category: "Data Konsumen",
    description: "Menghapus data pelanggan dari master konsumen.",
    parentKey: "CUSTOMERS",
  },
  {
    key: "CUSTOMER_IMPORT_SYNC",
    label: "Impor Excel, Template & Sync Faktur Konsumen",
    category: "Data Konsumen",
    description: "Tombol unduh template konsumen, impor Excel, dan sinkronisasi dari faktur.",
    parentKey: "CUSTOMERS",
  },
  {
    key: "CUSTOMER_ANALYTICS",
    label: "Grafik & Tren Analitik Konsumen (MoM)",
    category: "Data Konsumen",
    description: "Tab Grafik & Tren perbandingan utang vs pembayaran bulan ke bulan.",
    parentKey: "CUSTOMERS",
  },

  // 6. Laporan & Pelunasan
  {
    key: "REPORTS",
    label: "Halaman Laporan Jatuh Tempo (Seluruh Modul)",
    category: "Laporan & Pelunasan",
    description: "Mengunci penuh halaman rekap jatuh tempo & penagihan faktur.",
    isModuleRoot: true,
  },
  {
    key: "REPORTS_ADVANCED_FILTER",
    label: "Filter Lanjutan (Tanggal, Umur & Nominal)",
    category: "Laporan & Pelunasan",
    description: "Panel filter tanggal faktur, jatuh tempo, umur piutang, dan nominal Rp.",
    parentKey: "REPORTS",
  },
  {
    key: "REPORT_SINGLE_PAY",
    label: "Bayar / Cicil Faktur Satuan",
    category: "Laporan & Pelunasan",
    description: "Tombol Bayar pada masing-masing baris faktur di Laporan Jatuh Tempo.",
    parentKey: "REPORTS",
  },
  {
    key: "REPORT_BULK_PAY",
    label: "Ceklis & Pelunasan Massal Banyak Faktur",
    category: "Laporan & Pelunasan",
    description: "Checkbox pilih faktur, Pilih Semua Faktur, dan tombol Bayar Terpilih.",
    parentKey: "REPORTS",
  },
  {
    key: "REPORT_IMPORT_PAYMENT",
    label: "Impor Pembayaran Excel & Template Bayar",
    category: "Laporan & Pelunasan",
    description: "Tombol Template Pembayaran & Import Pembayaran massal dari Excel.",
    parentKey: "REPORTS",
  },

  // 7. Ekspor & Cetak
  {
    key: "EXPORT_PRINT",
    label: "Semua Ekspor & Cetak (Induk)",
    category: "Ekspor & Cetak",
    description: "Mengunci sekaligus seluruh ekspor Excel, PDF, dan ringkasan TXT.",
    isModuleRoot: true,
  },
  {
    key: "EXPORT_EXCEL",
    label: "Ekspor Laporan ke Excel (.xlsx)",
    category: "Ekspor & Cetak",
    description: "Tombol Export Excel di Riwayat Faktur, Pembayaran, dan Laporan.",
    parentKey: "EXPORT_PRINT",
  },
  {
    key: "EXPORT_PDF",
    label: "Ekspor Laporan ke PDF (.pdf)",
    category: "Ekspor & Cetak",
    description: "Tombol Export PDF laporan faktur jatuh tempo beserta kop perusahaan.",
    parentKey: "EXPORT_PRINT",
  },
  {
    key: "EXPORT_TXT",
    label: "Ekspor Ringkasan Teks (.txt)",
    category: "Ekspor & Cetak",
    description: "Tombol Export TXT daftar sisa tagihan ringkas per konsumen.",
    parentKey: "EXPORT_PRINT",
  },

  // 8. Pengaturan & Utilitas
  {
    key: "SETTINGS_APPEARANCE",
    label: "Semua Tampilan & Profil (Induk)",
    category: "Pengaturan & Utilitas",
    description: "Mengunci sekaligus Profil Usaha, Tema 3D, dan Widget Jam Realtime.",
    isModuleRoot: true,
  },
  {
    key: "SETTINGS_COMPANY_PROFILE",
    label: "Edit Profil Usaha & Logo Perusahaan",
    category: "Pengaturan & Utilitas",
    description: "Mengubah nama toko, tagline, alamat, kontak, dan upload logo.",
    parentKey: "SETTINGS_APPEARANCE",
  },
  {
    key: "SETTINGS_THEME_LAYOUT",
    label: "Tema 3D, Bentuk Tombol, Animasi & Sidebar",
    category: "Pengaturan & Utilitas",
    description: "Pengaturan tema warna 3D, efek transisi halaman, dan layout Topbar/Sidebar.",
    parentKey: "SETTINGS_APPEARANCE",
  },
  {
    key: "SETTINGS_CLOCK",
    label: "Widget Jam Realtime & Gaya Jam",
    category: "Pengaturan & Utilitas",
    description: "Menampilkan/menyembunyikan widget jam serta pengaturan gaya jam di Pengaturan.",
    parentKey: "SETTINGS_APPEARANCE",
  },
  {
    key: "SETTINGS_DATA",
    label: "Semua Backup, Restore & Reset (Induk)",
    category: "Pengaturan & Utilitas",
    description: "Mengunci seluruh tab Backup & Pemeliharaan Data sekaligus.",
    isModuleRoot: true,
  },
  {
    key: "SETTINGS_BACKUP_JSON",
    label: "Backup & Restore JSON",
    category: "Pengaturan & Utilitas",
    description: "Tombol cadangkan dan pulihkan data lengkap dalam format .json.",
    parentKey: "SETTINGS_DATA",
  },
  {
    key: "SETTINGS_BACKUP_EXCEL",
    label: "Backup & Restore Excel",
    category: "Pengaturan & Utilitas",
    description: "Tombol cadangkan dan pulihkan spreadsheet .xlsx di Pengaturan Data.",
    parentKey: "SETTINGS_DATA",
  },
  {
    key: "SETTINGS_RESET_DUE_DATES",
    label: "Reset Tanggal Jatuh Tempo Otomatis",
    category: "Pengaturan & Utilitas",
    description: "Pemeliharaan massal tanggal jatuh tempo menjadi termin standar 30 hari.",
    parentKey: "SETTINGS_DATA",
  },
  {
    key: "SETTINGS_RESET_DATA",
    label: "Danger Zone: Reset Semua Data Permanen",
    category: "Pengaturan & Utilitas",
    description: "Tombol penghapusan permanen seluruh faktur, bayar, dan konsumen.",
    parentKey: "SETTINGS_DATA",
  },
  {
    key: "SETTINGS_GUIDE",
    label: "Buku Panduan & Cetak PDF A4",
    category: "Pengaturan & Utilitas",
    description: "Akses buku panduan penggunaan interaktif dan ekspor buku panduan PDF A4.",
  },
  {
    key: "SETTINGS_LOGIN_TOGGLE",
    label: "Aktif / Nonaktifkan Fitur Login Aplikasi (Premium)",
    category: "Pengaturan & Utilitas",
    description:
      "Jadikan fitur aktifkan & nonaktifkan login aplikasi sebagai fitur premium berbayar (terkunci sampai aktivasi).",
  },
  {
    key: "SETTINGS_LOGIN_USERNAME",
    label: "Atur Username Login Aplikasi",
    category: "Pengaturan & Utilitas",
    description: "Mengunci kolom ubah username login aplikasi di Pengaturan.",
  },
  {
    key: "UTILITY_NOTIFICATIONS",
    label: "Pusat Notifikasi Lonceng & Toast Transaksi",
    category: "Pengaturan & Utilitas",
    description: "Ikon lonceng riwayat notifikasi dan popup toast transaksi real-time.",
  },
  {
    key: "UTILITY_PWA_INSTALL",
    label: "Tombol Install Aplikasi (PWA)",
    category: "Pengaturan & Utilitas",
    description: "Tombol instalasi aplikasi ke perangkat desktop/Android/iOS.",
  },
];

export const FEATURE_PARENT_MAP: Partial<Record<AppFeatureKey, AppFeatureKey>> =
  APP_FEATURE_CATALOG.reduce((acc, item) => {
    if (item.parentKey) {
      acc[item.key] = item.parentKey;
    }
    return acc;
  }, {} as Partial<Record<AppFeatureKey, AppFeatureKey>>);

export const ALL_APP_FEATURE_KEYS: AppFeatureKey[] = APP_FEATURE_CATALOG.map(
  (item) => item.key
);

export interface AccountPermissionPreset {
  id: string;
  label: string;
  description: string;
  permissions: AppFeatureKey[];
}

export const ACCOUNT_PERMISSION_PRESETS: AccountPermissionPreset[] = [
  {
    id: "full_standard",
    label: "Akses Standar Penuh",
    description: "Semua modul & fitur operasional (kecuali kontrol Superuser & Log Aktivitas).",
    permissions: ALL_APP_FEATURE_KEYS,
  },
  {
    id: "cashier",
    label: "Kasir & Pembayaran",
    description: "Dashboard, Input Faktur, lihat faktur/konsumen, proses bayar & ekspor.",
    permissions: [
      "DASHBOARD",
      "DASHBOARD_KPI",
      "DASHBOARD_CHART",
      "BULK_INPUT_INVOICE",
      "BULK_INPUT_SAVE",
      "BULK_INPUT_ADD_GROUP",
      "BULK_INPUT_TERMIN",
      "INVOICE_HISTORY",
      "INVOICE_SEARCH_FILTER",
      "INVOICE_VIEW_PAYMENT_HISTORY",
      "INVOICE_CUSTOMER_REKAP_TAB",
      "PAYMENT_HISTORY",
      "PAYMENT_SEARCH_FILTER",
      "PAYMENT_CUSTOMER_REKAP_TAB",
      "CUSTOMERS",
      "CUSTOMER_ANALYTICS",
      "REPORTS",
      "REPORTS_ADVANCED_FILTER",
      "REPORT_SINGLE_PAY",
      "REPORT_BULK_PAY",
      "EXPORT_PRINT",
      "EXPORT_EXCEL",
      "EXPORT_PDF",
      "EXPORT_TXT",
      "SETTINGS_GUIDE",
      "UTILITY_NOTIFICATIONS",
    ],
  },
  {
    id: "admin_faktur",
    label: "Admin Faktur & Konsumen",
    description: "Kelola faktur & konsumen penuh, ekspor laporan, tanpa hapus bayar atau reset data.",
    permissions: [
      "DASHBOARD",
      "DASHBOARD_KPI",
      "DASHBOARD_CHART",
      "BULK_INPUT_INVOICE",
      "BULK_INPUT_SAVE",
      "BULK_INPUT_ADD_GROUP",
      "BULK_INPUT_TERMIN",
      "BULK_INPUT_EXCEL_IMPORT",
      "INVOICE_HISTORY",
      "INVOICE_SEARCH_FILTER",
      "INVOICE_EDIT",
      "INVOICE_DELETE",
      "INVOICE_VIEW_PAYMENT_HISTORY",
      "INVOICE_CUSTOMER_REKAP_TAB",
      "PAYMENT_HISTORY",
      "PAYMENT_SEARCH_FILTER",
      "PAYMENT_CUSTOMER_REKAP_TAB",
      "CUSTOMERS",
      "CUSTOMER_ADD",
      "CUSTOMER_EDIT",
      "CUSTOMER_DELETE",
      "CUSTOMER_IMPORT_SYNC",
      "CUSTOMER_ANALYTICS",
      "REPORTS",
      "REPORTS_ADVANCED_FILTER",
      "EXPORT_PRINT",
      "EXPORT_EXCEL",
      "EXPORT_PDF",
      "EXPORT_TXT",
      "SETTINGS_GUIDE",
      "UTILITY_NOTIFICATIONS",
    ],
  },
  {
    id: "readonly",
    label: "Lihat & Pantau Saja",
    description: "Hanya melihat dashboard, riwayat, konsumen, dan laporan tanpa mengubah data.",
    permissions: [
      "DASHBOARD",
      "DASHBOARD_KPI",
      "DASHBOARD_CHART",
      "INVOICE_HISTORY",
      "INVOICE_SEARCH_FILTER",
      "INVOICE_VIEW_PAYMENT_HISTORY",
      "INVOICE_CUSTOMER_REKAP_TAB",
      "PAYMENT_HISTORY",
      "PAYMENT_SEARCH_FILTER",
      "PAYMENT_CUSTOMER_REKAP_TAB",
      "CUSTOMERS",
      "CUSTOMER_ANALYTICS",
      "REPORTS",
      "REPORTS_ADVANCED_FILTER",
      "SETTINGS_GUIDE",
    ],
  },
];

export const DEFAULT_PRICING_PLANS: ActivationPricingPlan[] = [
  {
    id: "plan-30d",
    name: "Paket Bulanan (1 Bulan)",
    durationType: "timed",
    durationDays: 30,
    durationUnit: "months",
    durationValue: 1,
    basePrice: 150000,
    discountPercent: 20,
    promoLabel: "HEMAT 20%",
    description: "Akses penuh seluruh fitur pencatatan faktur, laporan, dan ekspor selama 1 bulan.",
    isPopular: false,
    isActive: true,
  },
  {
    id: "plan-365d",
    name: "Paket Tahunan (1 Tahun)",
    durationType: "timed",
    durationDays: 365,
    durationUnit: "years",
    durationValue: 1,
    basePrice: 1200000,
    discountPercent: 25,
    promoLabel: "PALING HEMAT",
    description: "Langganan penuh selama 1 tahun penuh dengan perlindungan sinkronisasi cloud.",
    isPopular: true,
    isActive: true,
  },
  {
    id: "plan-lifetime",
    name: "Paket Permanen (Seumur Hidup)",
    durationType: "lifetime",
    durationDays: 0,
    durationUnit: "days",
    durationValue: 0,
    basePrice: 2500000,
    discountPercent: 20,
    promoLabel: "SEKALI BAYAR",
    description: "Aktivasi permanen tanpa batas waktu langganan bulanan atau tahunan.",
    isPopular: false,
    isActive: true,
  },
];

export const DEFAULT_GLOBAL_PROMO: GlobalPromoConfig = {
  active: false,
  title: "Promo Spesial Pengguna Baru",
  badge: "DISKON EKSTRA 10%",
  discountPercent: 10,
  endDate: "",
  note: "Berlaku untuk pembelian kode aktivasi langsung melalui WhatsApp atau Email Developer.",
};

export const DEFAULT_DEVELOPER_CONTACT = {
  displayName: "Denuda (Developer)",
  email: "dnurulhuda78@gmail.com",
  whatsapp: "",
  paymentNote:
    "Hubungi developer melalui WhatsApp atau Email resmi di atas dengan menyebutkan nama usaha dan paket yang dipilih untuk memperoleh kode aktivasi.",
};

export const DEFAULT_DEVELOPER_LICENSE_CONFIG: DeveloperLicenseConfig = {
  lockMode: "none",
  lockedFeatures: [],
  lockMessage:
    "Akses fitur saat ini dikunci atau masa aktif aplikasi telah berakhir. Silakan masukkan kode aktivasi resmi atau hubungi Developer untuk aktivasi kembali.",
  licenseStatus: {
    isLifetime: true,
    expiresAt: null,
    activatedAt: null,
    lastActivatedCode: null,
    planLabel: "Lisensi Aktif",
    durationDays: null,
  },
  pricingPlans: DEFAULT_PRICING_PLANS,
  globalPromo: DEFAULT_GLOBAL_PROMO,
  developerContact: DEFAULT_DEVELOPER_CONTACT,
  autoFulfillOrders: false,
  customPinHash: null,
  updatedAt: new Date(0).toISOString(),
};

export function isGlobalPromoCurrentlyActive(
  globalPromo: GlobalPromoConfig,
  nowMs: number = Date.now()
): boolean {
  if (!globalPromo.active || globalPromo.discountPercent <= 0) return false;
  if (!globalPromo.endDate.trim()) return true;
  const end = new Date(`${globalPromo.endDate.trim()}T23:59:59`);
  if (Number.isNaN(end.getTime())) return true;
  return nowMs <= end.getTime();
}

export interface ComputedPlanPricing {
  basePrice: number;
  planDiscountPercent: number;
  planDiscountAmount: number;
  afterPlanDiscount: number;
  promoDiscountPercent: number;
  promoDiscountAmount: number;
  finalPrice: number;
  totalSavings: number;
  effectiveDiscountPercent: number;
  isPromoApplied: boolean;
}

export function calculatePlanPricing(
  plan: Pick<ActivationPricingPlan, "basePrice" | "discountPercent">,
  globalPromo: GlobalPromoConfig,
  nowMs: number = Date.now()
): ComputedPlanPricing {
  const basePrice = Math.max(0, Math.round(Number(plan.basePrice) || 0));
  const planDisc = Math.min(100, Math.max(0, Number(plan.discountPercent) || 0));
  const afterPlanDiscount = Math.round(basePrice * (1 - planDisc / 100));
  const planDiscountAmount = Math.max(0, basePrice - afterPlanDiscount);

  const promoActive = isGlobalPromoCurrentlyActive(globalPromo, nowMs);
  const promoDisc = promoActive
    ? Math.min(100, Math.max(0, Number(globalPromo.discountPercent) || 0))
    : 0;
  const finalPrice = Math.round(afterPlanDiscount * (1 - promoDisc / 100));
  const promoDiscountAmount = Math.max(0, afterPlanDiscount - finalPrice);
  const totalSavings = Math.max(0, basePrice - finalPrice);
  const effectiveDiscountPercent =
    basePrice > 0 ? Math.round((totalSavings / basePrice) * 100) : 0;

  return {
    basePrice,
    planDiscountPercent: planDisc,
    planDiscountAmount,
    afterPlanDiscount,
    promoDiscountPercent: promoDisc,
    promoDiscountAmount,
    finalPrice,
    totalSavings,
    effectiveDiscountPercent,
    isPromoApplied: promoActive && promoDisc > 0,
  };
}

export function durationToMs(value: number, unit: DurationUnit = "days"): number {
  const safeVal = Math.max(1, Math.round(Number(value) || 1));
  const DAY_MS = 24 * 60 * 60 * 1000;
  switch (unit) {
    case "seconds":
      return safeVal * 1000;
    case "minutes":
      return safeVal * 60 * 1000;
    case "hours":
      return safeVal * 60 * 60 * 1000;
    case "weeks":
      return safeVal * 7 * DAY_MS;
    case "months":
      return safeVal * 30 * DAY_MS;
    case "years":
      return safeVal * 365 * DAY_MS;
    case "days":
    default:
      return safeVal * DAY_MS;
  }
}

export function calculateDurationDaysApprox(
  durationType: "timed" | "lifetime",
  value: number,
  unit: DurationUnit = "days"
): number {
  if (durationType === "lifetime") return 0;
  const safeVal = Math.max(1, Math.round(Number(value) || 1));
  const days =
    unit === "days"
      ? safeVal
      : Math.round((durationToMs(safeVal, unit) / 86400000) * 10000) / 10000;
  return Math.min(36500, Math.max(0, days));
}

export function durationUnitLabel(unit: DurationUnit = "days"): string {
  switch (unit) {
    case "seconds":
      return "Detik";
    case "minutes":
      return "Menit";
    case "hours":
      return "Jam";
    case "weeks":
      return "Minggu";
    case "months":
      return "Bulan";
    case "years":
      return "Tahun";
    case "days":
    default:
      return "Hari";
  }
}

export function formatPackageCategoryBadge(
  durationType: "timed" | "lifetime",
  unit?: DurationUnit | null
): string {
  if (durationType === "lifetime") return "Permanen";
  switch (unit) {
    case "seconds":
      return "Per Detik";
    case "minutes":
      return "Per Menit";
    case "hours":
      return "Per Jam";
    case "weeks":
      return "Mingguan";
    case "months":
      return "Bulanan";
    case "years":
      return "Tahunan";
    case "days":
    default:
      return "Harian";
  }
}

export function formatDurationLabel(
  durationType: "timed" | "lifetime",
  value?: number | null,
  unit?: DurationUnit | null,
  fallbackDays?: number | null
): string {
  if (durationType === "lifetime") {
    return "Permanen (Seumur Hidup)";
  }
  const effectiveUnit: DurationUnit = unit || "days";
  const effectiveValue =
    typeof value === "number" && value > 0
      ? Math.round(value)
      : Math.max(1, Math.round(Number(fallbackDays) || 30));
  return `${effectiveValue} ${durationUnitLabel(effectiveUnit)}`;
}

export interface RemainingValidityInfo {
  isExpired: boolean;
  isLifetime: boolean;
  isExpiringSoon: boolean;
  statusLabel: string;
  compactBadgeLabel: string;
  detailLabel: string;
  expiryFormatted: string;
  daysLeft: number | null;
  hoursLeft: number | null;
  tone: "emerald" | "amber" | "rose";
}

export function formatIndonesianDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatRemainingValidity(
  license: LicenseStatus,
  nowMs: number = Date.now()
): RemainingValidityInfo {
  if (license.isLifetime) {
    return {
      isExpired: false,
      isLifetime: true,
      isExpiringSoon: false,
      statusLabel: "Aktif Permanen",
      compactBadgeLabel: "Permanen",
      detailLabel: "Berlaku seumur hidup tanpa batas waktu",
      expiryFormatted: "Selamanya (Permanen)",
      daysLeft: null,
      hoursLeft: null,
      tone: "emerald",
    };
  }

  if (!license.expiresAt) {
    return {
      isExpired: true,
      isLifetime: false,
      isExpiringSoon: false,
      statusLabel: "Tidak Aktif",
      compactBadgeLabel: "Terkunci",
      detailLabel: "Masa aktif belum ditetapkan, telah berakhir, atau dibatalkan",
      expiryFormatted: "Tidak aktif",
      daysLeft: 0,
      hoursLeft: 0,
      tone: "rose",
    };
  }

  const expiryMs = new Date(license.expiresAt).getTime();
  if (Number.isNaN(expiryMs)) {
    return {
      isExpired: true,
      isLifetime: false,
      isExpiringSoon: false,
      statusLabel: "Kadaluarsa",
      compactBadgeLabel: "Expired",
      detailLabel: "Tanggal masa aktif tidak valid",
      expiryFormatted: "-",
      daysLeft: 0,
      hoursLeft: 0,
      tone: "rose",
    };
  }

  const diffMs = expiryMs - nowMs;
  const expiryFormatted = formatIndonesianDateTime(license.expiresAt);

  if (diffMs <= 0) {
    return {
      isExpired: true,
      isLifetime: false,
      isExpiringSoon: false,
      statusLabel: "Masa Aktif Berakhir",
      compactBadgeLabel: "Expired",
      detailLabel: `Berakhir pada ${expiryFormatted}`,
      expiryFormatted,
      daysLeft: 0,
      hoursLeft: 0,
      tone: "rose",
    };
  }

  const totalSeconds = Math.ceil(diffMs / 1000);
  const daysLeft = Math.floor(totalSeconds / 86400);
  const hoursLeft = Math.floor((totalSeconds % 86400) / 3600);
  const minsLeft = Math.floor((totalSeconds % 3600) / 60);
  const secsLeft = totalSeconds % 60;

  const isExpiringSoon = daysLeft < 7;

  let statusLabel: string;
  let compactBadgeLabel: string;
  let countdownText: string;

  if (daysLeft >= 1) {
    statusLabel = isExpiringSoon ? `Sisa ${daysLeft}h ${hoursLeft}j` : `Aktif (${daysLeft} Hari)`;
    compactBadgeLabel = `${daysLeft}h`;
    countdownText = `${daysLeft} hari ${hoursLeft} jam ${minsLeft} menit lagi`;
  } else if (hoursLeft >= 1) {
    statusLabel = `Sisa ${hoursLeft}j ${minsLeft}m`;
    compactBadgeLabel = `${hoursLeft}j ${minsLeft}m`;
    countdownText = `${hoursLeft} jam ${minsLeft} menit ${secsLeft} detik lagi`;
  } else if (minsLeft >= 1) {
    statusLabel = `Sisa ${minsLeft}m ${secsLeft}d`;
    compactBadgeLabel = `${minsLeft}m ${secsLeft}d`;
    countdownText = `${minsLeft} menit ${secsLeft} detik lagi`;
  } else {
    statusLabel = `Sisa ${secsLeft} Detik`;
    compactBadgeLabel = `${secsLeft}d`;
    countdownText = `${secsLeft} detik lagi`;
  }

  return {
    isExpired: false,
    isLifetime: false,
    isExpiringSoon,
    statusLabel,
    compactBadgeLabel,
    detailLabel: `Sisa ${countdownText} · s/d ${expiryFormatted}`,
    expiryFormatted,
    daysLeft,
    hoursLeft,
    tone: isExpiringSoon ? "amber" : "emerald",
  };
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith("8")) {
    return `62${digits}`;
  }
  return digits;
}

export function buildWhatsAppPurchaseUrl(whatsapp: string, message: string): string | null {
  const normalized = normalizeWhatsAppNumber(whatsapp);
  if (!normalized || normalized.length < 8) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildEmailPurchaseUrl(
  email: string,
  subject: string,
  body: string
): string | null {
  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes("@")) return null;
  return `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}
