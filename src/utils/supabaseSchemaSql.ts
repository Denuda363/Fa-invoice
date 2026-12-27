export const REQUIRED_SUPABASE_TABLES = [
  "app_data",
  "app_config",
  "activation_codes",
  "activation_orders",
  "activity_logs",
] as const;

export type RequiredSupabaseTableName = (typeof REQUIRED_SUPABASE_TABLES)[number];

export interface SupabaseTableSpec {
  name: RequiredSupabaseTableName;
  label: string;
  description: string;
  ddl: string;
}

export const SUPABASE_TABLE_SPECS: SupabaseTableSpec[] = [
  {
    name: "app_data",
    label: "Data Usaha (app_data)",
    description: "Menyimpan faktur, pembayaran, data konsumen, dan profil perusahaan.",
    ddl: `CREATE TABLE IF NOT EXISTS public.app_data (
  id TEXT PRIMARY KEY DEFAULT 'main',
  invoices JSONB NOT NULL DEFAULT '[]'::jsonb,
  customers JSONB NOT NULL DEFAULT '[]'::jsonb,
  company_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_data ENABLE ROW LEVEL SECURITY;`,
  },
  {
    name: "app_config",
    label: "Konfigurasi Sistem (app_config)",
    description: "Menyimpan engine database, pengaturan login & akun pengguna, serta konfigurasi lisensi.",
    ddl: `CREATE TABLE IF NOT EXISTS public.app_config (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;`,
  },
  {
    name: "activation_codes",
    label: "Kode Aktivasi (activation_codes)",
    description: "Menyimpan daftar kode lisensi aplikasi beserta status pemakaiannya.",
    ddl: `CREATE TABLE IF NOT EXISTS public.activation_codes (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  duration_type TEXT NOT NULL CHECK (duration_type IN ('timed', 'lifetime')),
  duration_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_unit TEXT,
  duration_value DOUBLE PRECISION,
  plan_name TEXT NOT NULL DEFAULT '',
  base_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  final_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  promo_note TEXT NOT NULL DEFAULT '',
  buyer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'UNUSED' CHECK (status IN ('UNUSED', 'USED', 'REVOKED')),
  created_at TEXT NOT NULL,
  used_at TEXT,
  activated_expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_activation_codes_created_at
  ON public.activation_codes (created_at DESC);

ALTER TABLE public.activation_codes ENABLE ROW LEVEL SECURITY;`,
  },
  {
    name: "activation_orders",
    label: "Pesanan Aktivasi (activation_orders)",
    description: "Menyimpan antrean pesanan paket aktivasi dan status persetujuannya.",
    ddl: `CREATE TABLE IF NOT EXISTS public.activation_orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  duration_type TEXT NOT NULL CHECK (duration_type IN ('timed', 'lifetime')),
  duration_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_unit TEXT NOT NULL,
  duration_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  base_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  final_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  promo_note TEXT NOT NULL DEFAULT '',
  buyer_name TEXT NOT NULL,
  buyer_whatsapp TEXT NOT NULL DEFAULT '',
  buyer_email TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL,
  payment_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  issued_code TEXT,
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_activation_orders_created_at
  ON public.activation_orders (created_at DESC);

ALTER TABLE public.activation_orders ENABLE ROW LEVEL SECURITY;`,
  },
  {
    name: "activity_logs",
    label: "Log Aktivitas (activity_logs)",
    description: "Menyimpan seluruh catatan audit aktivitas pengguna dan transfer file.",
    ddl: `CREATE TABLE IF NOT EXISTS public.activity_logs (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('AUTH', 'INVOICE', 'PAYMENT', 'CUSTOMER', 'ACCOUNT', 'SETTINGS', 'DATA', 'REPORT')),
  action TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  actor_username TEXT NOT NULL,
  actor_display_name TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL CHECK (actor_role IN ('superuser', 'user', 'guest')),
  target_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at
  ON public.activity_logs (created_at DESC);

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;`,
  },
];

export function buildSupabaseTablesSql(tableNames?: readonly string[]): string {
  const filterSet =
    tableNames && tableNames.length > 0 ? new Set(tableNames) : null;
  const specs = filterSet
    ? SUPABASE_TABLE_SPECS.filter((s) => filterSet.has(s.name))
    : SUPABASE_TABLE_SPECS;

  const selected = specs.length > 0 ? specs : SUPABASE_TABLE_SPECS;
  const scopeLabel =
    filterSet && selected.length < SUPABASE_TABLE_SPECS.length
      ? `Tabel Belum Tersedia (${selected.map((s) => s.name).join(", ")})`
      : "Seluruh 5 Tabel Utama";

  return `-- ============================================================================
-- Skema Database Supabase (PostgreSQL) — AF Faktur
-- Cakupan : ${scopeLabel}
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor jika inisialisasi manual
-- Backend server Express menggunakan SUPABASE_SERVICE_ROLE_KEY untuk akses RLS
-- ============================================================================

${selected.map((s) => `-- --- ${s.label} ---\n${s.ddl}`).join("\n\n")}
`;
}

export const SUPABASE_SCHEMA_SQL = buildSupabaseTablesSql();

export const SUPABASE_ERROR_LOGS_DDL = `-- --- Log Error & Bug Developer (error_logs) ---
CREATE TABLE IF NOT EXISTS public.error_logs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'ERROR', 'WARNING')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  error_name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  stack_trace TEXT NOT NULL DEFAULT '',
  component_stack TEXT NOT NULL DEFAULT '',
  page_url TEXT NOT NULL DEFAULT '',
  route_view TEXT NOT NULL DEFAULT '',
  database_provider TEXT NOT NULL DEFAULT 'firebase',
  actor_username TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  viewport TEXT NOT NULL DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '',
  breadcrumbs TEXT NOT NULL DEFAULT '',
  troubleshooting_hint TEXT NOT NULL DEFAULT '',
  fingerprint TEXT NOT NULL DEFAULT '',
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  developer_note TEXT NOT NULL DEFAULT '',
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  last_occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_error_logs_last_occurred_at
  ON public.error_logs (last_occurred_at DESC);

ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;
`;

