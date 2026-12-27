export interface Payment {
  id: string;
  date: string;
  amount: number;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  exportSeparateSheet?: boolean;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  customerName: string;
  date: string;
  dueDate: string;
  totalAmount: number;
  payments: Payment[];
  status: "UNPAID" | "PARTIAL" | "PAID";
}

export interface CompanyProfile {
  name: string;
  tagline: string;
  phone?: string;
  email?: string;
  address?: string;
  npwp?: string;
  ownerName?: string;
  iconUrl?: string;
}

export interface AppData {
  invoices: Invoice[];
  customers: Customer[];
  companyProfile?: CompanyProfile;
}

export type ViewState =
  | "DASHBOARD"
  | "INVOICE_HISTORY"
  | "BULK_INPUT_INVOICE"
  | "REPORTS"
  | "CUSTOMERS"
  | "INACTIVE_CUSTOMERS"
  | "SETTINGS"
  | "PAYMENT_HISTORY"
  | "ACTIVITY_LOG";

export type NavbarThemeId =
  | "modern-light"
  | "midnight-dark"
  | "deep-navy"
  | "emerald-luxury"
  | "royal-purple"
  | "sunset-crimson"
  | "graphite-dark"
  | "soft-pastel";

export type NavbarLayoutMode = "sidebar" | "topbar";
export type NavbarButtonShape = "rounded-lg" | "rounded-full" | "rounded-md";
export type PageTransitionStyleId =
  | "precision-3d"
  | "directional-glide"
  | "desk-tilt-3d"
  | "editorial-veil"
  | "executive-fade";

export interface NavbarSettings {
  theme: NavbarThemeId;
  layout: NavbarLayoutMode;
  isMinimized: boolean;
  buttonShape: NavbarButtonShape;
  pageTransition?: PageTransitionStyleId;
  fontId?: string;
  updatedAt?: string;
}

export type ClockStyleId =
  | "classic-3d"
  | "flip-clock"
  | "analog-hybrid"
  | "retro-lcd"
  | "calendar-desk"
  | "glass-prism"
  | "orbit-ring"
  | "editorial-serif";

export interface ClockSettings {
  style: ClockStyleId;
  format24h: boolean;
  showSeconds: boolean;
  showClock: boolean;
}

export type TransactionNotificationType =
  | "INVOICE_CREATED"
  | "INVOICE_BULK_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_DELETED"
  | "PAYMENT_ADDED"
  | "PAYMENT_BULK_ADDED"
  | "PAYMENT_UPDATED"
  | "PAYMENT_DELETED";

export interface AppNotification {
  id: string;
  type: TransactionNotificationType;
  title: string;
  message: string;
  customerName?: string;
  invoiceNumber?: string;
  amount?: number;
  count?: number;
  statusNote?: string;
  createdAt: string;
  read: boolean;
  targetView?: ViewState;
}

export interface NotificationPreferences {
  deviceEnabled: boolean;
  toastEnabled: boolean;
  soundEnabled: boolean;
}

