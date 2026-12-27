import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import {
  REQUIRED_SUPABASE_TABLES,
  SUPABASE_ERROR_LOGS_DDL,
  SUPABASE_SCHEMA_SQL,
  SUPABASE_TABLE_SPECS,
  buildSupabaseTablesSql,
} from "./src/utils/supabaseSchemaSql.ts";
import {
  ALL_APP_FEATURE_KEYS,
  DEFAULT_DEVELOPER_LICENSE_CONFIG,
} from "./src/utils/licensePricing.ts";
import { buildServerSecurityAudit } from "./serverSecurityAudit.ts";
import type {
  ActivationCodeRecord,
  ActivationOrder,
  ActivityLogCategory,
  ActivityLogEntry,
  AppAuthConfig,
  AppData,
  DatabaseEngineConfig,
  DatabaseProvider,
  DeveloperLicenseConfig,
  DurationUnit,
  ErrorLogEntry,
  ErrorLogSeverity,
  ErrorLogSource,
  ErrorLogStatus,
  FirebaseResourceCheck,
  LicenseStatus,
  MigrationMode,
  MigrationResult,
  MigrationScopes,
  NavbarSettings,
  SupabaseTableCheck,
} from "./src/types.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET_CONFIGURED = Boolean(process.env.SESSION_SECRET?.trim());
const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const DEV_GATE_SALT = "af-faktur::denuda::dev-gate::v1";
const DEV_GATE_ITERATIONS = 50000;
const DEFAULT_DEV_PIN_HASH =
  "3e2d153f04eb46c51d10dd3ffa9ba1f53e11d652eb2600724616ce50a77c1d14";
const APP_AUTH_ITERATIONS = 50000;
const APP_AUTH_DOMAIN = "af-faktur::app-login::v1::";
const SAFE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const REDACTED_HASH_SENTINEL = "__SERVER_VERIFIED_HASH_REDACTED__";
const REDACTED_SALT_SENTINEL = "__SERVER_SALT__";
const REDACTED_DEV_PIN_MARKER = "__SERVER_PIN_CONFIGURED__";

interface FirebaseWebConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey?: string;
}

const firebaseConfig: FirebaseWebConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, "firebase-applet-config.json"), "utf-8")
);

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

// ============================================================================
// Crypto & Session Token Helpers
// ============================================================================

type SessionRole = "superuser" | "user" | "workspace" | "developer";

interface SessionPayload {
  sub: string;
  username: string;
  role: SessionRole;
  iat: number;
  exp: number;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  try {
    const bufA = Buffer.from(cleanA, "utf8");
    const bufB = Buffer.from(cleanB, "utf8");
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function hashPbkdf2Sha256(secret: string, salt: string, iterations: number): string {
  return crypto.pbkdf2Sync(secret, salt, iterations, 32, "sha256").toString("hex");
}

function signSessionToken(payload: Omit<SessionPayload, "iat" | "exp">): string {
  const now = Date.now();
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(req: Request): SessionPayload | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string" || !header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice(7).trim();
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");

  try {
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    if (
      parsed.role !== "superuser" &&
      parsed.role !== "user" &&
      parsed.role !== "workspace" &&
      parsed.role !== "developer"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function generateActivationCodeServer(prefix = "AF"): string {
  const cleanPrefix =
    prefix
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6) || "AF";
  const pick = (n: number) => {
    const bytes = crypto.randomBytes(n);
    let out = "";
    for (let i = 0; i < n; i++) {
      out += SAFE_CODE_ALPHABET[bytes[i] % SAFE_CODE_ALPHABET.length];
    }
    return out;
  };
  return `${cleanPrefix}-${pick(4)}-${pick(4)}-${pick(4)}`;
}

// ============================================================================
// Duration & License Helpers (mirrored cleanly on server)
// ============================================================================

function durationToMsServer(value: number, unit: DurationUnit): number {
  const v = Math.max(1, Math.round(value || 1));
  switch (unit) {
    case "seconds":
      return v * 1000;
    case "minutes":
      return v * 60 * 1000;
    case "hours":
      return v * 60 * 60 * 1000;
    case "days":
      return v * 24 * 60 * 60 * 1000;
    case "weeks":
      return v * 7 * 24 * 60 * 60 * 1000;
    case "months":
      return v * 30 * 24 * 60 * 60 * 1000;
    case "years":
      return v * 365 * 24 * 60 * 60 * 1000;
    default:
      return v * 24 * 60 * 60 * 1000;
  }
}

function calculateDurationDaysApproxServer(
  durationType: "timed" | "lifetime",
  value: number,
  unit: DurationUnit
): number {
  if (durationType === "lifetime") return 0;
  const ms = durationToMsServer(value, unit);
  return Math.round((ms / 86400000) * 10000) / 10000;
}

function formatDurationLabelServer(
  durationType: "timed" | "lifetime",
  value?: number | null,
  unit?: DurationUnit | null,
  fallbackDays?: number | null
): string {
  if (durationType === "lifetime") return "Permanen (Selamanya)";
  const v = typeof value === "number" && value > 0 ? Math.round(value) : Math.max(1, Math.round(fallbackDays || 30));
  const u = unit || "days";
  const labels: Record<DurationUnit, string> = {
    seconds: "Detik",
    minutes: "Menit",
    hours: "Jam",
    days: "Hari",
    weeks: "Minggu",
    months: "Bulan",
    years: "Tahun",
  };
  return `${v} ${labels[u] || "Hari"}`;
}

// ============================================================================
// Firestore REST API Helpers (no firebase-admin required)
// ============================================================================

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === "boolean") {
    return { booleanValue: val };
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { integerValue: "0" };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === "string") {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return null;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("stringValue" in val) return val.stringValue;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map((item) => fromFirestoreValue(item));
  }
  if ("mapValue" in val) {
    return fromFirestoreFields(val.mapValue.fields || {});
  }
  return null;
}

function fromFirestoreFields<T = Record<string, unknown>>(
  fields: Record<string, FirestoreValue> | undefined
): T {
  const out: Record<string, unknown> = {};
  if (!fields) return out as T;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

async function firestoreGetDoc<T = Record<string, unknown>>(
  collectionPath: string,
  docId: string
): Promise<T | null> {
  const url = `${FIRESTORE_BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore GET ${collectionPath}/${docId} failed (${res.status}): ${txt}`);
  }
  const json = (await res.json()) as { fields?: Record<string, FirestoreValue> };
  return fromFirestoreFields<T>(json.fields);
}

async function firestoreSetDoc(
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>
): Promise<void> {
  const url = `${FIRESTORE_BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore SET ${collectionPath}/${docId} failed (${res.status}): ${txt}`);
  }
}

async function firestoreDeleteDoc(collectionPath: string, docId: string): Promise<void> {
  const url = `${FIRESTORE_BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, { method: "DELETE" });
  if (res.status === 404) return;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore DELETE ${collectionPath}/${docId} failed (${res.status}): ${txt}`);
  }
}

async function firestoreListCollection<T = Record<string, unknown>>(
  collectionPath: string
): Promise<{ id: string; data: T }[]> {
  const results: { id: string; data: T }[] = [];
  const PAGE_SIZE = 500;
  let lastDocName: string | undefined;
  const queryUrl = `${FIRESTORE_BASE_URL}:runQuery${
    firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : ""
  }`;

  while (true) {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionPath }],
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: PAGE_SIZE,
    };
    if (lastDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: lastDocName }],
        before: false,
      };
    }

    const res = await fetch(queryUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery }),
    });
    if (res.status === 404) break;
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Firestore LIST ${collectionPath} failed (${res.status}): ${txt}`);
    }
    const rows = (await res.json()) as {
      document?: { name: string; fields?: Record<string, FirestoreValue> };
      readTime?: string;
    }[];

    let batchCount = 0;
    let currentLastName: string | undefined;
    for (const row of rows) {
      if (!row.document?.name) continue;
      batchCount += 1;
      currentLastName = row.document.name;
      const id = row.document.name.split("/").pop() || "";
      results.push({ id, data: fromFirestoreFields<T>(row.document.fields) });
    }

    if (batchCount < PAGE_SIZE || !currentLastName || currentLastName === lastDocName) {
      break;
    }
    lastDocName = currentLastName;
  }

  return results;
}

// ============================================================================
// Supabase Client & PostgreSQL Helpers
// ============================================================================

async function firestoreCheckDocExists(
  collectionPath: string,
  docId: string
): Promise<{ exists: boolean; fields?: Record<string, FirestoreValue>; error?: string }> {
  try {
    const url = `${FIRESTORE_BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}`;
    const res = await fetch(url);
    if (res.status === 404) {
      return { exists: false };
    }
    if (!res.ok) {
      const txt = await res.text();
      return {
        exists: false,
        error: `HTTP ${res.status}: ${txt.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    return { exists: true, fields: json.fields };
  } catch (err) {
    return {
      exists: false,
      error: err instanceof Error ? err.message : "Gagal terhubung ke Firestore",
    };
  }
}

async function firestoreCheckCollectionStatus(
  collectionPath: string
): Promise<{ connected: boolean; count: number | null; error?: string }> {
  try {
    const docs = await firestoreListCollection(collectionPath);
    return { connected: true, count: docs.length };
  } catch (err) {
    return {
      connected: false,
      count: null,
      error: err instanceof Error ? err.message : `Gagal memeriksa koleksi ${collectionPath}`,
    };
  }
}

function getSupabaseEnvConfig() {
  const url = (process.env.SUPABASE_URL || "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || "").trim();
  const explicitDbUrl = (process.env.SUPABASE_DB_URL || "").trim();
  const dbPassword = (process.env.SUPABASE_DB_PASSWORD || "").trim();
  let projectHost = "";
  if (url) {
    try {
      projectHost = new URL(url).host;
    } catch {
      projectHost = "";
    }
  }
  let dbUrl = explicitDbUrl;
  if (!dbUrl && projectHost && dbPassword) {
    const projectRef = projectHost.split(".")[0];
    if (projectRef) {
      dbUrl = `postgresql://postgres:${encodeURIComponent(dbPassword)}@db.${projectRef}.supabase.co:5432/postgres`;
    }
  }
  return {
    url,
    serviceRoleKey,
    anonKey,
    dbUrl,
    projectHost,
    isConfigured: Boolean(url && serviceRoleKey),
    hasDbUrl: Boolean(dbUrl),
  };
}

let cachedSupabaseKey = "";
let cachedSupabaseClient: SupabaseClient | null = null;

function getSupabaseAdmin(): SupabaseClient | null {
  const cfg = getSupabaseEnvConfig();
  if (!cfg.isConfigured) return null;
  const cacheKey = `${cfg.url}::${cfg.serviceRoleKey.slice(-12)}`;
  if (!cachedSupabaseClient || cachedSupabaseKey !== cacheKey) {
    cachedSupabaseClient = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedSupabaseKey = cacheKey;
  }
  return cachedSupabaseClient;
}

function isMissingTableError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("pgrst205") ||
    lower.includes("42p01") ||
    lower.includes("does not exist") ||
    lower.includes("schema cache") ||
    lower.includes("could not find the table")
  );
}

async function checkSupabaseSchemaTables(client: SupabaseClient | null): Promise<{
  supabaseConnected: boolean;
  supabaseError?: string;
  schemaReady: boolean;
  missingTables: string[];
  tableChecks: SupabaseTableCheck[];
}> {
  if (!client) {
    return {
      supabaseConnected: false,
      supabaseError: "Kredensial Supabase (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY) belum disetel.",
      schemaReady: false,
      missingTables: [...REQUIRED_SUPABASE_TABLES],
      tableChecks: SUPABASE_TABLE_SPECS.map((spec) => ({
        name: spec.name,
        label: spec.label,
        exists: false,
        rowCount: null,
        error: "Supabase belum dikonfigurasi",
      })),
    };
  }

  const checks: SupabaseTableCheck[] = await Promise.all(
    SUPABASE_TABLE_SPECS.map(async (spec) => {
      try {
        const { count, error } = await client
          .from(spec.name)
          .select("id", { count: "exact", head: true });
        if (!error) {
          return {
            name: spec.name,
            label: spec.label,
            exists: true,
            rowCount: typeof count === "number" ? count : 0,
          };
        }
        return {
          name: spec.name,
          label: spec.label,
          exists: false,
          rowCount: null,
          error: error.message,
        };
      } catch (err) {
        return {
          name: spec.name,
          label: spec.label,
          exists: false,
          rowCount: null,
          error: err instanceof Error ? err.message : "Gagal memeriksa tabel",
        };
      }
    })
  );

  const anyExists = checks.some((c) => c.exists);
  const allMissingRelationErrors = checks.every(
    (c) => c.exists || isMissingTableError(c.error || "")
  );
  const firstHardError = checks.find(
    (c) => !c.exists && c.error && !isMissingTableError(c.error)
  )?.error;

  const supabaseConnected = anyExists || (allMissingRelationErrors && checks.length > 0);
  const missingTables = checks.filter((c) => !c.exists).map((c) => c.name);

  return {
    supabaseConnected,
    supabaseError: supabaseConnected ? undefined : firstHardError || "Gagal terhubung ke Supabase.",
    schemaReady: checks.every((c) => c.exists),
    missingTables,
    tableChecks: checks,
  };
}