export type AppFeatureKey =
  // Dashboard
  | "DASHBOARD"
  | "DASHBOARD_KPI"
  | "DASHBOARD_CHART"
  // Input Faktur
  | "BULK_INPUT_INVOICE"
  | "BULK_INPUT_SAVE"
  | "BULK_INPUT_ADD_GROUP"
  | "BULK_INPUT_TERMIN"
  | "BULK_INPUT_EXCEL_IMPORT"
  // Riwayat Faktur
  | "INVOICE_HISTORY"
  | "INVOICE_SEARCH_FILTER"
  | "INVOICE_EDIT"
  | "INVOICE_DELETE"
  | "INVOICE_VIEW_PAYMENT_HISTORY"
  | "INVOICE_CUSTOMER_REKAP_TAB"
  // Riwayat Pembayaran
  | "PAYMENT_HISTORY"
  | "PAYMENT_SEARCH_FILTER"
  | "PAYMENT_EDIT"
  | "PAYMENT_DELETE"
  | "PAYMENT_CUSTOMER_REKAP_TAB"
  // Data Konsumen & Analitik
  | "CUSTOMERS"
  | "CUSTOMER_ADD"
  | "CUSTOMER_EDIT"
  | "CUSTOMER_DELETE"
  | "CUSTOMER_IMPORT_SYNC"
  | "CUSTOMER_ANALYTICS"
  // Laporan Jatuh Tempo & Pelunasan
  | "REPORTS"
  | "REPORTS_ADVANCED_FILTER"
  | "REPORT_SINGLE_PAY"
  | "REPORT_BULK_PAY"
  | "REPORT_IMPORT_PAYMENT"
  // Ekspor & Cetak Dokumen
  | "EXPORT_PRINT"
  | "EXPORT_EXCEL"
  | "EXPORT_PDF"
  | "EXPORT_TXT"
  // Pengaturan & Utilitas Sistem
  | "SETTINGS_APPEARANCE"
  | "SETTINGS_COMPANY_PROFILE"
  | "SETTINGS_THEME_LAYOUT"
  | "SETTINGS_CLOCK"
  | "SETTINGS_DATA"
  | "SETTINGS_BACKUP_JSON"
  | "SETTINGS_BACKUP_EXCEL"
  | "SETTINGS_RESET_DUE_DATES"
  | "SETTINGS_RESET_DATA"
  | "SETTINGS_GUIDE"
  | "SETTINGS_LOGIN_TOGGLE"
  | "SETTINGS_LOGIN_USERNAME"
  | "UTILITY_NOTIFICATIONS"
  | "UTILITY_PWA_INSTALL";

export type LockMode = "none" | "partial" | "all";
export type DurationUnit =
  | "seconds"
  | "minutes"
  | "hours"
  | "days"
  | "weeks"
  | "months"
  | "years";

export interface LicenseStatus {
  isLifetime: boolean;
  expiresAt: string | null;
  activatedAt: string | null;
  lastActivatedCode: string | null;
  planLabel: string | null;
  durationDays: number | null;
  durationUnit?: DurationUnit | null;
  durationValue?: number | null;
}

export interface ActivationPricingPlan {
  id: string;
  name: string;
  durationType: "timed" | "lifetime";
  durationDays: number;
  durationUnit?: DurationUnit;
  durationValue?: number;
  basePrice: number;
  discountPercent: number;
  promoLabel: string;
  description: string;
  isPopular: boolean;
  isActive: boolean;
}

export interface GlobalPromoConfig {
  active: boolean;
  title: string;
  badge: string;
  discountPercent: number;
  endDate: string;
  note: string;
}

export interface DeveloperContactConfig {
  displayName: string;
  email: string;
  whatsapp: string;
  paymentNote: string;
}

export interface DeveloperLicenseConfig {
  lockMode: LockMode;
  lockedFeatures: AppFeatureKey[];
  lockMessage: string;
  licenseStatus: LicenseStatus;
  pricingPlans: ActivationPricingPlan[];
  globalPromo: GlobalPromoConfig;
  developerContact: DeveloperContactConfig;
  autoFulfillOrders?: boolean;
  customPinHash: string | null;
  updatedAt: string;
}

export type ActivationCodeStatus = "UNUSED" | "USED" | "REVOKED";

export interface ActivationCodeRecord {
  id: string;
  code: string;
  durationType: "timed" | "lifetime";
  durationDays: number;
  durationUnit?: DurationUnit;
  durationValue?: number;
  planName: string;
  basePrice: number;
  discountPercent: number;
  finalPrice: number;
  promoNote: string;
  buyerNote: string;
  status: ActivationCodeStatus;
  createdAt: string;
  usedAt: string | null;
  activatedExpiresAt: string | null;
}

export type ActivationOrderStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ActivationOrder {
  id: string;
  orderNumber: string;
  planId: string;
  planName: string;
  durationType: "timed" | "lifetime";
  durationDays: number;
  durationUnit: DurationUnit;
  durationValue: number;
  basePrice: number;
  discountPercent: number;
  finalPrice: number;
  promoNote: string;
  buyerName: string;
  buyerWhatsapp: string;
  buyerEmail: string;
  paymentMethod: string;
  paymentNote: string;
  status: ActivationOrderStatus;
  issuedCode: string | null;
  adminNote: string;
  createdAt: string;
  processedAt: string | null;
}

export type AppAccountRole = "superuser" | "user";

export interface AppLoginAccount {
  id: string;
  username: string;
  displayName: string;
  roleLabel: string;
  role: AppAccountRole;
  permissions: AppFeatureKey[];
  passwordHash: string;
  passwordSalt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedAppUser {
  id: string;
  username: string;
  displayName: string;
  roleLabel: string;
  role: AppAccountRole;
  permissions: AppFeatureKey[];
}

export interface AppAuthConfig {
  enabled: boolean;
  username: string;
  passwordHash: string | null;
  passwordSalt: string | null;
  accounts: AppLoginAccount[];
  idleTimeoutMinutes?: number;
  idleTimeoutSeconds?: number;
  updatedAt: string;
}

export type ActivityLogCategory =
  | "AUTH"
  | "INVOICE"
  | "PAYMENT"
  | "CUSTOMER"
  | "ACCOUNT"
  | "SETTINGS"
  | "DATA"
  | "REPORT";

export interface ActivityLogEntry {
  id: string;
  category: ActivityLogCategory;
  action: string;
  title: string;
  description: string;
  actorUsername: string;
  actorDisplayName: string;
  actorRole: AppAccountRole | "guest";
  targetId: string;
  createdAt: string;
}

export type DatabaseProvider = "firebase" | "supabase";

export interface DatabaseEngineConfig {
  activeProvider: DatabaseProvider;
  updatedAt: string;
  updatedBy: string;
}

export interface DatasetCounts {
  invoices: number;
  customers: number;
  authAccounts: number;
  activationCodes: number;
  activationOrders: number;
  activityLogs: number;
}

export interface SupabaseTableCheck {
  name: string;
  label: string;
  exists: boolean;
  rowCount: number | null;
  error?: string;
}

export interface FirebaseResourceCheck {
  path: string;
  name: string;
  kind: "document" | "collection";
  label: string;
  exists: boolean;
  count: number | null;
  error?: string;
}

export interface DatabaseStatusSummary {
  activeProvider: DatabaseProvider;
  updatedAt: string;
  updatedBy: string;
  checkedAt: string;
  firebaseConnected: boolean;
  firebaseError?: string;
  firebaseReady: boolean;
  firebaseChecks: FirebaseResourceCheck[];
  supabaseConfigured: boolean;
  supabaseConnected: boolean;
  supabaseError?: string;
  pgDirectConfigured: boolean;
  supabaseProjectHost: string;
  schemaReady: boolean;
  missingTables: string[];
  tableChecks: SupabaseTableCheck[];
  firebaseCounts: DatasetCounts | null;
  supabaseCounts: DatasetCounts | null;
}

export type MigrationDirection = "firebase-to-supabase" | "supabase-to-firebase";
export type MigrationMode = "replace" | "merge";

export interface MigrationScopes {
  appData: boolean;
  appAuth: boolean;
  licensing: boolean;
  activityLogs: boolean;
}

export interface MigrationResult {
  ok: boolean;
  direction: MigrationDirection;
  mode: MigrationMode;
  migrated: {
    invoices: number;
    customers: number;
    authAccounts: number;
    activationCodes: number;
    activationOrders: number;
    activityLogs: number;
    developerLicenseSynced: boolean;
  };
  warnings: string[];
  completedAt: string;
}

export type ErrorLogSource =
  | "CLIENT_RUNTIME"
  | "PROMISE_REJECTION"
  | "REACT_BOUNDARY"
  | "CONSOLE_ERROR"
  | "FIREBASE"
  | "NETWORK_API"
  | "SERVER_API"
  | "MANUAL";

export type ErrorLogSeverity = "CRITICAL" | "ERROR" | "WARNING";
export type ErrorLogStatus = "OPEN" | "RESOLVED";

export interface ErrorLogEntry {
  id: string;
  source: ErrorLogSource;
  severity: ErrorLogSeverity;
  status: ErrorLogStatus;
  errorName: string;
  message: string;
  stackTrace: string;
  componentStack: string;
  pageUrl: string;
  routeView: string;
  databaseProvider: DatabaseProvider;
  actorUsername: string;
  actorRole: string;
  userAgent: string;
  viewport: string;
  extraData: string;
  breadcrumbs: string;
  troubleshootingHint: string;
  fingerprint: string;
  occurrenceCount: number;
  developerNote: string;
  resolvedAt: string | null;
  createdAt: string;
  lastOccurredAt: string;
}

export type SecuritySeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
export type SecurityFindingStatus = "VULNERABLE" | "WARNING" | "SECURE";
export type SecurityDomain =
  | "AUTH"
  | "DATABASE"
  | "API_TRANSPORT"
  | "CLIENT_INPUT"
  | "HEADERS_INFRA"
  | "DEPENDENCIES";
export type SecurityAuditQuickAction =
  | "dev-pin"
  | "dev-errors"
  | "app-security"
  | "database-settings"
  | "none";

export interface SecurityAuditFinding {
  id: string;
  title: string;
  domain: SecurityDomain;
  domainLabel: string;
  severity: SecuritySeverity;
  status: SecurityFindingStatus;
  location: string;
  summary: string;
  detailAnalysis: string;
  riskImpact: string;
  evidence: string;
  remediationSteps: string[];
  snippetLabel?: string;
  snippetCode?: string;
  quickAction?: SecurityAuditQuickAction;
  quickActionLabel?: string;
}

export interface SecurityAuditReport {
  scannedAt: string;
  overallScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  activeProvider: DatabaseProvider;
  environment: {
    nodeEnv: string;
    sessionSecretConfigured: boolean;
    trustProxyEnabled: boolean;
    supabaseConfigured: boolean;
    supabasePgConfigured: boolean;
    firebaseProjectId: string;
  };
  counts: {
    total: number;
    vulnerable: number;
    warning: number;
    secure: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  findings: SecurityAuditFinding[];
}

export interface CustomerPurchaseInvoiceSummary {
  invoiceKey: string;
  invoiceNumber: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  itemCount: number;
  qty: number;
  amount: number;
}

export interface CustomerPurchaseProductStat {
  key: string;
  code: string;
  name: string;
  unit: string;
  qty: number;
  amount: number;
  orderCount: number;
}

export interface CustomerPurchaseSummary {
  key: string; // normalized lowercase trimmed customer name
  name: string; // display name
  firstOrderDate: string; // YYYY-MM-DD
  lastOrderDate: string; // YYYY-MM-DD
  totalInvoices: number;
  totalItems: number;
  totalQty: number;
  totalAmount: number;
  avgOrderValue: number;
  avgOrderIntervalDays: number | null;
  monthlyTotals: Record<string, { orders: number; amount: number }>;
  topProducts: CustomerPurchaseProductStat[];
  invoices: CustomerPurchaseInvoiceSummary[];
}

export interface PurchaseReportUploadLog {
  id: string;
  fileName: string;
  sheetName: string;
  uploadedAt: string;
  mode: "replace" | "merge";
  rowCount: number;
  invoiceCount: number;
  customerCount: number;
  minDate: string;
  maxDate: string;
}

export interface InactiveCustomerDataset {
  version: number;
  updatedAt: string;
  minDate: string;
  maxDate: string;
  totalRows: number;
  totalInvoices: number;
  totalAmount: number;
  uploads: PurchaseReportUploadLog[];
  customers: CustomerPurchaseSummary[];
}

export type CustomerFollowUpStatus =
  | "NONE"
  | "CONTACTED"
  | "WAITING_REPLY"
  | "PROMISED_ORDER"
  | "LOST";

export interface CustomerFollowUpRecord {
  status: CustomerFollowUpStatus;
  note: string;
  phoneOverride?: string;
  updatedAt: string;
}