async function checkFirebaseSchemaResources(): Promise<{
  firebaseConnected: boolean;
  firebaseError?: string;
  firebaseReady: boolean;
  firebaseChecks: FirebaseResourceCheck[];
}> {
  const [appDataDoc, engineDoc, authDoc, licenseDoc, codesCol, ordersCol, logsCol] =
    await Promise.all([
      firestoreCheckDocExists("appData", "main"),
      firestoreCheckDocExists("appConfig", "databaseEngine"),
      firestoreCheckDocExists("appConfig", "appAuth"),
      firestoreCheckDocExists("appConfig", "developerLicense"),
      firestoreCheckCollectionStatus("activationCodes"),
      firestoreCheckCollectionStatus("activationOrders"),
      firestoreCheckCollectionStatus("activityLogs"),
    ]);

  const appDataParsed = appDataDoc.fields
    ? fromFirestoreFields<AppData>(appDataDoc.fields)
    : null;
  const appDataCount = appDataParsed
    ? (Array.isArray(appDataParsed.invoices) ? appDataParsed.invoices.length : 0) +
      (Array.isArray(appDataParsed.customers) ? appDataParsed.customers.length : 0)
    : null;

  const authParsed = authDoc.fields
    ? fromFirestoreFields<AppAuthConfig>(authDoc.fields)
    : null;
  const authCount = authParsed
    ? Array.isArray(authParsed.accounts)
      ? authParsed.accounts.length
      : 0
    : null;

  const firebaseChecks: FirebaseResourceCheck[] = [
    {
      path: "appData/main",
      name: "appData/main",
      kind: "document",
      label: "Data Usaha (Faktur, Konsumen & Profil)",
      exists: appDataDoc.exists,
      count: appDataDoc.exists ? appDataCount : null,
      error: appDataDoc.error || (!appDataDoc.exists ? "Dokumen utama belum dibuat" : undefined),
    },
    {
      path: "appConfig/databaseEngine",
      name: "appConfig/databaseEngine",
      kind: "document",
      label: "Konfigurasi Engine Database",
      exists: engineDoc.exists,
      count: engineDoc.exists ? 1 : null,
      error: engineDoc.error || (!engineDoc.exists ? "Dokumen konfigurasi engine belum dibuat" : undefined),
    },
    {
      path: "appConfig/appAuth",
      name: "appConfig/appAuth",
      kind: "document",
      label: "Konfigurasi Login & Akun Pengguna",
      exists: authDoc.exists,
      count: authDoc.exists ? authCount : null,
      error: authDoc.error || (!authDoc.exists ? "Dokumen login & akun belum dibuat" : undefined),
    },
    {
      path: "appConfig/developerLicense",
      name: "appConfig/developerLicense",
      kind: "document",
      label: "Konfigurasi Lisensi & Harga Paket",
      exists: licenseDoc.exists,
      count: licenseDoc.exists ? 1 : null,
      error: licenseDoc.error || (!licenseDoc.exists ? "Dokumen lisensi belum dibuat" : undefined),
    },
    {
      path: "activationCodes",
      name: "activationCodes",
      kind: "collection",
      label: "Koleksi Kode Aktivasi",
      exists: codesCol.connected,
      count: codesCol.count,
      error: codesCol.error,
    },
    {
      path: "activationOrders",
      name: "activationOrders",
      kind: "collection",
      label: "Koleksi Pesanan Aktivasi",
      exists: ordersCol.connected,
      count: ordersCol.count,
      error: ordersCol.error,
    },
    {
      path: "activityLogs",
      name: "activityLogs",
      kind: "collection",
      label: "Koleksi Log Aktivitas Sistem",
      exists: logsCol.connected,
      count: logsCol.count,
      error: logsCol.error,
    },
  ];

  const firstErr = firebaseChecks.find(
    (c) => c.error && !c.error.includes("belum dibuat")
  )?.error;
  const firebaseConnected = !firstErr;
  const firebaseReady =
    firebaseConnected &&
    firebaseChecks
      .filter((c) => c.kind === "document")
      .every((c) => c.exists);

  return {
    firebaseConnected,
    firebaseError: firstErr,
    firebaseReady,
    firebaseChecks,
  };
}

// Mappers between camelCase TypeScript models and snake_case PostgreSQL rows
function mapCodeRowToRecord(row: Record<string, unknown>): ActivationCodeRecord {
  return {
    id: String(row.id || ""),
    code: String(row.code || ""),
    durationType: row.duration_type === "lifetime" ? "lifetime" : "timed",
    durationDays: Number(row.duration_days || 0),
    durationUnit: (row.duration_unit as DurationUnit) || "days",
    durationValue: row.duration_value !== null && row.duration_value !== undefined ? Number(row.duration_value) : undefined,
    planName: String(row.plan_name || ""),
    basePrice: Number(row.base_price || 0),
    discountPercent: Number(row.discount_percent || 0),
    finalPrice: Number(row.final_price || 0),
    promoNote: String(row.promo_note || ""),
    buyerNote: String(row.buyer_note || ""),
    status:
      row.status === "USED" || row.status === "REVOKED" ? row.status : "UNUSED",
    createdAt: String(row.created_at || ""),
    usedAt: row.used_at ? String(row.used_at) : null,
    activatedExpiresAt: row.activated_expires_at ? String(row.activated_expires_at) : null,
  };
}

function mapCodeRecordToRow(rec: ActivationCodeRecord) {
  return {
    id: rec.id,
    code: rec.code,
    duration_type: rec.durationType,
    duration_days: Number(rec.durationDays || 0),
    duration_unit: rec.durationUnit || "days",
    duration_value: rec.durationValue ?? null,
    plan_name: rec.planName || "",
    base_price: Number(rec.basePrice || 0),
    discount_percent: Number(rec.discountPercent || 0),
    final_price: Number(rec.finalPrice || 0),
    promo_note: rec.promoNote || "",
    buyer_note: rec.buyerNote || "",
    status: rec.status || "UNUSED",
    created_at: rec.createdAt,
    used_at: rec.usedAt ?? null,
    activated_expires_at: rec.activatedExpiresAt ?? null,
  };
}

function mapOrderRowToRecord(row: Record<string, unknown>): ActivationOrder {
  return {
    id: String(row.id || ""),
    orderNumber: String(row.order_number || ""),
    planId: String(row.plan_id || ""),
    planName: String(row.plan_name || ""),
    durationType: row.duration_type === "lifetime" ? "lifetime" : "timed",
    durationDays: Number(row.duration_days || 0),
    durationUnit: (row.duration_unit as DurationUnit) || "days",
    durationValue: Number(row.duration_value || 0),
    basePrice: Number(row.base_price || 0),
    discountPercent: Number(row.discount_percent || 0),
    finalPrice: Number(row.final_price || 0),
    promoNote: String(row.promo_note || ""),
    buyerName: String(row.buyer_name || ""),
    buyerWhatsapp: String(row.buyer_whatsapp || ""),
    buyerEmail: String(row.buyer_email || ""),
    paymentMethod: String(row.payment_method || ""),
    paymentNote: String(row.payment_note || ""),
    status:
      row.status === "APPROVED" || row.status === "REJECTED" ? row.status : "PENDING",
    issuedCode: row.issued_code ? String(row.issued_code) : null,
    adminNote: String(row.admin_note || ""),
    createdAt: String(row.created_at || ""),
    processedAt: row.processed_at ? String(row.processed_at) : null,
  };
}

function mapOrderRecordToRow(ord: ActivationOrder) {
  return {
    id: ord.id,
    order_number: ord.orderNumber,
    plan_id: ord.planId,
    plan_name: ord.planName,
    duration_type: ord.durationType,
    duration_days: Number(ord.durationDays || 0),
    duration_unit: ord.durationUnit || "days",
    duration_value: Number(ord.durationValue || 0),
    base_price: Number(ord.basePrice || 0),
    discount_percent: Number(ord.discountPercent || 0),
    final_price: Number(ord.finalPrice || 0),
    promo_note: ord.promoNote || "",
    buyer_name: ord.buyerName,
    buyer_whatsapp: ord.buyerWhatsapp || "",
    buyer_email: ord.buyerEmail || "",
    payment_method: ord.paymentMethod,
    payment_note: ord.paymentNote || "",
    status: ord.status,
    issued_code: ord.issuedCode ?? null,
    admin_note: ord.adminNote || "",
    created_at: ord.createdAt,
    processed_at: ord.processedAt ?? null,
  };
}

function mapLogRowToEntry(row: Record<string, unknown>): ActivityLogEntry {
  return {
    id: String(row.id || ""),
    category: (row.category as ActivityLogEntry["category"]) || "SETTINGS",
    action: String(row.action || ""),
    title: String(row.title || ""),
    description: String(row.description || ""),
    actorUsername: String(row.actor_username || ""),
    actorDisplayName: String(row.actor_display_name || ""),
    actorRole:
      row.actor_role === "superuser" || row.actor_role === "user"
        ? row.actor_role
        : "guest",
    targetId: String(row.target_id || ""),
    createdAt: String(row.created_at || ""),
  };
}

const VALID_LOG_CATEGORIES = new Set<ActivityLogCategory>([
  "AUTH",
  "INVOICE",
  "PAYMENT",
  "CUSTOMER",
  "ACCOUNT",
  "SETTINGS",
  "DATA",
  "REPORT",
]);

function mapLogEntryToRow(entry: ActivityLogEntry) {
  const safeCategory: ActivityLogCategory = VALID_LOG_CATEGORIES.has(entry.category)
    ? entry.category
    : "SETTINGS";
  const safeRole =
    entry.actorRole === "superuser" || entry.actorRole === "user"
      ? entry.actorRole
      : "guest";
  return {
    id: String(entry.id || "").slice(0, 64),
    category: safeCategory,
    action: String(entry.action || "UNKNOWN").slice(0, 80),
    title: String(entry.title || "Aktivitas").slice(0, 160),
    description: String(entry.description || "").slice(0, 1500),
    actor_username: String(entry.actorUsername || "guest").slice(0, 80),
    actor_display_name: String(entry.actorDisplayName || "").slice(0, 100),
    actor_role: safeRole,
    target_id: String(entry.targetId || "").slice(0, 120),
    created_at: String(entry.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

// ============================================================================
// Active Engine & Authoritative Auth Loaders
// ============================================================================

const DEFAULT_ENGINE_CONFIG: DatabaseEngineConfig = {
  activeProvider: "firebase",
  updatedAt: new Date(0).toISOString(),
  updatedBy: "system",
};

async function getActiveEngineConfig(): Promise<DatabaseEngineConfig> {
  try {
    const fsDoc = await firestoreGetDoc<DatabaseEngineConfig>("appConfig", "databaseEngine");
    if (
      fsDoc &&
      (fsDoc.activeProvider === "firebase" || fsDoc.activeProvider === "supabase")
    ) {
      return {
        activeProvider: fsDoc.activeProvider,
        updatedAt: fsDoc.updatedAt || new Date().toISOString(),
        updatedBy: fsDoc.updatedBy || "system",
      };
    }
  } catch (err) {
    console.warn("Could not read databaseEngine from Firestore:", err);
  }

  const supabase = getSupabaseAdmin();
  if (supabase) {
    try {
      const { data } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "databaseEngine")
        .maybeSingle();
      if (
        data?.data &&
        (data.data.activeProvider === "firebase" ||
          data.data.activeProvider === "supabase")
      ) {
        return data.data as DatabaseEngineConfig;
      }
    } catch {
      // ignore if schema not initialized yet
    }
  }

  return DEFAULT_ENGINE_CONFIG;
}

async function getAuthoritativeAppAuth(
  provider?: DatabaseProvider
): Promise<AppAuthConfig | null> {
  const effectiveProvider = provider || (await getActiveEngineConfig()).activeProvider;

  if (effectiveProvider === "supabase") {
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from("app_config")
          .select("data")
          .eq("id", "appAuth")
          .maybeSingle();
        if (!error && data?.data) {
          return data.data as AppAuthConfig;
        }
      } catch {
        // fallback below
      }
    }
  }

  try {
    return await firestoreGetDoc<AppAuthConfig>("appConfig", "appAuth");
  } catch {
    return null;
  }
}

async function getAuthoritativeLicenseConfig(
  provider?: DatabaseProvider
): Promise<DeveloperLicenseConfig | null> {
  const effectiveProvider = provider || (await getActiveEngineConfig()).activeProvider;

  if (effectiveProvider === "supabase") {
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from("app_config")
          .select("data")
          .eq("id", "developerLicense")
          .maybeSingle();
        if (!error && data?.data) {
          return data.data as DeveloperLicenseConfig;
        }
      } catch {
        // fallback below
      }
    }
  }

  try {
    return await firestoreGetDoc<DeveloperLicenseConfig>("appConfig", "developerLicense");
  } catch {
    return null;
  }
}

async function requireSuperuserOrWorkspace(
  req: Request,
  res: Response
): Promise<{ ok: true; token: SessionPayload; authCfg: AppAuthConfig | null } | { ok: false }> {
  const token = verifySessionToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      error: "Sesi otentikasi tidak valid atau belum terverifikasi.",
    });
    return { ok: false };
  }

  const authCfg = await getAuthoritativeAppAuth();
  const loginEnabled = Boolean(
    authCfg?.enabled &&
      Array.isArray(authCfg.accounts) &&
      authCfg.accounts.some((a) => a.isActive)
  );

  if (token.role === "developer") {
    return { ok: true, token, authCfg };
  }

  if (!loginEnabled) {
    if (
      token.role === "workspace" ||
      token.role === "superuser"
    ) {
      return { ok: true, token, authCfg };
    }
    res.status(403).json({
      ok: false,
      error: "Hanya Superuser yang diizinkan menjalankan aksi ini.",
    });
    return { ok: false };
  }

  // Login IS enabled: strictly require an active Superuser account
  if (token.role !== "superuser") {
    res.status(403).json({
      ok: false,
      error: "Akses ditolak: fitur ini khusus untuk akun Superuser.",
    });
    return { ok: false };
  }

  const liveAcc = authCfg?.accounts?.find(
    (a) => a.id === token.sub && a.isActive && a.role === "superuser"
  );
  if (!liveAcc) {
    res.status(403).json({
      ok: false,
      error: "Akun Superuser Anda tidak lagi aktif atau perannya telah dicabut.",
    });
    return { ok: false };
  }

  return { ok: true, token, authCfg };
}

async function requireAppSessionIfEnabled(
  req: Request,
  res: Response
): Promise<{ ok: true; token: SessionPayload | null } | { ok: false }> {
  const authCfg = await getAuthoritativeAppAuth();
  const loginEnabled = Boolean(
    authCfg?.enabled &&
      Array.isArray(authCfg.accounts) &&
      authCfg.accounts.some((a) => a.isActive)
  );
  const token = verifySessionToken(req);
  if (!loginEnabled) {
    return { ok: true, token };
  }
  if (!token) {
    res.status(401).json({
      ok: false,
      error: "Silakan login ke aplikasi terlebih dahulu.",
    });
    return { ok: false };
  }
  if (token.role === "workspace") {
    res.status(401).json({
      ok: false,
      error: "Sesi workspace sudah kedaluwarsa karena login aplikasi aktif.",
    });
    return { ok: false };
  }
  return { ok: true, token };
}

function requireDeveloperToken(req: Request, res: Response): SessionPayload | null {
  const token = verifySessionToken(req);
  if (!token || token.role !== "developer") {
    res.status(403).json({
      ok: false,
      error: "Akses ditolak: otorisasi PIN Mode Developer diperlukan.",
    });
    return null;
  }
  return token;
}

// ============================================================================
// Migration Helpers
// ============================================================================

async function collectDatasetCountsFirebase() {
  const [appData, appAuth, codes, orders, logs] = await Promise.all([
    firestoreGetDoc<AppData>("appData", "main").catch(() => null),
    firestoreGetDoc<AppAuthConfig>("appConfig", "appAuth").catch(() => null),
    firestoreListCollection<ActivationCodeRecord>("activationCodes").catch(() => []),
    firestoreListCollection<ActivationOrder>("activationOrders").catch(() => []),
    firestoreListCollection<ActivityLogEntry>("activityLogs").catch(() => []),
  ]);
  return {
    invoices: Array.isArray(appData?.invoices) ? appData.invoices.length : 0,
    customers: Array.isArray(appData?.customers) ? appData.customers.length : 0,
    authAccounts: Array.isArray(appAuth?.accounts) ? appAuth.accounts.length : 0,
    activationCodes: codes.length,
    activationOrders: orders.length,
    activityLogs: logs.length,
  };
}

async function collectDatasetCountsSupabase(supabase: SupabaseClient) {
  const [appDataRes, appAuthRes, codesRes, ordersRes, logsRes] = await Promise.all([
    supabase.from("app_data").select("invoices,customers").eq("id", "main").maybeSingle(),
    supabase.from("app_config").select("data").eq("id", "appAuth").maybeSingle(),
    supabase.from("activation_codes").select("id", { count: "exact", head: true }),
    supabase.from("activation_orders").select("id", { count: "exact", head: true }),
    supabase.from("activity_logs").select("id", { count: "exact", head: true }),
  ]);

  const invoices = Array.isArray(appDataRes.data?.invoices) ? appDataRes.data.invoices.length : 0;
  const customers = Array.isArray(appDataRes.data?.customers) ? appDataRes.data.customers.length : 0;
  const authAccounts = Array.isArray(appAuthRes.data?.data?.accounts)
    ? appAuthRes.data.data.accounts.length
    : 0;

  return {
    invoices,
    customers,
    authAccounts,
    activationCodes: codesRes.count ?? 0,
    activationOrders: ordersRes.count ?? 0,
    activityLogs: logsRes.count ?? 0,
  };
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of existing) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of incoming) {
    if (item && item.id && !map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

// ============================================================================
// Server-Side Rate Limiting & Sensitive Text Redaction Helpers
// ============================================================================

interface AuthAttemptBucket {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

const AUTH_FAIL_MAX = 5;
const AUTH_FAIL_WINDOW_MS = 10 * 60 * 1000;
const AUTH_BLOCK_MS = 60 * 1000;
const authAttemptBuckets = new Map<string, AuthAttemptBucket>();

const LOG_WINDOW_MS = 60 * 1000;
const LOG_MAX_PER_WINDOW = 150;
const publicLogBuckets = new Map<string, { count: number; windowStart: number }>();

function getClientIp(req: Request): string {
  const ip = typeof req.ip === "string" ? req.ip.trim() : "";
  return ip || req.socket?.remoteAddress || "unknown";
}

function getAuthCooldownSeconds(bucketKey: string): number {
  const bucket = authAttemptBuckets.get(bucketKey);
  if (!bucket) return 0;
  const now = Date.now();
  if (bucket.blockedUntil > now) {
    return Math.ceil((bucket.blockedUntil - now) / 1000);
  }
  return 0;
}

function recordAuthFailure(bucketKey: string): number {
  const now = Date.now();
  let bucket = authAttemptBuckets.get(bucketKey);
  if (!bucket || now - bucket.windowStart > AUTH_FAIL_WINDOW_MS) {
    bucket = { failures: 0, windowStart: now, blockedUntil: 0 };
  }
  bucket.failures += 1;
  if (bucket.failures >= AUTH_FAIL_MAX) {
    bucket.blockedUntil = now + AUTH_BLOCK_MS;
    bucket.failures = 0;
  }
  authAttemptBuckets.set(bucketKey, bucket);
  if (authAttemptBuckets.size > 5000) {
    for (const [k, v] of authAttemptBuckets.entries()) {
      if (now - v.windowStart > AUTH_FAIL_WINDOW_MS && v.blockedUntil < now) {
        authAttemptBuckets.delete(k);
      }
    }
  }
  return bucket.blockedUntil > now ? Math.ceil((bucket.blockedUntil - now) / 1000) : 0;
}

function clearAuthFailures(bucketKey: string): void {
  authAttemptBuckets.delete(bucketKey);
}

function allowPublicLogWrite(req: Request): boolean {
  const ip = getClientIp(req);
  const now = Date.now();
  const bucket = publicLogBuckets.get(ip);
  if (!bucket || now - bucket.windowStart > LOG_WINDOW_MS) {
    publicLogBuckets.set(ip, { count: 1, windowStart: now });
    if (publicLogBuckets.size > 5000) {
      for (const [k, v] of publicLogBuckets.entries()) {
        if (now - v.windowStart > LOG_WINDOW_MS) publicLogBuckets.delete(k);
      }
    }
    return true;
  }
  if (bucket.count >= LOG_MAX_PER_WINDOW) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function sanitizeSensitiveLogText(raw: unknown, maxLen: number): string {
  const str = String(raw ?? "").slice(0, maxLen * 2);
  return str
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(
      /(password|pin|token|secret|authorization|service_role|apikey)\s*[:=]\s*["']?[^"'\s,}&]+["']?/gi,
      "$1=[REDACTED]"
    )
    .slice(0, maxLen);
}

// ============================================================================
// Express App Setup
// ============================================================================

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set("trust proxy", 1);

  // Safe HTTP security headers (preserves iframe compatibility for studio previews)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });

  app.use(express.json({ limit: "15mb" }));

  // 1. Session Token Verification & Issuance
  app.post("/api/auth/session", async (req: Request, res: Response) => {
    try {
      const { mode, username, password, pin } = req.body as {
        mode?: "workspace" | "login" | "developer";
        username?: string;
        password?: string;
        pin?: string;
      };
      const clientIp = getClientIp(req);

      if (mode === "developer") {
        const devBucket = `dev:${clientIp}`;
        const devWaitSecs = getAuthCooldownSeconds(devBucket);
        if (devWaitSecs > 0) {
          res.status(429).json({
            ok: false,
            cooldownSeconds: devWaitSecs,
            error: `Terlalu banyak percobaan PIN gagal. Coba lagi dalam ${devWaitSecs} detik.`,
          });
          return;
        }

        const cleanPin = typeof pin === "string" ? pin.trim() : "";
        if (!cleanPin) {
          res.status(400).json({ ok: false, error: "PIN Developer wajib diisi." });
          return;
        }
        const licenseCfg = await getAuthoritativeLicenseConfig();
        const expected =
          licenseCfg?.customPinHash && licenseCfg.customPinHash.trim()
            ? licenseCfg.customPinHash.trim()
            : DEFAULT_DEV_PIN_HASH;
        const candidate = hashPbkdf2Sha256(cleanPin, DEV_GATE_SALT, DEV_GATE_ITERATIONS);
        if (!constantTimeHexEqual(candidate, expected)) {
          const blockedSecs = recordAuthFailure(devBucket);
          if (blockedSecs > 0) {
            res.status(429).json({
              ok: false,
              cooldownSeconds: blockedSecs,
              error: `Terlalu banyak percobaan PIN gagal. Akses ditunda ${blockedSecs} detik demi keamanan.`,
            });
            return;
          }
          res.status(401).json({ ok: false, error: "PIN Developer tidak valid." });
          return;
        }
        clearAuthFailures(devBucket);
        const token = signSessionToken({
          sub: "developer",
          username: "developer",
          role: "developer",
        });
        res.json({ ok: true, token, role: "developer" });
        return;
      }

      const authCfg = await getAuthoritativeAppAuth();
      const loginEnabled = Boolean(
        authCfg?.enabled &&
          Array.isArray(authCfg.accounts) &&
          authCfg.accounts.some((a) => a.isActive)
      );

      if (mode === "workspace") {
        if (loginEnabled) {
          res.status(401).json({
            ok: false,
            error: "Login aplikasi sedang aktif. Silakan masuk dengan username dan password.",
          });
          return;
        }
        const token = signSessionToken({
          sub: "workspace",
          username: "workspace",
          role: "workspace",
        });
        res.json({ ok: true, token, role: "workspace" });
        return;
      }

      if (mode === "login") {
        const cleanUser = typeof username === "string" ? username.trim().toLowerCase() : "";
        const cleanPass = typeof password === "string" ? password : "";
        if (!cleanUser || !cleanPass) {
          res.status(400).json({ ok: false, error: "Username dan password wajib diisi." });
          return;
        }

        const loginBucket = `login:${clientIp}`;
        const loginWaitSecs = getAuthCooldownSeconds(loginBucket);
        if (loginWaitSecs > 0) {
          res.status(429).json({
            ok: false,
            cooldownSeconds: loginWaitSecs,
            error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${loginWaitSecs} detik.`,
          });
          return;
        }

        const matched = (authCfg?.accounts || []).find(
          (acc) => acc.username.trim().toLowerCase() === cleanUser
        );
        if (!matched) {
          const blockedSecs = recordAuthFailure(loginBucket);
          if (blockedSecs > 0) {
            res.status(429).json({
              ok: false,
              cooldownSeconds: blockedSecs,
              error: `Percobaan gagal berulang. Akses ditunda ${blockedSecs} detik demi keamanan.`,
            });
            return;
          }
          res.status(401).json({ ok: false, error: "Username atau password tidak sesuai." });
          return;
        }
        if (!matched.isActive) {
          res.status(403).json({
            ok: false,
            error: "Akun login ini sedang dinonaktifkan.",
          });
          return;
        }

        const derived = hashPbkdf2Sha256(
          cleanPass,
          `${APP_AUTH_DOMAIN}${matched.passwordSalt}`,
          APP_AUTH_ITERATIONS
        );
        if (!constantTimeHexEqual(derived, matched.passwordHash)) {
          const blockedSecs = recordAuthFailure(loginBucket);
          if (blockedSecs > 0) {
            res.status(429).json({
              ok: false,
              cooldownSeconds: blockedSecs,
              error: `Percobaan gagal berulang. Akses ditunda ${blockedSecs} detik demi keamanan.`,
            });
            return;
          }
          res.status(401).json({ ok: false, error: "Username atau password tidak sesuai." });
          return;
        }

        clearAuthFailures(loginBucket);
        const token = signSessionToken({
          sub: matched.id,
          username: matched.username,
          role: matched.role,
        });
        res.json({ ok: true, token, role: matched.role });
        return;
      }

      res.status(400).json({ ok: false, error: "Mode sesi tidak dikenali." });
    } catch (err) {
      console.error("/api/auth/session error:", err);
      res.status(500).json({ ok: false, error: "Gagal memproses otentikasi sesi." });
    }
  });

  // 2. Database Engine Status & Detailed Table/Collection Diagnostics
  app.get("/api/database/status", async (req: Request, res: Response) => {
    try {
      const engine = await getActiveEngineConfig();
      const envCfg = getSupabaseEnvConfig();
      const supabase = getSupabaseAdmin();

      const [schemaState, firebaseState] = await Promise.all([
        checkSupabaseSchemaTables(supabase),
        checkFirebaseSchemaResources(),
      ]);

      // Only compute detailed row/doc counts for authorized callers or open workspace
      const authCfg = await getAuthoritativeAppAuth(engine.activeProvider);
      const loginEnabled = Boolean(
        authCfg?.enabled &&
          Array.isArray(authCfg.accounts) &&
          authCfg.accounts.some((a) => a.isActive)
      );
      const token = verifySessionToken(req);
      const canSeeCounts =
        !loginEnabled ||
        (token && (token.role === "superuser" || token.role === "developer"));

      const [firebaseCounts, supabaseCounts] = canSeeCounts
        ? await Promise.all([
            collectDatasetCountsFirebase(),
            supabase && schemaState.schemaReady
              ? collectDatasetCountsSupabase(supabase)
              : Promise.resolve(null),
          ])
        : [null, null];

      res.json({
        activeProvider: engine.activeProvider,
        updatedAt: engine.updatedAt,
        updatedBy: engine.updatedBy,
        checkedAt: new Date().toISOString(),
        firebaseConnected: firebaseState.firebaseConnected,
        firebaseError: firebaseState.firebaseError,
        firebaseReady: firebaseState.firebaseReady,
        firebaseChecks: firebaseState.firebaseChecks,
        supabaseConfigured: envCfg.isConfigured,
        supabaseConnected: schemaState.supabaseConnected,
        supabaseError: schemaState.supabaseError,
        pgDirectConfigured: envCfg.hasDbUrl,
        supabaseProjectHost: envCfg.projectHost,
        schemaReady: schemaState.schemaReady,
        missingTables: schemaState.missingTables,
        tableChecks: schemaState.tableChecks,
        firebaseCounts,
        supabaseCounts,
      });
    } catch (err) {
      console.error("/api/database/status error:", err);
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memeriksa status database.",
      });
    }
  });

  // 3. Auto-Initialize Missing Firebase Baseline Docs &/or Supabase PostgreSQL Tables
  app.post("/api/database/init-schema", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const body = (req.body || {}) as {
      target?: "supabase" | "firebase" | "all";
      tables?: string[];
    };
    const target =
      body.target === "firebase" || body.target === "all" ? body.target : "supabase";

    const createdFirebaseDocs: string[] = [];
    const createdTables: string[] = [];
    const nowIso = new Date().toISOString();

    try {
      if (target === "firebase" || target === "all") {
        const currentFs = await checkFirebaseSchemaResources();
        const missingPaths = new Set(
          currentFs.firebaseChecks.filter((c) => c.kind === "document" && !c.exists).map((c) => c.path)
        );

        if (missingPaths.has("appData/main")) {
          await firestoreSetDoc("appData", "main", {
            invoices: [],
            customers: [],
            companyProfile: {
              name: "AF Faktur",
              tagline: "Manajemen Faktur",
              phone: "",
              email: "",
              address: "",
              npwp: "",
              ownerName: "",
              iconUrl: "",
            },
          });
          createdFirebaseDocs.push("appData/main");
        }
        if (missingPaths.has("appConfig/databaseEngine")) {
          await firestoreSetDoc("appConfig", "databaseEngine", {
            activeProvider: "firebase",
            updatedAt: nowIso,
            updatedBy: guard.token.username || "superuser",
          });
          createdFirebaseDocs.push("appConfig/databaseEngine");
        }
        if (missingPaths.has("appConfig/appAuth")) {
          await firestoreSetDoc("appConfig", "appAuth", {
            enabled: false,
            username: "",
            passwordHash: null,
            passwordSalt: null,
            accounts: [],
            idleTimeoutMinutes: 0,
            idleTimeoutSeconds: 0,
            updatedAt: nowIso,
          });
          createdFirebaseDocs.push("appConfig/appAuth");
        }
        if (missingPaths.has("appConfig/developerLicense")) {
          await firestoreSetDoc("appConfig", "developerLicense", {
            ...DEFAULT_DEVELOPER_LICENSE_CONFIG,
            updatedAt: nowIso,
          });
          createdFirebaseDocs.push("appConfig/developerLicense");
        }
      }

      if (target === "supabase" || target === "all") {
        const envCfg = getSupabaseEnvConfig();
        const supabase = getSupabaseAdmin();
        const beforeState = await checkSupabaseSchemaTables(supabase);

        const requestedTables =
          Array.isArray(body.tables) && body.tables.length > 0
            ? body.tables.filter((t): t is string =>
                (REQUIRED_SUPABASE_TABLES as readonly string[]).includes(t)
              )
            : beforeState.missingTables.length > 0
            ? beforeState.missingTables
            : [...REQUIRED_SUPABASE_TABLES];

        if (requestedTables.length > 0 && beforeState.missingTables.length > 0) {
          if (!envCfg.dbUrl) {
            res.status(400).json({
              ok: false,
              missingTables: beforeState.missingTables,
              createdFirebaseDocs,
              error:
                "Koneksi PostgreSQL langsung (SUPABASE_DB_URL atau SUPABASE_DB_PASSWORD) belum disetel di Secrets server. Salin Script SQL tabel yang belum tersedia lalu jalankan di Supabase Dashboard -> SQL Editor.",
            });
            return;
          } else {
            const sqlToRun =
              requestedTables.length >= REQUIRED_SUPABASE_TABLES.length
                ? SUPABASE_SCHEMA_SQL
                : buildSupabaseTablesSql(requestedTables);
            const pool = new Pool({
              connectionString: envCfg.dbUrl,
              ssl: { rejectUnauthorized: false },
              connectionTimeoutMillis: 12000,
            });
            try {
              await pool.query(sqlToRun);
              createdTables.push(...requestedTables);
            } finally {
              await pool.end().catch(() => {});
            }
          }
        }
      }

      const supabase = getSupabaseAdmin();
      const [schemaState, firebaseState] = await Promise.all([
        checkSupabaseSchemaTables(supabase),
        checkFirebaseSchemaResources(),
      ]);

      const msgParts: string[] = [];
      if (createdTables.length > 0) {
        msgParts.push(`${createdTables.length} tabel Supabase (${createdTables.join(", ")}) berhasil dibuat & diverifikasi`);
      } else if (target !== "firebase" && schemaState.schemaReady) {
        msgParts.push("Seluruh 5 tabel Supabase sudah tersedia dan aktif");
      }
      if (createdFirebaseDocs.length > 0) {
        msgParts.push(`${createdFirebaseDocs.length} dokumen dasar Firebase (${createdFirebaseDocs.join(", ")}) berhasil dibuat`);
      } else if (target !== "supabase" && firebaseState.firebaseReady && createdFirebaseDocs.length === 0) {
        msgParts.push("Seluruh dokumen dasar Firebase sudah tersedia");
      }

      res.json({
        ok: true,
        message: msgParts.join(". ") || "Inisialisasi struktur database selesai.",
        createdTables,
        createdFirebaseDocs,
        schemaReady: schemaState.schemaReady,
        missingTables: schemaState.missingTables,
        tableChecks: schemaState.tableChecks,
        firebaseReady: firebaseState.firebaseReady,
        firebaseChecks: firebaseState.firebaseChecks,
      });
    } catch (err) {
      console.error("/api/database/init-schema error:", err);
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? `Gagal menginisialisasi struktur database: ${err.message}`
            : "Gagal membuat skema tabel/dokumen database.",
      });
    }
  });

  // 4. Switch Active Database Provider ("firebase" <-> "supabase")
  app.post("/api/database/switch", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const { targetProvider } = req.body as { targetProvider?: unknown };
    if (targetProvider !== "firebase" && targetProvider !== "supabase") {
      res.status(400).json({ ok: false, error: "Provider database target tidak valid." });
      return;
    }

    if (targetProvider === "supabase") {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        res.status(400).json({
          ok: false,
          error:
            "SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada Secrets.",
        });
        return;
      }
      const schemaState = await checkSupabaseSchemaTables(supabase);
      if (!schemaState.schemaReady) {
        res.status(400).json({
          ok: false,
          error:
            "Tabel di Supabase belum lengkap. Jalankan Inisialisasi Tabel atau eksekusi SQL Schema di Supabase terlebih dahulu.",
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedBy =
      guard.token.role === "superuser"
        ? guard.token.username
        : guard.token.role === "developer"
        ? "Developer"
        : "Pengguna (Tanpa Login)";

    const nextConfig: DatabaseEngineConfig = {
      activeProvider: targetProvider,
      updatedAt: nowIso,
      updatedBy: updatedBy.slice(0, 80),
    };

    try {
      await firestoreSetDoc(
        "appConfig",
        "databaseEngine",
        nextConfig as unknown as Record<string, unknown>
      );

      const supabase = getSupabaseAdmin();
      if (supabase) {
        await supabase
          .from("app_config")
          .upsert({
            id: "databaseEngine",
            data: nextConfig,
            updated_at: nowIso,
          })
          .then(({ error }) => {
            if (error) {
              console.warn("Mirror databaseEngine to Supabase skipped:", error.message);
            }
          });
      }

      res.json({ ok: true, config: nextConfig });
    } catch (err) {
      console.error("/api/database/switch error:", err);
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? `Gagal mengganti database aktif: ${err.message}`
            : "Gagal menyimpan pengaturan database.",
      });
    }
  });

  // 5. Bi-Directional Data Migration ("firebase-to-supabase" | "supabase-to-firebase")
  app.post("/api/database/migrate", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const { direction, mode, scopes } = req.body as {
      direction?: "firebase-to-supabase" | "supabase-to-firebase";
      mode?: MigrationMode;
      scopes?: Partial<MigrationScopes>;
    };

    if (direction !== "firebase-to-supabase" && direction !== "supabase-to-firebase") {
      res.status(400).json({ ok: false, error: "Arah migrasi tidak valid." });
      return;
    }

    const migrationMode: MigrationMode = mode === "merge" ? "merge" : "replace";
    const effectiveScopes: MigrationScopes = {
      appData: Boolean(scopes?.appData),
      appAuth: Boolean(scopes?.appAuth),
      licensing: Boolean(scopes?.licensing),
      activityLogs: Boolean(scopes?.activityLogs),
    };

    if (
      !effectiveScopes.appData &&
      !effectiveScopes.appAuth &&
      !effectiveScopes.licensing &&
      !effectiveScopes.activityLogs
    ) {
      res.status(400).json({
        ok: false,
        error: "Pilih minimal satu kelompok data untuk dimigrasikan.",
      });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(400).json({
        ok: false,
        error:
          "SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada Secrets.",
      });
      return;
    }

    const schemaState = await checkSupabaseSchemaTables(supabase);
    if (!schemaState.schemaReady) {
      res.status(400).json({
        ok: false,
        error:
          "Tabel di Supabase belum siap. Jalankan inisialisasi tabel terlebih dahulu sebelum migrasi.",
      });
      return;
    }

    const summary: MigrationResult = {
      ok: true,
      direction,
      mode: migrationMode,
      migrated: {
        invoices: 0,
        customers: 0,
        authAccounts: 0,
        activationCodes: 0,
        activationOrders: 0,
        activityLogs: 0,
        developerLicenseSynced: false,
      },
      warnings: [],
      completedAt: new Date().toISOString(),
    };

    try {
      const nowIso = new Date().toISOString();

      if (direction === "firebase-to-supabase") {
        // ---- A. appData -> Supabase app_data ----
        if (effectiveScopes.appData) {
          const srcAppData = (await firestoreGetDoc<AppData>("appData", "main")) || {
            invoices: [],
            customers: [],
          };
          let nextInvoices = Array.isArray(srcAppData.invoices) ? srcAppData.invoices : [];
          let nextCustomers = Array.isArray(srcAppData.customers) ? srcAppData.customers : [];
          let nextProfile = srcAppData.companyProfile || {};

          if (migrationMode === "merge") {
            const { data: targetRow } = await supabase
              .from("app_data")
              .select("*")
              .eq("id", "main")
              .maybeSingle();
            if (targetRow) {
              const tgtInvoices = Array.isArray(targetRow.invoices) ? targetRow.invoices : [];
              const tgtCustomers = Array.isArray(targetRow.customers) ? targetRow.customers : [];
              nextInvoices = mergeById(tgtInvoices, nextInvoices);
              nextCustomers = mergeById(tgtCustomers, nextCustomers);
              if (
                targetRow.company_profile &&
                Object.keys(targetRow.company_profile as object).length > 0 &&
                Object.keys(nextProfile).length === 0
              ) {
                nextProfile = targetRow.company_profile;
              }
            }
          }

          const { error } = await supabase.from("app_data").upsert({
            id: "main",
            invoices: nextInvoices,
            customers: nextCustomers,
            company_profile: nextProfile,
            updated_at: nowIso,
          });
          if (error) throw new Error(`Migrasi appData ke Supabase gagal: ${error.message}`);
          summary.migrated.invoices = nextInvoices.length;
          summary.migrated.customers = nextCustomers.length;

          const srcAppearance = await firestoreGetDoc<NavbarSettings>("appConfig", "appearance").catch(
            () => null
          );
          if (srcAppearance) {
            await supabase
              .from("app_config")
              .upsert({
                id: "appearance",
                data: srcAppearance,
                updated_at: nowIso,
              })
              .then(({ error: appErr }) => {
                if (appErr) console.warn("Sync appearance to Supabase skipped:", appErr.message);
              });
          }
        }

        // ---- B. appAuth -> Supabase app_config('appAuth') ----
        if (effectiveScopes.appAuth) {
          const srcAuth = await firestoreGetDoc<AppAuthConfig>("appConfig", "appAuth");
          if (srcAuth) {
            let finalAuth = srcAuth;
            if (migrationMode === "merge") {
              const { data: tgtRow } = await supabase
                .from("app_config")
                .select("data")
                .eq("id", "appAuth")
                .maybeSingle();
              if (tgtRow?.data) {
                const tgtAuth = tgtRow.data as AppAuthConfig;
                const mergedAccounts = mergeById(
                  tgtAuth.accounts || [],
                  srcAuth.accounts || []
                ).slice(0, 50);
                finalAuth = {
                  ...tgtAuth,
                  enabled: Boolean(tgtAuth.enabled || srcAuth.enabled),
                  accounts: mergedAccounts,
                  idleTimeoutMinutes:
                    typeof srcAuth.idleTimeoutMinutes === "number"
                      ? srcAuth.idleTimeoutMinutes
                      : tgtAuth.idleTimeoutMinutes ?? 0,
                  idleTimeoutSeconds:
                    typeof srcAuth.idleTimeoutSeconds === "number"
                      ? srcAuth.idleTimeoutSeconds
                      : tgtAuth.idleTimeoutSeconds ?? 0,
                  updatedAt: nowIso,
                };
              }
            }
            const { error } = await supabase.from("app_config").upsert({
              id: "appAuth",
              data: finalAuth,
              updated_at: nowIso,
            });
            if (error) throw new Error(`Migrasi appAuth ke Supabase gagal: ${error.message}`);
            summary.migrated.authAccounts = (finalAuth.accounts || []).length;
          }
        }

        // ---- C. Licensing -> Supabase app_config, activation_codes, activation_orders ----
        if (effectiveScopes.licensing) {
          const srcLicense = await firestoreGetDoc<DeveloperLicenseConfig>(
            "appConfig",
            "developerLicense"
          );
          if (srcLicense) {
            const { error } = await supabase.from("app_config").upsert({
              id: "developerLicense",
              data: srcLicense,
              updated_at: nowIso,
            });
            if (error) throw new Error(`Migrasi developerLicense gagal: ${error.message}`);
            summary.migrated.developerLicenseSynced = true;
          }

          const srcCodes = await firestoreListCollection<ActivationCodeRecord>("activationCodes");
          if (migrationMode === "replace") {
            const { error: delErr } = await supabase
              .from("activation_codes")
              .delete()
              .neq("id", "__never_match__");
            if (delErr) throw new Error(`Gagal membersihkan activation_codes: ${delErr.message}`);
          }
          if (srcCodes.length > 0) {
            const rows = srcCodes.map((c) => mapCodeRecordToRow({ ...c.data, id: c.id }));
            const { error } = await supabase
              .from("activation_codes")
              .upsert(rows, {
                onConflict: "id",
                ignoreDuplicates: migrationMode === "merge",
              });
            if (error) throw new Error(`Migrasi activation_codes gagal: ${error.message}`);
            summary.migrated.activationCodes = rows.length;
          }

          const srcOrders = await firestoreListCollection<ActivationOrder>("activationOrders");
          if (migrationMode === "replace") {
            const { error: delErr } = await supabase
              .from("activation_orders")
              .delete()
              .neq("id", "__never_match__");
            if (delErr) throw new Error(`Gagal membersihkan activation_orders: ${delErr.message}`);
          }
          if (srcOrders.length > 0) {
            const rows = srcOrders.map((o) => mapOrderRecordToRow({ ...o.data, id: o.id }));
            const { error } = await supabase
              .from("activation_orders")
              .upsert(rows, {
                onConflict: "id",
                ignoreDuplicates: migrationMode === "merge",
              });
            if (error) throw new Error(`Migrasi activation_orders gagal: ${error.message}`);
            summary.migrated.activationOrders = rows.length;
          }
        }

        // ---- D. Activity Logs -> Supabase activity_logs ----
        if (effectiveScopes.activityLogs) {
          const srcLogs = await firestoreListCollection<ActivityLogEntry>("activityLogs");
          if (migrationMode === "replace") {
            const { error: delErr } = await supabase
              .from("activity_logs")
              .delete()
              .neq("id", "__never_match__");
            if (delErr) throw new Error(`Gagal membersihkan activity_logs: ${delErr.message}`);
          }
          if (srcLogs.length > 0) {
            const rows = srcLogs.map((l) => mapLogEntryToRow({ ...l.data, id: l.id }));
            for (let i = 0; i < rows.length; i += 200) {
              const chunk = rows.slice(i, i + 200);
              const { error } = await supabase
                .from("activity_logs")
                .upsert(chunk, {
                  onConflict: "id",
                  ignoreDuplicates: migrationMode === "merge",
                });
              if (error) throw new Error(`Migrasi activity_logs gagal: ${error.message}`);
            }
            summary.migrated.activityLogs = rows.length;
          }
        }
      } else {
        // ==================== SUPABASE -> FIREBASE ====================
        if (effectiveScopes.appData) {
          const { data: srcRow, error } = await supabase
            .from("app_data")
            .select("*")
            .eq("id", "main")
            .maybeSingle();
          if (error) throw new Error(`Gagal membaca app_data Supabase: ${error.message}`);

          if (srcRow) {
            let nextInvoices = Array.isArray(srcRow.invoices) ? srcRow.invoices : [];
            let nextCustomers = Array.isArray(srcRow.customers) ? srcRow.customers : [];
            let nextProfile = srcRow.company_profile || {};

            if (migrationMode === "merge") {
              const existingFb = await firestoreGetDoc<AppData>("appData", "main");
              if (existingFb) {
                nextInvoices = mergeById(existingFb.invoices || [], nextInvoices);
                nextCustomers = mergeById(existingFb.customers || [], nextCustomers);
                if (existingFb.companyProfile && Object.keys(nextProfile).length === 0) {
                  nextProfile = existingFb.companyProfile;
                }
              }
            }

            await firestoreSetDoc("appData", "main", {
              invoices: nextInvoices,
              customers: nextCustomers,
              companyProfile: nextProfile,
            });
            summary.migrated.invoices = nextInvoices.length;
            summary.migrated.customers = nextCustomers.length;
          }

          const { data: appRow } = await supabase
            .from("app_config")
            .select("data")
            .eq("id", "appearance")
            .maybeSingle();
          if (appRow?.data) {
            await firestoreSetDoc(
              "appConfig",
              "appearance",
              appRow.data as Record<string, unknown>
            ).catch((e) => console.warn("Sync appearance to Firebase skipped:", e));
          }
        }

        if (effectiveScopes.appAuth) {
          const { data: srcRow, error } = await supabase
            .from("app_config")
            .select("data")
            .eq("id", "appAuth")
            .maybeSingle();
          if (error) throw new Error(`Gagal membaca appAuth Supabase: ${error.message}`);

          if (srcRow?.data) {
            let finalAuth = srcRow.data as AppAuthConfig;
            if (migrationMode === "merge") {
              const existingFb = await firestoreGetDoc<AppAuthConfig>("appConfig", "appAuth");
              if (existingFb) {
                const mergedAccounts = mergeById(
                  existingFb.accounts || [],
                  finalAuth.accounts || []
                ).slice(0, 50);
                finalAuth = {
                  ...existingFb,
                  enabled: Boolean(existingFb.enabled || finalAuth.enabled),
                  accounts: mergedAccounts,
                  idleTimeoutMinutes:
                    typeof finalAuth.idleTimeoutMinutes === "number"
                      ? finalAuth.idleTimeoutMinutes
                      : existingFb.idleTimeoutMinutes ?? 0,
                  idleTimeoutSeconds:
                    typeof finalAuth.idleTimeoutSeconds === "number"
                      ? finalAuth.idleTimeoutSeconds
                      : existingFb.idleTimeoutSeconds ?? 0,
                  updatedAt: nowIso,
                };
              }
            }
            await firestoreSetDoc(
              "appConfig",
              "appAuth",
              finalAuth as unknown as Record<string, unknown>
            );
            summary.migrated.authAccounts = (finalAuth.accounts || []).length;
          }
        }

        if (effectiveScopes.licensing) {
          const { data: licRow, error: licErr } = await supabase
            .from("app_config")
            .select("data")
            .eq("id", "developerLicense")
            .maybeSingle();
          if (licErr) throw new Error(`Gagal membaca developerLicense: ${licErr.message}`);
          if (licRow?.data) {
            await firestoreSetDoc(
              "appConfig",
              "developerLicense",
              licRow.data as Record<string, unknown>
            );
            summary.migrated.developerLicenseSynced = true;
          }

          const { data: codeRows, error: codeErr } = await supabase
            .from("activation_codes")
            .select("*");
          if (codeErr) throw new Error(`Gagal membaca activation_codes: ${codeErr.message}`);
          const srcCodes = (codeRows || []).map((r) =>
            mapCodeRowToRecord(r as Record<string, unknown>)
          );

          const existingFbCodes = await firestoreListCollection<ActivationCodeRecord>(
            "activationCodes"
          );
          const existingCodeMap = new Map(existingFbCodes.map((c) => [c.id, c.data]));

          if (migrationMode === "replace") {
            for (const existing of existingFbCodes) {
              await firestoreDeleteDoc("activationCodes", existing.id);
            }
            for (const rec of srcCodes) {
              await firestoreSetDoc(
                "activationCodes",
                rec.id,
                rec as unknown as Record<string, unknown>
              );
            }
            summary.migrated.activationCodes = srcCodes.length;
          } else {
            let written = 0;
            for (const rec of srcCodes) {
              if (!existingCodeMap.has(rec.id)) {
                await firestoreSetDoc(
                  "activationCodes",
                  rec.id,
                  rec as unknown as Record<string, unknown>
                );
                written++;
              }
            }
            summary.migrated.activationCodes = written;
          }

          const { data: orderRows, error: ordErr } = await supabase
            .from("activation_orders")
            .select("*");
          if (ordErr) throw new Error(`Gagal membaca activation_orders: ${ordErr.message}`);
          const srcOrders = (orderRows || []).map((r) =>
            mapOrderRowToRecord(r as Record<string, unknown>)
          );
          const existingFbOrders = await firestoreListCollection<ActivationOrder>(
            "activationOrders"
          );
          const existingOrderMap = new Map(existingFbOrders.map((o) => [o.id, o.data]));

          if (migrationMode === "replace") {
            for (const existing of existingFbOrders) {
              await firestoreDeleteDoc("activationOrders", existing.id);
            }
            for (const ord of srcOrders) {
              await firestoreSetDoc(
                "activationOrders",
                ord.id,
                ord as unknown as Record<string, unknown>
              );
            }
            summary.migrated.activationOrders = srcOrders.length;
          } else {
            let written = 0;
            for (const ord of srcOrders) {
              if (!existingOrderMap.has(ord.id)) {
                await firestoreSetDoc(
                  "activationOrders",
                  ord.id,
                  ord as unknown as Record<string, unknown>
                );
                written++;
              }
            }
            summary.migrated.activationOrders = written;
          }
        }

        if (effectiveScopes.activityLogs) {
          const { data: logRows, error: logErr } = await supabase
            .from("activity_logs")
            .select("*");
          if (logErr) throw new Error(`Gagal membaca activity_logs: ${logErr.message}`);
          const srcLogs = (logRows || []).map((r) =>
            mapLogRowToEntry(r as Record<string, unknown>)
          );
          const existingFbLogs = await firestoreListCollection<ActivityLogEntry>("activityLogs");
          const existingLogIds = new Set(existingFbLogs.map((l) => l.id));

          if (migrationMode === "replace") {
            for (const existing of existingFbLogs) {
              await firestoreDeleteDoc("activityLogs", existing.id);
            }
            for (const entry of srcLogs) {
              await firestoreSetDoc(
                "activityLogs",
                entry.id,
                entry as unknown as Record<string, unknown>
              );
            }
            summary.migrated.activityLogs = srcLogs.length;
          } else {
            let written = 0;
            for (const entry of srcLogs) {
              if (!existingLogIds.has(entry.id)) {
                await firestoreSetDoc(
                  "activityLogs",
                  entry.id,
                  entry as unknown as Record<string, unknown>
                );
                written++;
              }
            }
            summary.migrated.activityLogs = written;
          }
        }
      }

      summary.completedAt = new Date().toISOString();
      res.json(summary);
    } catch (err) {
      console.error("/api/database/migrate error:", err);
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat melakukan migrasi data.",
      });
    }
  });

  // ============================================================================
  // Supabase Data Proxy Endpoints
  // ============================================================================

  // App Data
  app.get("/api/supabase/app-data", async (req: Request, res: Response) => {
    const guard = await requireAppSessionIfEnabled(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { data, error } = await supabase
        .from("app_data")
        .select("*")
        .eq("id", "main")
        .maybeSingle();
      if (error) throw error;

      if (!data) {
        const seed = {
          id: "main",
          invoices: [],
          customers: [],
          company_profile: {},
          updated_at: new Date().toISOString(),
        };
        await supabase.from("app_data").upsert(seed);
        res.json({
          invoices: [],
          customers: [],
          companyProfile: undefined,
        });
        return;
      }

      res.json({
        invoices: Array.isArray(data.invoices) ? data.invoices : [],
        customers: Array.isArray(data.customers) ? data.customers : [],
        companyProfile:
          data.company_profile && Object.keys(data.company_profile as object).length > 0
            ? data.company_profile
            : undefined,
      });
    } catch (err) {
      console.error("GET /api/supabase/app-data error:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat data aplikasi dari Supabase." });
    }
  });

  app.put("/api/supabase/app-data", async (req: Request, res: Response) => {
    const guard = await requireAppSessionIfEnabled(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const body = req.body as Partial<AppData>;
    if (!Array.isArray(body.invoices) || !Array.isArray(body.customers)) {
      res.status(400).json({ ok: false, error: "Format payload appData tidak valid." });
      return;
    }

    try {
      const { error } = await supabase.from("app_data").upsert({
        id: "main",
        invoices: body.invoices,
        customers: body.customers,
        company_profile: body.companyProfile || {},
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("PUT /api/supabase/app-data error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan data aplikasi ke Supabase." });
    }
  });

  // App Auth Config
  app.get("/api/supabase/auth-config", async (req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { data, error } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "appAuth")
        .maybeSingle();
      if (error) throw error;

      const rawCfg = (data?.data || null) as AppAuthConfig | null;
      if (!rawCfg) {
        res.json({ config: null });
        return;
      }

      const token = verifySessionToken(req);
      const isPrivilegedCaller =
        token?.role === "superuser" || token?.role === "developer";

      if (rawCfg.enabled && !isPrivilegedCaller) {
        const redactedConfig: AppAuthConfig = {
          ...rawCfg,
          passwordHash: rawCfg.passwordHash ? REDACTED_HASH_SENTINEL : null,
          passwordSalt: rawCfg.passwordSalt ? REDACTED_SALT_SENTINEL : null,
          accounts: Array.isArray(rawCfg.accounts)
            ? rawCfg.accounts.map((acc) => ({
                ...acc,
                passwordHash: REDACTED_HASH_SENTINEL,
                passwordSalt: REDACTED_SALT_SENTINEL,
              }))
            : [],
        };
        res.json({ config: redactedConfig });
        return;
      }

      res.json({ config: rawCfg });
    } catch (err) {
      console.error("GET /api/supabase/auth-config error:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca konfigurasi login dari Supabase." });
    }
  });

  // Appearance Config (Theme, Navbar & Font Style cross-device sync)
  app.get("/api/supabase/appearance", async (_req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { data, error } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "appearance")
        .maybeSingle();
      if (error) throw error;
      res.json({ config: data?.data || null });
    } catch (err) {
      console.error("GET /api/supabase/appearance error:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca konfigurasi tampilan dari Supabase." });
    }
  });

  app.put("/api/supabase/appearance", async (req: Request, res: Response) => {
    const guard = await requireAppSessionIfEnabled(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const { config } = req.body as { config?: Partial<NavbarSettings> };
    if (!config || typeof config !== "object" || typeof config.theme !== "string") {
      res.status(400).json({ ok: false, error: "Konfigurasi tampilan tidak valid." });
      return;
    }

    const validThemes = new Set([
      "modern-light",
      "midnight-dark",
      "deep-navy",
      "emerald-luxury",
      "royal-purple",
      "sunset-crimson",
      "graphite-dark",
      "soft-pastel",
    ]);
    const validLayouts = new Set(["sidebar", "topbar"]);
    const validShapes = new Set(["rounded-lg", "rounded-full", "rounded-md"]);
    const validTransitions = new Set([
      "precision-3d",
      "directional-glide",
      "desk-tilt-3d",
      "editorial-veil",
      "executive-fade",
    ]);

    const cleanConfig: NavbarSettings & { updatedBy?: string } = {
      theme: validThemes.has(config.theme) ? config.theme : "modern-light",
      layout:
        typeof config.layout === "string" && validLayouts.has(config.layout)
          ? config.layout
          : "sidebar",
      isMinimized: Boolean(config.isMinimized),
      buttonShape:
        typeof config.buttonShape === "string" && validShapes.has(config.buttonShape)
          ? config.buttonShape
          : "rounded-lg",
      pageTransition:
        typeof config.pageTransition === "string" &&
        validTransitions.has(config.pageTransition)
          ? config.pageTransition
          : "precision-3d",
      fontId:
        typeof config.fontId === "string" && config.fontId.trim()
          ? config.fontId.trim().slice(0, 64)
          : "plus-jakarta-sans",
      updatedAt: new Date().toISOString(),
      ...(guard.token?.username ? { updatedBy: guard.token.username.slice(0, 80) } : {}),
    };

    try {
      const { error } = await supabase.from("app_config").upsert({
        id: "appearance",
        data: cleanConfig,
        updated_at: cleanConfig.updatedAt,
      });
      if (error) throw error;
      res.json({ ok: true, config: cleanConfig });
    } catch (err) {
      console.error("PUT /api/supabase/appearance error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan konfigurasi tampilan ke Supabase." });
    }
  });

  app.put("/api/supabase/auth-config", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const { config } = req.body as { config?: AppAuthConfig };
    if (!config || typeof config.enabled !== "boolean" || !Array.isArray(config.accounts)) {
      res.status(400).json({ ok: false, error: "Konfigurasi akun login tidak valid." });
      return;
    }

    const ALL_FEATURES_SORTED = [...ALL_APP_FEATURE_KEYS].sort();
    const normalizePermList = (perms: unknown): string[] => {
      if (!Array.isArray(perms)) return [];
      return Array.from(new Set(perms.map((p) => String(p)))).sort();
    };
    const sameStringArray = (a: string[], b: string[]): boolean =>
      a.length === b.length && a.every((val, idx) => val === b[idx]);

    const prevAccounts = Array.isArray(guard.authCfg?.accounts)
      ? guard.authCfg!.accounts
      : [];
    const prevSuperusers = prevAccounts.filter((a) => a.role === "superuser");
    const callerIsPrivileged =
      guard.token.role === "superuser" || guard.token.role === "developer";

    if (!callerIsPrivileged) {
      for (const prevSup of prevSuperusers) {
        const nextSup = config.accounts.find((a) => a.id === prevSup.id);
        if (!nextSup) {
          res.status(403).json({
            ok: false,
            error: "Akun Superuser hanya dapat dihapus oleh akun Superuser.",
          });
          return;
        }
        const supModified =
          nextSup.role !== "superuser" ||
          nextSup.username !== prevSup.username ||
          (nextSup.displayName || "") !== (prevSup.displayName || "") ||
          (nextSup.roleLabel || "") !== (prevSup.roleLabel || "") ||
          nextSup.passwordHash !== prevSup.passwordHash ||
          nextSup.passwordSalt !== prevSup.passwordSalt ||
          Boolean(nextSup.isActive) !== Boolean(prevSup.isActive);
        if (supModified) {
          res.status(403).json({
            ok: false,
            error: "Akun Superuser hanya dapat diedit oleh akun Superuser.",
          });
          return;
        }
      }

      if (prevSuperusers.length > 0) {
        const prevSupIds = new Set(prevSuperusers.map((a) => a.id));
        const unauthorizedSuper = config.accounts.find(
          (a) => a.role === "superuser" && !prevSupIds.has(a.id)
        );
        if (unauthorizedSuper) {
          res.status(403).json({
            ok: false,
            error:
              "Hanya akun Superuser yang dapat menambahkan atau menetapkan peran Superuser.",
          });
          return;
        }
      }

      for (const nextAcc of config.accounts) {
        const prevAcc = prevAccounts.find((a) => a.id === nextAcc.id);
        const nextPerms =
          nextAcc.role === "superuser"
            ? ALL_FEATURES_SORTED
            : normalizePermList(nextAcc.permissions);
        if (prevAcc) {
          const prevPerms =
            prevAcc.role === "superuser"
              ? ALL_FEATURES_SORTED
              : normalizePermList(
                  Array.isArray(prevAcc.permissions)
                    ? prevAcc.permissions
                    : ALL_APP_FEATURE_KEYS
                );
          if (!sameStringArray(prevPerms, nextPerms)) {
            res.status(403).json({
              ok: false,
              error: "Edit hak akses hanya dapat dilakukan oleh akun Superuser.",
            });
            return;
          }
        } else if (nextAcc.role !== "superuser") {
          if (!sameStringArray(nextPerms, ALL_FEATURES_SORTED)) {
            res.status(403).json({
              ok: false,
              error: "Edit hak akses hanya dapat dilakukan oleh akun Superuser.",
            });
            return;
          }
        }
      }
    }

    // Restore persisted hashes whenever incoming accounts carry server-redacted sentinels
    const prevById = new Map(prevAccounts.map((a) => [a.id, a]));
    const resolvedAccounts = [];
    for (const acc of config.accounts) {
      const prevAcc = prevById.get(acc.id);
      const usesRedactedHash = acc.passwordHash === REDACTED_HASH_SENTINEL;
      const usesRedactedSalt = acc.passwordSalt === REDACTED_SALT_SENTINEL;
      if (usesRedactedHash || usesRedactedSalt) {
        if (!prevAcc) {
          res.status(400).json({
            ok: false,
            error: `Akun baru "${acc.username}" wajib memiliki hash kata sandi yang valid.`,
          });
          return;
        }
        resolvedAccounts.push({
          ...acc,
          passwordHash: usesRedactedHash ? prevAcc.passwordHash : acc.passwordHash,
          passwordSalt: usesRedactedSalt ? prevAcc.passwordSalt : acc.passwordSalt,
        });
      } else {
        resolvedAccounts.push(acc);
      }
    }

    const primaryAccount =
      resolvedAccounts.find((a) => a.isActive && a.role === "superuser") ||
      resolvedAccounts.find((a) => a.isActive) ||
      resolvedAccounts[0] ||
      null;

    const rawTimeoutSecs = Number(
      (config as { idleTimeoutSeconds?: unknown }).idleTimeoutSeconds ?? 0
    );
    const rawTimeoutMins = Number(
      (config as { idleTimeoutMinutes?: unknown }).idleTimeoutMinutes ?? 0
    );
    const cleanSeconds =
      Number.isFinite(rawTimeoutSecs) && rawTimeoutSecs > 0
        ? Math.max(1, Math.min(86400, Math.round(rawTimeoutSecs)))
        : Number.isFinite(rawTimeoutMins) && rawTimeoutMins > 0
        ? Math.max(60, Math.min(86400, Math.round(rawTimeoutMins) * 60))
        : 0;
    const cleanMinutes =
      cleanSeconds >= 60 && cleanSeconds % 60 === 0
        ? Math.min(1440, cleanSeconds / 60)
        : 0;
    const sanitizedConfig: AppAuthConfig = {
      ...config,
      accounts: resolvedAccounts,
      username: primaryAccount ? primaryAccount.username : "",
      passwordHash: primaryAccount ? primaryAccount.passwordHash : null,
      passwordSalt: primaryAccount ? primaryAccount.passwordSalt : null,
      idleTimeoutMinutes: cleanMinutes,
      idleTimeoutSeconds: cleanSeconds,
    };

    try {
      const { error } = await supabase.from("app_config").upsert({
        id: "appAuth",
        data: sanitizedConfig,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      // Only issue initial superuser token if bootstrapping the very first superuser with no prior superuser
      let upgradedToken: string | undefined;
      if (
        prevSuperusers.length === 0 &&
        !guard.authCfg?.enabled &&
        config.enabled &&
        !callerIsPrivileged
      ) {
        const primarySuper =
          config.accounts.find((a) => a.isActive && a.role === "superuser") ||
          config.accounts.find((a) => a.isActive);
        if (primarySuper) {
          upgradedToken = signSessionToken({
            sub: primarySuper.id,
            username: primarySuper.username,
            role: primarySuper.role,
          });
        }
      }

      res.json({ ok: true, config: sanitizedConfig, upgradedToken });
    } catch (err) {
      console.error("PUT /api/supabase/auth-config error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan konfigurasi akun ke Supabase." });
    }
  });

  // License Bundle Read
  app.get("/api/supabase/license-bundle", async (req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { data: licRow, error: licErr } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "developerLicense")
        .maybeSingle();
      if (licErr) throw licErr;

      const orderIdsParam = typeof req.query.orderIds === "string" ? req.query.orderIds : "";
      const orderIds = orderIdsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);

      let myOrders: ActivationOrder[] = [];
      if (orderIds.length > 0) {
        const { data: ordRows } = await supabase
          .from("activation_orders")
          .select("*")
          .in("id", orderIds)
          .order("created_at", { ascending: false });
        myOrders = (ordRows || []).map((r) => mapOrderRowToRecord(r as Record<string, unknown>));
      }

      const codesParam = typeof req.query.codes === "string" ? req.query.codes : "";
      const codeIds = codesParam
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 25);

      const issuedCodeStatuses: Record<string, "UNUSED" | "USED" | "REVOKED" | "DELETED"> = {};
      if (codeIds.length > 0) {
        const { data: statusRows } = await supabase
          .from("activation_codes")
          .select("id,status")
          .in("id", codeIds);
        const foundMap = new Map<string, string>();
        for (const r of statusRows || []) {
          foundMap.set(String((r as { id: string }).id), String((r as { status: string }).status));
        }
        for (const cid of codeIds) {
          const st = foundMap.get(cid);
          issuedCodeStatuses[cid] =
            st === "UNUSED" || st === "USED" || st === "REVOKED" ? st : "DELETED";
        }
      }

      const token = verifySessionToken(req);
      let activationCodes: ActivationCodeRecord[] | undefined;
      let activationOrders: ActivationOrder[] | undefined;

      if (token?.role === "developer") {
        const [allCodesRes, allOrdersRes] = await Promise.all([
          supabase
            .from("activation_codes")
            .select("*")
            .order("created_at", { ascending: false }),
          supabase
            .from("activation_orders")
            .select("*")
            .order("created_at", { ascending: false }),
        ]);
        activationCodes = (allCodesRes.data || []).map((r) =>
          mapCodeRowToRecord(r as Record<string, unknown>)
        );
        activationOrders = (allOrdersRes.data || []).map((r) =>
          mapOrderRowToRecord(r as Record<string, unknown>)
        );
      }

      const rawLicConfig = (licRow?.data || null) as DeveloperLicenseConfig | null;
      const maskedLicConfig =
        rawLicConfig && token?.role !== "developer"
          ? {
              ...rawLicConfig,
              customPinHash:
                rawLicConfig.customPinHash && rawLicConfig.customPinHash.trim()
                  ? REDACTED_DEV_PIN_MARKER
                  : null,
            }
          : rawLicConfig;

      res.json({
        config: maskedLicConfig,
        myOrders,
        issuedCodeStatuses,
        activationCodes,
        activationOrders,
      });
    } catch (err) {
      console.error("GET /api/supabase/license-bundle error:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat lisensi dari Supabase." });
    }
  });

  // Update License Config (Developer Token Required)
  app.put("/api/supabase/license/config", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const { config } = req.body as { config?: DeveloperLicenseConfig };
    if (!config || typeof config !== "object") {
      res.status(400).json({ ok: false, error: "Konfigurasi lisensi tidak valid." });
      return;
    }

    try {
      let configToSave = config;
      if (config.customPinHash === REDACTED_DEV_PIN_MARKER) {
        const existingLic = await getAuthoritativeLicenseConfig("supabase");
        configToSave = {
          ...config,
          customPinHash: existingLic?.customPinHash || null,
        };
      }

      const { error } = await supabase.from("app_config").upsert({
        id: "developerLicense",
        data: configToSave,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("PUT /api/supabase/license/config error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan konfigurasi lisensi." });
    }
  });

  // Redeem Activation Code (One-Time Atomic Update on Supabase)
  app.post("/api/supabase/license/redeem", async (req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const { code, fallbackConfig } = req.body as {
      code?: string;
      fallbackConfig?: DeveloperLicenseConfig;
    };
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
    if (!normalized || normalized.length < 4 || !/^[A-Z0-9_-]+$/.test(normalized)) {
      res.json({
        ok: false,
        message: "Format kode aktivasi tidak valid. Periksa kembali kode Anda.",
      });
      return;
    }

    try {
      const { data: row, error: fetchErr } = await supabase
        .from("activation_codes")
        .select("*")
        .eq("id", normalized)
        .maybeSingle();
      if (fetchErr) throw fetchErr;

      if (!row) {
        res.json({
          ok: false,
          message:
            "Kode aktivasi tidak ditemukan. Pastikan penulisan huruf/angka sudah benar.",
        });
        return;
      }

      const record = mapCodeRowToRecord(row as Record<string, unknown>);
      if (record.status === "USED") {
        res.json({
          ok: false,
          alreadyUsed: true,
          message:
            "Kode aktivasi ini sudah pernah digunakan dan tidak dapat digunakan kembali.",
        });
        return;
      }
      if (record.status === "REVOKED") {
        res.json({
          ok: false,
          message: "Kode aktivasi ini telah dibatalkan/dinonaktifkan oleh Developer.",
        });
        return;
      }

      const { data: licRow } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "developerLicense")
        .maybeSingle();

      const latestConfig = (licRow?.data || fallbackConfig) as DeveloperLicenseConfig;
      const now = new Date();
      const nowIso = now.toISOString();
      const currentLicense = latestConfig.licenseStatus;
      const isLifetime = record.durationType === "lifetime";
      const effectiveUnit: DurationUnit = record.durationUnit || "days";
      const effectiveValue =
        typeof record.durationValue === "number" && record.durationValue > 0
          ? Math.round(record.durationValue)
          : Math.max(1, Math.round(Number(record.durationDays) || 30));

      let nextExpiresAt: string | null = null;
      if (!isLifetime) {
        const durationMs = durationToMsServer(effectiveValue, effectiveUnit);
        const existingExpiryMs = currentLicense?.expiresAt
          ? new Date(currentLicense.expiresAt).getTime()
          : 0;
        const baseMs =
          !currentLicense?.isLifetime && existingExpiryMs > now.getTime()
            ? existingExpiryMs
            : now.getTime();
        nextExpiresAt = new Date(baseMs + durationMs).toISOString();
      }

      const durLabel = formatDurationLabelServer(
        record.durationType,
        effectiveValue,
        effectiveUnit,
        record.durationDays
      );

      // Optimistic concurrency check ensures the same code cannot be redeemed twice concurrently
      const { data: updatedRows, error: updErr } = await supabase
        .from("activation_codes")
        .update({
          status: "USED",
          used_at: nowIso,
          activated_expires_at: nextExpiresAt,
        })
        .eq("id", normalized)
        .eq("status", "UNUSED")
        .select("id");

      if (updErr) throw updErr;
      if (!updatedRows || updatedRows.length === 0) {
        res.json({
          ok: false,
          alreadyUsed: true,
          message:
            "Kode aktivasi ini sudah pernah digunakan dan tidak dapat digunakan kembali.",
        });
        return;
      }

      const nextLicenseStatus: LicenseStatus = {
        isLifetime,
        expiresAt: nextExpiresAt,
        activatedAt: nowIso,
        lastActivatedCode: record.code,
        planLabel:
          record.planName ||
          (isLifetime ? "Aktivasi Permanen" : `Aktivasi ${durLabel}`),
        durationDays: isLifetime ? null : record.durationDays,
        durationUnit: isLifetime ? null : effectiveUnit,
        durationValue: isLifetime ? null : effectiveValue,
      };

      const nextConfig: DeveloperLicenseConfig = {
        ...latestConfig,
        lockMode: "none",
        lockedFeatures: [],
        licenseStatus: nextLicenseStatus,
        updatedAt: nowIso,
      };

      const { error: saveLicErr } = await supabase.from("app_config").upsert({
        id: "developerLicense",
        data: nextConfig,
        updated_at: nowIso,
      });
      if (saveLicErr) throw saveLicErr;

      res.json({
        ok: true,
        config: nextConfig,
        message: isLifetime
          ? "Selamat! Aplikasi berhasil diaktivasi secara Permanen dan seluruh fitur telah dibuka."
          : `Aktivasi berhasil! Masa aktif aplikasi diperpanjang ${durLabel} dan seluruh fitur terbuka.`,
      });
    } catch (err) {
      console.error("POST /api/supabase/license/redeem error:", err);
      res.status(500).json({ ok: false, message: "Gagal memproses aktivasi pada Supabase." });
    }
  });

  // Create Activation Codes Batch (Developer Token Required)
  app.post("/api/supabase/license/codes", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const { records } = req.body as { records?: ActivationCodeRecord[] };
    if (!Array.isArray(records) || records.length === 0 || records.length > 20) {
      res.status(400).json({ ok: false, error: "Daftar kode aktivasi tidak valid." });
      return;
    }

    try {
      const rows = records.map(mapCodeRecordToRow);
      const { error } = await supabase.from("activation_codes").insert(rows);
      if (error) throw error;
      res.json({ ok: true, records });
    } catch (err) {
      console.error("POST /api/supabase/license/codes error:", err);
      res.status(500).json({ ok: false, error: "Gagal membuat kode aktivasi di Supabase." });
    }
  });

  app.patch("/api/supabase/license/codes/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const codeId = req.params.id;
    const { status } = req.body as { status?: string };
    if (status !== "UNUSED" && status !== "REVOKED") {
      res.status(400).json({ ok: false, error: "Status kode tidak valid." });
      return;
    }

    try {
      const { data: existing } = await supabase
        .from("activation_codes")
        .select("status")
        .eq("id", codeId)
        .maybeSingle();
      if (!existing) {
        res.status(404).json({ ok: false, error: "Kode tidak ditemukan." });
        return;
      }
      if ((existing as { status: string }).status === "USED") {
        res.status(400).json({
          ok: false,
          error: "Kode aktivasi yang sudah dipakai tidak dapat diubah statusnya.",
        });
        return;
      }

      const { error } = await supabase
        .from("activation_codes")
        .update({ status })
        .eq("id", codeId);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("PATCH /api/supabase/license/codes error:", err);
      res.status(500).json({ ok: false, error: "Gagal mengubah status kode aktivasi." });
    }
  });

  app.delete("/api/supabase/license/codes/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("activation_codes")
        .delete()
        .eq("id", req.params.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/license/codes error:", err);
      res.status(500).json({ ok: false, error: "Gagal menghapus kode aktivasi." });
    }
  });

  // Create Package Order (User action, server-computed pricing & auto-fulfill for Rp 0)
  app.post("/api/supabase/license/orders", async (req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const {
      planId,
      buyerName,
      buyerWhatsapp,
      buyerEmail,
      paymentMethod,
      paymentNote,
      fallbackConfig,
    } = req.body as {
      planId?: string;
      buyerName?: string;
      buyerWhatsapp?: string;
      buyerEmail?: string;
      paymentMethod?: string;
      paymentNote?: string;
      fallbackConfig?: DeveloperLicenseConfig;
    };

    try {
      const { data: licRow } = await supabase
        .from("app_config")
        .select("data")
        .eq("id", "developerLicense")
        .maybeSingle();

      const licCfg = (licRow?.data || fallbackConfig) as DeveloperLicenseConfig | undefined;
      const plan = licCfg?.pricingPlans?.find((p) => p.id === planId && p.isActive);
      if (!plan || !licCfg) {
        res.status(400).json({
          ok: false,
          error: "Paket aktivasi yang dipilih tidak tersedia atau sudah dinonaktifkan.",
        });
        return;
      }

      const cleanBuyer = (buyerName || "").trim().slice(0, 120);
      const cleanWa = (buyerWhatsapp || "").trim().slice(0, 40);
      const cleanEmail = (buyerEmail || "").trim().slice(0, 160);
      const cleanNote = (paymentNote || "").trim().slice(0, 300);

      // Recompute pricing on server so free/discount amounts cannot be forged
      const basePrice = Math.max(0, Math.round(plan.basePrice || 0));
      const planDisc = Math.min(100, Math.max(0, Number(plan.discountPercent) || 0));
      let globalDisc = 0;
      let isPromoApplied = false;
      if (licCfg.globalPromo?.active && Number(licCfg.globalPromo.discountPercent) > 0) {
        const endIso = licCfg.globalPromo.endDate;
        const notExpired =
          !endIso || new Date(`${endIso}T23:59:59`).getTime() >= Date.now();
        if (notExpired) {
          globalDisc = Math.min(100, Math.max(0, Number(licCfg.globalPromo.discountPercent) || 0));
          isPromoApplied = true;
        }
      }
      const afterPlan = Math.round(basePrice * (1 - planDisc / 100));
      const finalPrice = Math.max(0, Math.round(afterPlan * (1 - globalDisc / 100)));
      const effectiveDiscount =
        basePrice > 0 ? Math.round((1 - finalPrice / basePrice) * 100) : planDisc;

      const isFreePackage = finalPrice === 0;
      if (!cleanBuyer) {
        res.status(400).json({ ok: false, error: "Nama pembeli atau nama usaha wajib diisi." });
        return;
      }
      if (!isFreePackage && !cleanWa && !cleanEmail) {
        res.status(400).json({
          ok: false,
          error: "Isi minimal Nomor WhatsApp atau Email agar kode aktivasi dapat dikirim.",
        });
        return;
      }

      const isLifetime = plan.durationType === "lifetime";
      const durationUnit: DurationUnit = isLifetime ? "days" : plan.durationUnit || "days";
      const durationValue = isLifetime
        ? 0
        : typeof plan.durationValue === "number" && plan.durationValue > 0
        ? Math.round(plan.durationValue)
        : Math.max(1, Math.round(plan.durationDays || 30));
      const durationDays = calculateDurationDaysApproxServer(
        plan.durationType,
        durationValue,
        durationUnit
      );

      const nowIso = new Date().toISOString();
      const orderId = `ord-${crypto.randomBytes(6).toString("hex")}`;
      const orderNumber = `ORD-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto
        .randomBytes(2)
        .toString("hex")
        .toUpperCase()}`;
      const promoNote = [
        plan.promoLabel,
        isPromoApplied ? licCfg.globalPromo.badge : "",
      ]
        .filter(Boolean)
        .join(" + ")
        .slice(0, 150);

      const autoFulfill = isFreePackage || Boolean(licCfg.autoFulfillOrders);
      const effectivePaymentMethod = isFreePackage
        ? "Gratis (Rp 0)"
        : (paymentMethod || "").trim().slice(0, 80) || "Transfer Bank";

      if (autoFulfill) {
        const issuedCode = generateActivationCodeServer("AF");
        const codeRecord: ActivationCodeRecord = {
          id: issuedCode,
          code: issuedCode,
          durationType: plan.durationType,
          durationDays,
          durationUnit,
          durationValue,
          planName: plan.name.slice(0, 120),
          basePrice,
          discountPercent: effectiveDiscount,
          finalPrice,
          promoNote,
          buyerNote: `${cleanBuyer} (${orderNumber})`.slice(0, 150),
          status: "UNUSED",
          createdAt: nowIso,
          usedAt: null,
          activatedExpiresAt: null,
        };

        const orderRecord: ActivationOrder = {
          id: orderId,
          orderNumber,
          planId: plan.id.slice(0, 64),
          planName: plan.name.slice(0, 120),
          durationType: plan.durationType,
          durationDays,
          durationUnit,
          durationValue,
          basePrice,
          discountPercent: effectiveDiscount,
          finalPrice,
          promoNote,
          buyerName: cleanBuyer,
          buyerWhatsapp: cleanWa,
          buyerEmail: cleanEmail,
          paymentMethod: effectivePaymentMethod,
          paymentNote: cleanNote,
          status: "APPROVED",
          issuedCode,
          adminNote: isFreePackage
            ? "Kode aktivasi sekali pakai diterbitkan otomatis (paket gratis Rp 0 tanpa verifikasi)."
            : "Kode aktivasi sekali pakai diterbitkan otomatis setelah pembelian paket.",
          createdAt: nowIso,
          processedAt: nowIso,
        };

        const { error: codeErr } = await supabase
          .from("activation_codes")
          .insert(mapCodeRecordToRow(codeRecord));
        if (codeErr) throw codeErr;

        const { error: ordErr } = await supabase
          .from("activation_orders")
          .insert(mapOrderRecordToRow(orderRecord));
        if (ordErr) throw ordErr;

        res.json({ ok: true, order: orderRecord });
        return;
      }

      const pendingOrder: ActivationOrder = {
        id: orderId,
        orderNumber,
        planId: plan.id.slice(0, 64),
        planName: plan.name.slice(0, 120),
        durationType: plan.durationType,
        durationDays,
        durationUnit,
        durationValue,
        basePrice,
        discountPercent: effectiveDiscount,
        finalPrice,
        promoNote,
        buyerName: cleanBuyer,
        buyerWhatsapp: cleanWa,
        buyerEmail: cleanEmail,
        paymentMethod: effectivePaymentMethod,
        paymentNote: cleanNote,
        status: "PENDING",
        issuedCode: null,
        adminNote: "",
        createdAt: nowIso,
        processedAt: null,
      };

      const { error: ordErr } = await supabase
        .from("activation_orders")
        .insert(mapOrderRecordToRow(pendingOrder));
      if (ordErr) throw ordErr;

      res.json({ ok: true, order: pendingOrder });
    } catch (err) {
      console.error("POST /api/supabase/license/orders error:", err);
      res.status(500).json({ ok: false, error: "Gagal memproses pesanan paket di Supabase." });
    }
  });

  // Approve / Reject Order (Developer Token Required)
  app.patch("/api/supabase/license/orders/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const orderId = req.params.id;
    const { action, adminNote } = req.body as {
      action?: "approve" | "reject";
      adminNote?: string;
    };

    try {
      const { data: ordRow, error: fetchErr } = await supabase
        .from("activation_orders")
        .select("*")
        .eq("id", orderId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!ordRow) {
        res.status(404).json({ ok: false, error: "Data pesanan tidak ditemukan." });
        return;
      }
      const order = mapOrderRowToRecord(ordRow as Record<string, unknown>);
      if (order.status !== "PENDING") {
        res.status(400).json({ ok: false, error: "Pesanan ini sudah diproses sebelumnya." });
        return;
      }

      const nowIso = new Date().toISOString();

      if (action === "approve") {
        let code = generateActivationCodeServer("AF");
        for (let i = 0; i < 6; i++) {
          const { data: dup } = await supabase
            .from("activation_codes")
            .select("id")
            .eq("id", code)
            .maybeSingle();
          if (!dup) break;
          code = generateActivationCodeServer("AF");
        }

        const codeRecord: ActivationCodeRecord = {
          id: code,
          code,
          durationType: order.durationType,
          durationDays: order.durationDays,
          durationUnit: order.durationUnit,
          durationValue: order.durationValue,
          planName: order.planName,
          basePrice: order.basePrice,
          discountPercent: order.discountPercent,
          finalPrice: order.finalPrice,
          promoNote: order.promoNote,
          buyerNote: `${order.buyerName} (${order.orderNumber})`.slice(0, 150),
          status: "UNUSED",
          createdAt: nowIso,
          usedAt: null,
          activatedExpiresAt: null,
        };

        const { error: insErr } = await supabase
          .from("activation_codes")
          .insert(mapCodeRecordToRow(codeRecord));
        if (insErr) throw insErr;

        const { error: updErr } = await supabase
          .from("activation_orders")
          .update({
            status: "APPROVED",
            issued_code: code,
            admin_note: (
              adminNote?.trim() ||
              "Pembayaran terverifikasi. Silakan gunakan kode aktivasi di atas."
            ).slice(0, 300),
            processed_at: nowIso,
          })
          .eq("id", orderId);
        if (updErr) throw updErr;

        res.json({ ok: true, issuedCode: code });
        return;
      }

      if (action === "reject") {
        const { error: updErr } = await supabase
          .from("activation_orders")
          .update({
            status: "REJECTED",
            admin_note: (
              adminNote?.trim() ||
              "Pesanan ditolak atau bukti pembayaran belum sesuai."
            ).slice(0, 300),
            processed_at: nowIso,
          })
          .eq("id", orderId);
        if (updErr) throw updErr;

        res.json({ ok: true });
        return;
      }

      res.status(400).json({ ok: false, error: "Aksi pesanan tidak valid." });
    } catch (err) {
      console.error("PATCH /api/supabase/license/orders error:", err);
      res.status(500).json({ ok: false, error: "Gagal memproses pesanan di Supabase." });
    }
  });

  app.delete("/api/supabase/license/orders/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("activation_orders")
        .delete()
        .eq("id", req.params.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/license/orders error:", err);
      res.status(500).json({ ok: false, error: "Gagal menghapus pesanan di Supabase." });
    }
  });

  const isDeveloperActivityLogPayload = (
    entry?: Partial<ActivityLogEntry> | null
  ): boolean => {
    if (!entry) return false;
    const action = String(entry.action || "").trim().toUpperCase();
    const actorUsername = String(entry.actorUsername || "").trim().toLowerCase();
    const actorRole = String((entry as { actorRole?: unknown }).actorRole || "")
      .trim()
      .toLowerCase();
    return (
      action.startsWith("DEV_") ||
      action.startsWith("DEVELOPER_") ||
      actorRole === "developer" ||
      actorUsername === "developer"
    );
  };

  // Activity Logs (Superuser-only read/delete; open write for non-developer logging events)
  app.get("/api/supabase/activity-logs", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const rawLimit = Number(req.query.limit) || 200;
    const limitCount = Math.min(2000, Math.max(10, Math.round(rawLimit)));

    try {
      const { data, error } = await supabase
        .from("activity_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limitCount);
      if (error) throw error;

      const logs = (data || [])
        .map((r) => mapLogRowToEntry(r as Record<string, unknown>))
        .filter((entry) => !isDeveloperActivityLogPayload(entry));
      res.json({ logs });
    } catch (err) {
      console.error("GET /api/supabase/activity-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat log aktivitas dari Supabase." });
    }
  });

  app.post("/api/supabase/activity-logs", async (req: Request, res: Response) => {
    if (!allowPublicLogWrite(req)) {
      res.status(429).json({ ok: false, error: "Terlalu banyak permintaan log. Coba sesaat lagi." });
      return;
    }

    const token = verifySessionToken(req);
    const entry = req.body as ActivityLogEntry;
    if (!entry || !entry.id || !entry.title || !entry.actorUsername) {
      res.status(400).json({ ok: false, error: "Format entri log aktivitas tidak valid." });
      return;
    }

    if (token?.role === "developer" || isDeveloperActivityLogPayload(entry)) {
      res.json({ ok: true, skipped: true });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("activity_logs")
        .insert(mapLogEntryToRow(entry));
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("POST /api/supabase/activity-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan log aktivitas ke Supabase." });
    }
  });

  app.delete("/api/supabase/activity-logs/:id", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("activity_logs")
        .delete()
        .eq("id", req.params.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/activity-logs/:id error:", err);
      res.status(500).json({ ok: false, error: "Gagal menghapus catatan log." });
    }
  });

  app.delete("/api/supabase/activity-logs", async (req: Request, res: Response) => {
    const guard = await requireSuperuserOrWorkspace(req, res);
    if (!guard.ok) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("activity_logs")
        .delete()
        .neq("id", "__never_match__");
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/activity-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal membersihkan log aktivitas." });
    }
  });

  const VALID_ERROR_SOURCES = new Set<ErrorLogSource>([
    "CLIENT_RUNTIME",
    "PROMISE_REJECTION",
    "REACT_BOUNDARY",
    "CONSOLE_ERROR",
    "FIREBASE",
    "NETWORK_API",
    "SERVER_API",
    "MANUAL",
  ]);
  const VALID_ERROR_SEVERITIES = new Set<ErrorLogSeverity>(["CRITICAL", "ERROR", "WARNING"]);
  const VALID_ERROR_STATUSES = new Set<ErrorLogStatus>(["OPEN", "RESOLVED"]);

  function mapErrorLogEntryToRow(entry: ErrorLogEntry) {
    const safeSource: ErrorLogSource = VALID_ERROR_SOURCES.has(entry.source)
      ? entry.source
      : "CLIENT_RUNTIME";
    const safeSeverity: ErrorLogSeverity = VALID_ERROR_SEVERITIES.has(entry.severity)
      ? entry.severity
      : "ERROR";
    const safeStatus: ErrorLogStatus = VALID_ERROR_STATUSES.has(entry.status)
      ? entry.status
      : "OPEN";
    const nowIso = new Date().toISOString();
    return {
      id: String(entry.id || "").slice(0, 64),
      source: safeSource,
      severity: safeSeverity,
      status: safeStatus,
      error_name: sanitizeSensitiveLogText(entry.errorName || "Error", 120),
      message: sanitizeSensitiveLogText(entry.message || "Unknown error", 1000),
      stack_trace: sanitizeSensitiveLogText(entry.stackTrace || "", 5000),
      component_stack: sanitizeSensitiveLogText(entry.componentStack || "", 2500),
      page_url: sanitizeSensitiveLogText(entry.pageUrl || "", 500),
      route_view: String(entry.routeView || "").slice(0, 120),
      database_provider: entry.databaseProvider === "supabase" ? "supabase" : "firebase",
      actor_username: String(entry.actorUsername || "").slice(0, 80),
      actor_role: String(entry.actorRole || "").slice(0, 40),
      user_agent: String(entry.userAgent || "").slice(0, 400),
      viewport: String(entry.viewport || "").slice(0, 80),
      extra_data: sanitizeSensitiveLogText(entry.extraData || "", 3000),
      breadcrumbs: sanitizeSensitiveLogText(entry.breadcrumbs || "", 2000),
      troubleshooting_hint: sanitizeSensitiveLogText(entry.troubleshootingHint || "", 1000),
      fingerprint: String(entry.fingerprint || entry.id || "err").slice(0, 120),
      occurrence_count: Math.min(
        1000000,
        Math.max(1, Math.round(Number(entry.occurrenceCount) || 1))
      ),
      developer_note: String(entry.developerNote || "").slice(0, 500),
      resolved_at: entry.resolvedAt ? String(entry.resolvedAt).slice(0, 64) : null,
      created_at: String(entry.createdAt || nowIso).slice(0, 64),
      last_occurred_at: String(entry.lastOccurredAt || entry.createdAt || nowIso).slice(0, 64),
    };
  }

  function mapErrorLogRowToEntry(row: Record<string, unknown>): ErrorLogEntry {
    const rawSource = String(row.source || "CLIENT_RUNTIME") as ErrorLogSource;
    const rawSeverity = String(row.severity || "ERROR") as ErrorLogSeverity;
    const rawStatus = String(row.status || "OPEN") as ErrorLogStatus;
    return {
      id: String(row.id || ""),
      source: VALID_ERROR_SOURCES.has(rawSource) ? rawSource : "CLIENT_RUNTIME",
      severity: VALID_ERROR_SEVERITIES.has(rawSeverity) ? rawSeverity : "ERROR",
      status: VALID_ERROR_STATUSES.has(rawStatus) ? rawStatus : "OPEN",
      errorName: String(row.error_name || "Error"),
      message: String(row.message || ""),
      stackTrace: String(row.stack_trace || ""),
      componentStack: String(row.component_stack || ""),
      pageUrl: String(row.page_url || ""),
      routeView: String(row.route_view || ""),
      databaseProvider: row.database_provider === "supabase" ? "supabase" : "firebase",
      actorUsername: String(row.actor_username || ""),
      actorRole: String(row.actor_role || ""),
      userAgent: String(row.user_agent || ""),
      viewport: String(row.viewport || ""),
      extraData: String(row.extra_data || ""),
      breadcrumbs: String(row.breadcrumbs || ""),
      troubleshootingHint: String(row.troubleshooting_hint || ""),
      fingerprint: String(row.fingerprint || ""),
      occurrenceCount: Math.max(1, Number(row.occurrence_count) || 1),
      developerNote: String(row.developer_note || ""),
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at || ""),
      lastOccurredAt: String(row.last_occurred_at || row.created_at || ""),
    };
  }

  let attemptedErrorLogsDdl = false;
  async function tryAutoCreateErrorLogsTable(): Promise<boolean> {
    const envCfg = getSupabaseEnvConfig();
    if (!envCfg.dbUrl) return false;
    const pool = new Pool({
      connectionString: envCfg.dbUrl,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
    });
    try {
      await pool.query(SUPABASE_ERROR_LOGS_DDL);
      return true;
    } catch {
      return false;
    } finally {
      await pool.end().catch(() => {});
    }
  }

  // Developer-only Error Logs (Supabase)
  app.get("/api/supabase/error-logs", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const rawLimit = Number(req.query.limit) || 200;
    const limitCount = Math.min(1000, Math.max(10, Math.round(rawLimit)));

    try {
      let { data, error } = await supabase
        .from("error_logs")
        .select("*")
        .order("last_occurred_at", { ascending: false })
        .limit(limitCount);

      if (error && isMissingTableError(error.message) && !attemptedErrorLogsDdl) {
        attemptedErrorLogsDdl = true;
        const created = await tryAutoCreateErrorLogsTable();
        if (created) {
          const retry = await supabase
            .from("error_logs")
            .select("*")
            .order("last_occurred_at", { ascending: false })
            .limit(limitCount);
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        if (isMissingTableError(error.message)) {
          res.json({ logs: [], tableMissing: true });
          return;
        }
        throw error;
      }

      const logs = (data || []).map((r) =>
        mapErrorLogRowToEntry(r as Record<string, unknown>)
      );
      res.json({ logs, tableMissing: false });
    } catch (err) {
      console.error("GET /api/supabase/error-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat log error dari Supabase." });
    }
  });

  app.post("/api/supabase/error-logs", async (req: Request, res: Response) => {
    if (!allowPublicLogWrite(req)) {
      res.status(429).json({ ok: false, error: "Batas pengiriman log error tercapai. Tunggu 1 menit." });
      return;
    }

    const entry = req.body as ErrorLogEntry;
    if (!entry || !entry.id || !entry.message) {
      res.status(400).json({ ok: false, error: "Format entri log error tidak valid." });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const row = mapErrorLogEntryToRow(entry);
      let { error } = await supabase
        .from("error_logs")
        .upsert(row, { onConflict: "id" });

      if (error && isMissingTableError(error.message) && !attemptedErrorLogsDdl) {
        attemptedErrorLogsDdl = true;
        const created = await tryAutoCreateErrorLogsTable();
        if (created) {
          const retry = await supabase
            .from("error_logs")
            .upsert(row, { onConflict: "id" });
          error = retry.error;
        }
      }

      if (error) {
        if (isMissingTableError(error.message)) {
          res.json({ ok: false, tableMissing: true });
          return;
        }
        throw error;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error("POST /api/supabase/error-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan log error ke Supabase." });
    }
  });

  app.post("/api/supabase/error-logs/init", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const envCfg = getSupabaseEnvConfig();
    if (!envCfg.dbUrl) {
      res.status(400).json({
        ok: false,
        error:
          "Koneksi PostgreSQL langsung (SUPABASE_DB_URL / SUPABASE_DB_PASSWORD) belum disetel. Salin script SQL tabel error_logs lalu jalankan di Supabase SQL Editor.",
      });
      return;
    }

    const created = await tryAutoCreateErrorLogsTable();
    if (!created) {
      res.status(500).json({
        ok: false,
        error: "Gagal membuat tabel error_logs di PostgreSQL.",
      });
      return;
    }

    res.json({
      ok: true,
      message: "Tabel error_logs berhasil dibuat / diverifikasi di Supabase.",
    });
  });

  app.patch("/api/supabase/error-logs/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const body = (req.body || {}) as {
      status?: ErrorLogStatus;
      developerNote?: string;
      resolvedAt?: string | null;
    };
    const nextStatus: ErrorLogStatus = body.status === "RESOLVED" ? "RESOLVED" : "OPEN";

    try {
      const { error } = await supabase
        .from("error_logs")
        .update({
          status: nextStatus,
          developer_note: String(body.developerNote || "").slice(0, 500),
          resolved_at: body.resolvedAt ? String(body.resolvedAt).slice(0, 64) : null,
        })
        .eq("id", req.params.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("PATCH /api/supabase/error-logs/:id error:", err);
      res.status(500).json({ ok: false, error: "Gagal memperbarui status log error." });
    }
  });

  app.delete("/api/supabase/error-logs/:id", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    try {
      const { error } = await supabase
        .from("error_logs")
        .delete()
        .eq("id", req.params.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/error-logs/:id error:", err);
      res.status(500).json({ ok: false, error: "Gagal menghapus log error." });
    }
  });

  app.delete("/api/supabase/error-logs", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ ok: false, error: "Supabase belum dikonfigurasi." });
      return;
    }

    const onlyResolved = String(req.query.status || "").toUpperCase() === "RESOLVED";
    try {
      const queryBuilder = supabase.from("error_logs").delete();
      const { error } = onlyResolved
        ? await queryBuilder.eq("status", "RESOLVED")
        : await queryBuilder.neq("id", "__never_match__");
      if (error) throw error;
      res.json({ ok: true });
    } catch (err) {
      console.error("DELETE /api/supabase/error-logs error:", err);
      res.status(500).json({ ok: false, error: "Gagal membersihkan log error." });
    }
  });

  // ============================================================================
  // Developer Comprehensive Security Audit Endpoint
  // ============================================================================

  app.get("/api/developer/security-audit", async (req: Request, res: Response) => {
    const devToken = requireDeveloperToken(req, res);
    if (!devToken) return;

    try {
      const engine = await getActiveEngineConfig();
      const [authCfg, licenseCfg] = await Promise.all([
        getAuthoritativeAppAuth(engine.activeProvider),
        getAuthoritativeLicenseConfig(engine.activeProvider),
      ]);
      const envCfg = getSupabaseEnvConfig();
      const supabaseAdmin = getSupabaseAdmin();

      const report = buildServerSecurityAudit({
        rootDir: __dirname,
        activeProvider: engine.activeProvider,
        firebaseProjectId: firebaseConfig.projectId,
        authCfg,
        licenseCfg,
        sessionSecretConfigured: SESSION_SECRET_CONFIGURED,
        trustProxyEnabled: Boolean(app.get("trust proxy")),
        supabaseConfigured: Boolean(supabaseAdmin),
        supabasePgConfigured: Boolean(envCfg.dbUrl),
      });

      res.json({ ok: true, report });
    } catch (err) {
      console.error("GET /api/developer/security-audit error:", err);
      res.status(500).json({
        ok: false,
        error: "Gagal menjalankan pemindaian audit keamanan pada server.",
      });
    }
  });

  // ============================================================================
  // Vite Middleware (Dev) or Static Assets (Prod)
  // ============================================================================

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === "true" ? null : undefined,
      },
      appType: "spa",
    });

    // In Vite 6 middlewareMode with hmr: false, Vite still injects /@vite/client
    // with hmrPort=24678, which attempts a failing wss://...:24678 connection and throws
    // "Error: WebSocket closed without opened." when behind a proxy without WS upgrade.
    // Intercept /@vite/client and swap the WebSocket transport for a no-op transport while
    // preserving all Vite client exports (createHotContext, updateStyle, removeStyle, etc.).
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = vite.environments?.client
          ? await vite.environments.client.transformRequest("/@vite/client")
          : await vite.transformRequest("/@vite/client");
        if (!result?.code) {
          next();
          return;
        }
        const hmrTransportRegex =
          /const transport = normalizeModuleRunnerTransport\(\s*\(\(\) => \{[\s\S]*?send\(data\)\s*\{\s*wsTransport\.send\(data\);\s*\}\s*\};\s*\}\)\(\)\s*\);/;
        let patchedCode = result.code;
        if (hmrTransportRegex.test(patchedCode)) {
          patchedCode = patchedCode.replace(
            hmrTransportRegex,
            "const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });"
          );
        } else {
          patchedCode = patchedCode
            .replace(
              "transport.connect(createHMRHandler(handleMessage));",
              "/* HMR WebSocket disabled */"
            )
            .replace(
              'throw new Error("send was called before connect");',
              "return;"
            );
        }
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(patchedCode);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
