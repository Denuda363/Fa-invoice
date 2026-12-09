import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";
import { db } from "../firebase";
import {
  DatabaseProvider,
  ErrorLogEntry,
  ErrorLogSeverity,
  ErrorLogSource,
  ErrorLogStatus,
} from "../types";
import {
  getCurrentDatabaseProvider,
  getPreferredAuthToken,
  setApiFetchTransport,
} from "./authSessionBridge";

export const ERROR_LOGS_COLLECTION = "errorLogs";
const LOCAL_ERROR_LOGS_KEY = "af_faktur_error_logs_v1";
const MAX_LOCAL_ERROR_LOGS = 80;
const MAX_BREADCRUMBS = 14;
const DEDUP_WINDOW_MS = 30000;

interface BreadcrumbItem {
  time: string;
  text: string;
}

let activeViewName = "DASHBOARD";
let activeUsername = "Pengguna (Tanpa Login)";
let activeRole = "guest";
let isInstalled = false;
let isInternalWriteInProgress = false;

const nativeFetch: typeof window.fetch | null =
  typeof window !== "undefined" && typeof window.fetch === "function"
    ? window.fetch.bind(window)
    : null;
const nativeConsoleError: (...args: unknown[]) => void =
  typeof console !== "undefined" && typeof console.error === "function"
    ? console.error.bind(console)
    : () => {};

const breadcrumbBuffer: BreadcrumbItem[] = [];
const recentFingerprints = new Map<
  string,
  { id: string; lastTs: number; count: number }
>();
const localListeners = new Set<() => void>();

function notifyLocalListeners() {
  localListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function onErrorLogsChanged(listener: () => void): () => void {
  localListeners.add(listener);
  return () => {
    localListeners.delete(listener);
  };
}

export function setErrorLoggerView(view: string): void {
  const clean = String(view || "").trim().slice(0, 120) || "DASHBOARD";
  if (activeViewName !== clean) {
    activeViewName = clean;
    recordErrorBreadcrumb(`Navigasi -> ${clean}`);
  }
}

export function setErrorLoggerActor(username: string, role: string): void {
  activeUsername = String(username || "").trim().slice(0, 80) || "Pengguna (Tanpa Login)";
  activeRole = String(role || "").trim().slice(0, 40) || "guest";
}

export function recordErrorBreadcrumb(text: string): void {
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
  if (!clean) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  breadcrumbBuffer.push({ time: `${hh}:${mm}:${ss}`, text: clean });
  if (breadcrumbBuffer.length > MAX_BREADCRUMBS) {
    breadcrumbBuffer.splice(0, breadcrumbBuffer.length - MAX_BREADCRUMBS);
  }
}

function getBreadcrumbsText(): string {
  return breadcrumbBuffer
    .map((b) => `[${b.time}] ${b.text}`)
    .join("\n")
    .slice(0, 2000);
}

function redactSensitiveText(input: string): string {
  return input
    .replace(/(password|pin|token|secret|authorization|service_role)\s*[:=]\s*["']?[^"'\s,}]+["']?/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]");
}

function safeSerialize(value: unknown, maxLen = 2800): string {
  if (value === undefined || value === null) return "";
  try {
    if (typeof value === "string") {
      return redactSensitiveText(value).slice(0, maxLen);
    }
    if (value instanceof Error) {
      return redactSensitiveText(
        JSON.stringify(
          {
            name: value.name,
            message: value.message,
            stack: value.stack,
          },
          null,
          2
        )
      ).slice(0, maxLen);
    }
    return redactSensitiveText(JSON.stringify(value, null, 2)).slice(0, maxLen);
  } catch {
    return redactSensitiveText(String(value)).slice(0, maxLen);
  }
}

export function diagnoseTroubleshootingHint(
  source: ErrorLogSource,
  errorName: string,
  message: string,
  extraData: string
): string {
  const haystack = `${errorName} ${message} ${extraData}`.toLowerCase();

  if (
    haystack.includes("missing or insufficient permissions") ||
    haystack.includes("permission-denied") ||
    haystack.includes("permission_denied")
  ) {
    return "Akses Firestore ditolak oleh Security Rules. Periksa kesesuaian payload dengan firestore.rules (daftar field hasOnly/hasAll, batas maxLength, tipe data) atau pastikan aturan Firestore terbaru sudah di-deploy.";
  }

  if (haystack.includes("quota exceeded") || haystack.includes("resource-exhausted")) {
    return "Kuota harian gratis Firestore terlampaui. Audit penggunaan onSnapshot, kurangi polling/write berulang, atau tingkatkan paket Firebase.";
  }

  if (
    haystack.includes("pgrst205") ||
    haystack.includes("42p01") ||
    haystack.includes("does not exist") ||
    haystack.includes("could not find the table")
  ) {
    return "Tabel Supabase yang dibutuhkan belum tersedia atau schema cache belum segar. Buka Pengaturan -> Database, cek tabel yang kurang, lalu jalankan Inisialisasi Otomatis atau salin script SQL di Supabase SQL Editor.";
  }

  if (
    haystack.includes("chunkloaderror") ||
    haystack.includes("dynamically imported module") ||
    haystack.includes("loading chunk")
  ) {
    return "Bundle JS gagal dimuat (biasanya karena cache lama setelah pembaruan versi). Lakukan hard refresh browser (Ctrl+Shift+R) atau bersihkan cache PWA/Service Worker.";
  }

  if (
    haystack.includes("failed to fetch") ||
    haystack.includes("networkerror") ||
    haystack.includes("the client is offline") ||
    haystack.includes("econnrefused") ||
    haystack.includes("timeout")
  ) {
    return "Koneksi jaringan ke server API atau database terputus / timeout. Periksa koneksi internet perangkat, pastikan server Express berjalan di port 3000, dan cek konfigurasi endpoint.";
  }

  if (haystack.includes("quotaexceedederror")) {
    return "Kapasitas penyimpanan lokal browser (localStorage) penuh. Hapus cache lama atau hindari menyimpan gambar/file base64 berukuran besar di localStorage.";
  }

  if (
    haystack.includes("which has only a getter") ||
    haystack.includes("cannot assign to read only property") ||
    haystack.includes("cannot set property")
  ) {
    return "Properti global browser (seperti window.fetch) bersifat getter-only atau read-only pada runtime ini. Gunakan pengecekan Object.getOwnPropertyDescriptor dan Object.defineProperty dalam blok try/catch sebagai pengganti assignment langsung (=).";
  }

  if (
    haystack.includes("cannot read properties of null") ||
    haystack.includes("cannot read properties of undefined") ||
    haystack.includes("is not a function") ||
    haystack.includes("is not iterable")
  ) {
    return "Kesalahan akses properti pada nilai null/undefined atau tipe data tidak sesuai ekspektasi. Periksa baris teratas Stack Trace & Component Stack lalu tambahkan optional chaining (?.) atau fallback default.";
  }

  if (source === "REACT_BOUNDARY") {
    return "Terjadi error saat proses render komponen React. Periksa Component Stack untuk menemukan komponen spesifik, lalu cek props/state yang bernilai null atau format tanggal/angka invalid.";
  }

  if (source === "NETWORK_API" || source === "SERVER_API") {
    if (haystack.includes("http 401") || haystack.includes("http 403")) {
      return "Otorisasi API ditolak (401/403). Token sesi login atau token Mode Developer mungkin kedaluwarsa atau belum dikirim pada header Authorization.";
    }
    if (haystack.includes("http 5")) {
      return "Terjadi kegagalan internal pada server Express/Supabase (HTTP 5xx). Periksa detail body respons pada Extra Data dan log konsol server.";
    }
    return "Permintaan API mengembalikan status gagal. Periksa endpoint URL, method, payload request, dan respons server pada bagian Extra Data.";
  }

  if (source === "PROMISE_REJECTION") {
    return "Operasi asynchronous (Promise) ditolak tanpa blok try/catch. Tambahkan penanganan try/catch dan feedback error yang jelas untuk pengguna.";
  }

  return "Periksa Stack Trace, Jejak Aktivitas (Breadcrumbs), dan Extra Data untuk mereproduksi langkah pengguna sebelum error terjadi.";
}

function buildFingerprint(source: ErrorLogSource, errorName: string, message: string): string {
  const normMsg = message
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, "<id>")
    .replace(/\d{4}-\d{2}-\d{2}t\d{2}:\d{2}:\d{2}[^ ]*/gi, "<ts>")
    .replace(/\d+/g, "#")
    .trim()
    .slice(0, 72);
  return `${source}:${errorName.slice(0, 24)}:${normMsg}`.slice(0, 120);
}

function loadLocalErrorLogs(): ErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_ERROR_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ErrorLogEntry => Boolean(item && item.id && item.message));
  } catch {
    return [];
  }
}

function saveLocalErrorLogs(entries: ErrorLogEntry[]): void {
  try {
    localStorage.setItem(
      LOCAL_ERROR_LOGS_KEY,
      JSON.stringify(entries.slice(0, MAX_LOCAL_ERROR_LOGS))
    );
  } catch {
    // ignore storage quota errors inside error logger
  }
}

function upsertLocalErrorLog(entry: ErrorLogEntry): void {
  const current = loadLocalErrorLogs();
  const idx = current.findIndex((item) => item.id === entry.id);
  const next =
    idx >= 0
      ? current.map((item, i) => (i === idx ? entry : item))
      : [entry, ...current];
  next.sort((a, b) => (b.lastOccurredAt || b.createdAt).localeCompare(a.lastOccurredAt || a.createdAt));
  saveLocalErrorLogs(next.slice(0, MAX_LOCAL_ERROR_LOGS));
  notifyLocalListeners();
}

export interface ReportErrorInput {
  source: ErrorLogSource;
  severity?: ErrorLogSeverity;
  errorName?: string;
  message: string;
  stackTrace?: string;
  componentStack?: string;
  extra?: unknown;
}

function getViewportSummary(): string {
  if (typeof window === "undefined") return "server";
  const onlineStr = typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "online";
  return `${window.innerWidth}x${window.innerHeight} (dpr:${window.devicePixelRatio || 1}) · ${onlineStr}`.slice(
    0,
    80
  );
}

async function persistErrorLogToDatabase(
  entry: ErrorLogEntry,
  isUpdate: boolean,
  provider: DatabaseProvider
): Promise<void> {
  if (isInternalWriteInProgress) return;
  isInternalWriteInProgress = true;
  try {
    if (provider === "supabase") {
      if (!nativeFetch) return;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const token = getPreferredAuthToken(false);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      await nativeFetch("/api/supabase/error-logs", {
        method: "POST",
        headers,
        body: JSON.stringify(entry),
      });
      return;
    }

    if (isUpdate) {
      try {
        await updateDoc(doc(db, ERROR_LOGS_COLLECTION, entry.id), {
          occurrenceCount: entry.occurrenceCount,
          lastOccurredAt: entry.lastOccurredAt,
          status: entry.status,
          resolvedAt: entry.resolvedAt,
          severity: entry.severity,
          stackTrace: entry.stackTrace,
          componentStack: entry.componentStack,
          extraData: entry.extraData,
          breadcrumbs: entry.breadcrumbs,
          troubleshootingHint: entry.troubleshootingHint,
          pageUrl: entry.pageUrl,
          routeView: entry.routeView,
          databaseProvider: entry.databaseProvider,
          actorUsername: entry.actorUsername,
          actorRole: entry.actorRole,
          userAgent: entry.userAgent,
          viewport: entry.viewport,
        });
        return;
      } catch {
        // Fallback to setDoc if doc didn't exist in Firestore yet
      }
    }

    await setDoc(doc(db, ERROR_LOGS_COLLECTION, entry.id), entry);
  } catch {
    // Silent: never recursively throw/log inside error persistence
  } finally {
    isInternalWriteInProgress = false;
  }
}

export async function reportErrorLog(input: ReportErrorInput): Promise<void> {
  const cleanMessage = redactSensitiveText(String(input.message || "").trim()).slice(0, 1000);
  if (!cleanMessage) return;

  // Prevent recursive logging loops
  if (
    cleanMessage.includes("[ErrorLogger]") ||
    cleanMessage.includes("/api/supabase/error-logs")
  ) {
    return;
  }

  const errorName =
    redactSensitiveText(String(input.errorName || "Error").trim()).slice(0, 120) || "Error";
  const severity: ErrorLogSeverity = input.severity || "ERROR";
  const stackTrace = redactSensitiveText(String(input.stackTrace || "").trim()).slice(0, 5000);
  const componentStack = redactSensitiveText(String(input.componentStack || "").trim()).slice(
    0,
    2500
  );
  const extraData = safeSerialize(input.extra, 3000);
  const breadcrumbs = getBreadcrumbsText();
  const pageUrl =
    typeof window !== "undefined"
      ? redactSensitiveText(window.location.href).slice(0, 500)
      : "";
  const userAgent =
    typeof navigator !== "undefined" ? String(navigator.userAgent || "").slice(0, 400) : "";
  const viewport = getViewportSummary();
  const databaseProvider = getCurrentDatabaseProvider();
  const nowIso = new Date().toISOString();
  const fingerprint = buildFingerprint(input.source, errorName, cleanMessage);
  const troubleshootingHint = diagnoseTroubleshootingHint(
    input.source,
    errorName,
    cleanMessage,
    `${stackTrace}\n${extraData}`
  ).slice(0, 1000);

  const nowMs = Date.now();
  const cached = recentFingerprints.get(fingerprint);
  let isUpdate = false;
  let entry: ErrorLogEntry;

  if (cached && nowMs - cached.lastTs < DEDUP_WINDOW_MS) {
    const existingLocal = loadLocalErrorLogs().find((item) => item.id === cached.id);
    const nextCount = Math.min(1000000, (existingLocal?.occurrenceCount || cached.count) + 1);
    cached.lastTs = nowMs;
    cached.count = nextCount;
    isUpdate = Boolean(existingLocal);
    entry = {
      id: cached.id,
      source: input.source,
      severity,
      status: "OPEN",
      errorName,
      message: cleanMessage,
      stackTrace: stackTrace || existingLocal?.stackTrace || "",
      componentStack: componentStack || existingLocal?.componentStack || "",
      pageUrl: pageUrl || existingLocal?.pageUrl || "",
      routeView: activeViewName,
      databaseProvider,
      actorUsername: activeUsername,
      actorRole: activeRole,
      userAgent,
      viewport,
      extraData: extraData || existingLocal?.extraData || "",
      breadcrumbs: breadcrumbs || existingLocal?.breadcrumbs || "",
      troubleshootingHint,
      fingerprint,
      occurrenceCount: nextCount,
      developerNote: existingLocal?.developerNote || "",
      resolvedAt: null,
      createdAt: existingLocal?.createdAt || nowIso,
      lastOccurredAt: nowIso,
    };
  } else {
    const id = `err-${uuidv4().replace(/-/g, "").slice(0, 14)}`;
    recentFingerprints.set(fingerprint, { id, lastTs: nowMs, count: 1 });
    if (recentFingerprints.size > 100) {
      const oldestKey = recentFingerprints.keys().next().value;
      if (oldestKey) recentFingerprints.delete(oldestKey);
    }
    entry = {
      id,
      source: input.source,
      severity,
      status: "OPEN",
      errorName,
      message: cleanMessage,
      stackTrace,
      componentStack,
      pageUrl,
      routeView: activeViewName,
      databaseProvider,
      actorUsername: activeUsername,
      actorRole: activeRole,
      userAgent,
      viewport,
      extraData,
      breadcrumbs,
      troubleshootingHint,
      fingerprint,
      occurrenceCount: 1,
      developerNote: "",
      resolvedAt: null,
      createdAt: nowIso,
      lastOccurredAt: nowIso,
    };
  }

  upsertLocalErrorLog(entry);
  void persistErrorLogToDatabase(entry, isUpdate, databaseProvider);
}

function tryExtractFirestoreExtra(message: string): {
  isFirestore: boolean;
  extra?: unknown;
} {
  if (message.includes("Firestore Error:")) {
    const jsonStart = message.indexOf("{");
    if (jsonStart >= 0) {
      try {
        return { isFirestore: true, extra: JSON.parse(message.slice(jsonStart)) };
      } catch {
        return { isFirestore: true, extra: message };
      }
    }
    return { isFirestore: true };
  }
  if (
    message.toLowerCase().includes("firebase") ||
    message.toLowerCase().includes("firestore") ||
    message.toLowerCase().includes("insufficient permissions")
  ) {
    return { isFirestore: true };
  }
  return { isFirestore: false };
}

function formatConsoleArgs(args: unknown[]): {
  message: string;
  stackTrace: string;
  errorName: string;
  extra: unknown;
} {
  let firstErr: Error | null = null;
  const parts: string[] = [];
  const extras: unknown[] = [];

  for (const arg of args) {
    if (arg instanceof Error) {
      if (!firstErr) firstErr = arg;
      parts.push(`${arg.name}: ${arg.message}`);
    } else if (typeof arg === "string") {
      parts.push(arg);
    } else if (arg !== undefined) {
      try {
        parts.push(JSON.stringify(arg));
        extras.push(arg);
      } catch {
        parts.push(String(arg));
      }
    }
  }

  const combined = parts.join(" ").trim() || "Console error";
  return {
    message: combined,
    stackTrace: firstErr?.stack || new Error("Captured console.error").stack || "",
    errorName: firstErr?.name || "ConsoleError",
    extra: extras.length > 0 ? extras : undefined,
  };
}

export function installGlobalErrorHandlers(): void {
  if (isInstalled || typeof window === "undefined") return;
  isInstalled = true;

  // 1. Track user click breadcrumbs
  window.addEventListener(
    "click",
    (evt) => {
      const target = evt.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest("button, a, [role='button']") as HTMLElement | null;
      if (!btn) return;
      const label =
        btn.getAttribute("aria-label") ||
        btn.getAttribute("title") ||
        btn.textContent ||
        "";
      const cleanLabel = label.replace(/\s+/g, " ").trim().slice(0, 80);
      if (cleanLabel) {
        recordErrorBreadcrumb(`Klik: ${cleanLabel}`);
      }
    },
    { capture: true, passive: true }
  );

  // 2. Uncaught JS runtime errors & resource load errors
  window.addEventListener(
    "error",
    (event: ErrorEvent) => {
      if (event.error instanceof Error) {
        const fsCheck = tryExtractFirestoreExtra(event.error.message);
        void reportErrorLog({
          source: fsCheck.isFirestore ? "FIREBASE" : "CLIENT_RUNTIME",
          severity: "CRITICAL",
          errorName: event.error.name || "RuntimeError",
          message: event.error.message || event.message || "Uncaught runtime error",
          stackTrace: event.error.stack || "",
          componentStack: event.filename
            ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
            : "",
          extra: fsCheck.extra || {
            filename: event.filename,
            lineno: event.lineno,
            colno: event.colno,
          },
        });
        return;
      }

      // Resource error (<script>, <img>, <link>)
      const el = event.target as HTMLElement | null;
      if (el && el !== (window as unknown)) {
        const tag = (el.tagName || "RESOURCE").toLowerCase();
        const src =
          (el as HTMLScriptElement).src ||
          (el as HTMLLinkElement).href ||
          "";
        if (src) {
          void reportErrorLog({
            source: "CLIENT_RUNTIME",
            severity: "WARNING",
            errorName: `ResourceLoadError (${tag})`,
            message: `Gagal memuat resource <${tag}>: ${src}`,
            componentStack: `<${tag}> src="${src}"`,
            extra: { tag, src },
          });
          return;
        }
      }

      if (event.message) {
        void reportErrorLog({
          source: "CLIENT_RUNTIME",
          severity: "ERROR",
          errorName: "WindowError",
          message: event.message,
          componentStack: event.filename
            ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
            : "",
          extra: {
            filename: event.filename,
            lineno: event.lineno,
            colno: event.colno,
          },
        });
      }
    },
    true
  );

  // 3. Unhandled Promise Rejections
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const isErr = reason instanceof Error;
    const message = isErr
      ? reason.message
      : typeof reason === "string"
      ? reason
      : safeSerialize(reason, 600) || "Unhandled Promise Rejection";
    const fsCheck = tryExtractFirestoreExtra(message);

    void reportErrorLog({
      source: fsCheck.isFirestore ? "FIREBASE" : "PROMISE_REJECTION",
      severity: "ERROR",
      errorName: isErr ? reason.name || "UnhandledRejection" : "UnhandledRejection",
      message,
      stackTrace: isErr ? reason.stack || "" : "",
      extra: fsCheck.extra ?? (!isErr ? reason : undefined),
    });
  });

  // 4. Intercept console.error while preserving original output
  try {
    const wrappedConsoleError = (...args: unknown[]) => {
      nativeConsoleError(...args);
      if (isInternalWriteInProgress) return;
      const formatted = formatConsoleArgs(args);
      if (
        formatted.message.includes("[ErrorLogger]") ||
        formatted.message.includes("/api/supabase/error-logs")
      ) {
        return;
      }
      const fsCheck = tryExtractFirestoreExtra(formatted.message);
      void reportErrorLog({
        source: fsCheck.isFirestore ? "FIREBASE" : "CONSOLE_ERROR",
        severity: "ERROR",
        errorName: fsCheck.isFirestore ? "FirebaseError" : formatted.errorName,
        message: formatted.message,
        stackTrace: formatted.stackTrace,
        extra: fsCheck.extra || formatted.extra,
      });
    };
    const consoleDesc = Object.getOwnPropertyDescriptor(console, "error");
    if (
      Object.isExtensible(console) &&
      (!consoleDesc || consoleDesc.configurable !== false)
    ) {
      Object.defineProperty(console, "error", {
        value: wrappedConsoleError,
        writable: true,
        configurable: true,
      });
    }
  } catch {
    // Ignore if console.error is locked/read-only in this environment
  }

  // 5. Intercept window.fetch for network / HTTP API error visibility
  if (nativeFetch) {
    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof Request
          ? input.url
          : input instanceof URL
          ? input.toString()
          : String(input);
      const method = (
        init?.method ||
        (input instanceof Request ? input.method : "GET") ||
        "GET"
      ).toUpperCase();

      const isSelfErrorLogCall = url.includes("/api/supabase/error-logs");
      const isAppApiCall = url.startsWith("/api/") || url.includes("/api/");
      const startedAt = performance.now();

      try {
        const response = await nativeFetch(input, init);
        const durationMs = Math.round(performance.now() - startedAt);

        if (isAppApiCall && !isSelfErrorLogCall) {
          recordErrorBreadcrumb(`API ${method} ${url.split("?")[0]} (${response.status})`);

          // Skip intentional 401/403 wrong password/PIN checks on auth endpoint, record all 5xx and unexpected 4xx
          const isAuthCredentialCheck =
            url.includes("/api/auth/session") &&
            (response.status === 401 || response.status === 403);

          if (!response.ok && !isAuthCredentialCheck) {
            let responseSnippet = "";
            try {
              const cloned = response.clone();
              responseSnippet = (await cloned.text()).slice(0, 900);
            } catch {
              responseSnippet = "";
            }
            const cleanPath = url.split("?")[0];
            void reportErrorLog({
              source: response.status >= 500 ? "SERVER_API" : "NETWORK_API",
              severity: response.status >= 500 ? "CRITICAL" : "WARNING",
              errorName: `HTTP ${response.status} (${method})`,
              message: `Request ${method} ${cleanPath} gagal dengan status ${response.status} ${response.statusText || ""}`.trim(),
              stackTrace: new Error(`Fetch failed: ${method} ${cleanPath}`).stack || "",
              extra: {
                url: redactSensitiveText(url),
                method,
                status: response.status,
                statusText: response.statusText,
                durationMs,
                responseBody: redactSensitiveText(responseSnippet),
              },
            });
          }
        }

        return response;
      } catch (err) {
        const durationMs = Math.round(performance.now() - startedAt);
        if (isAppApiCall && !isSelfErrorLogCall) {
          const cleanPath = url.split("?")[0];
          const errMsg = err instanceof Error ? err.message : String(err);
          void reportErrorLog({
            source: "NETWORK_API",
            severity: "CRITICAL",
            errorName: err instanceof Error ? err.name : "NetworkFetchError",
            message: `Koneksi gagal saat ${method} ${cleanPath}: ${errMsg}`,
            stackTrace: err instanceof Error ? err.stack || "" : "",
            extra: {
              url: redactSensitiveText(url),
              method,
              durationMs,
              online: typeof navigator !== "undefined" ? navigator.onLine : true,
            },
          });
        }
        throw err;
      }
    };

    let windowFetchPatched = false;
    try {
      const ownFetchDesc = Object.getOwnPropertyDescriptor(window, "fetch");
      const canDefineFetch =
        !ownFetchDesc || ownFetchDesc.configurable !== false;
      if (canDefineFetch && Object.isExtensible(window)) {
        Object.defineProperty(window, "fetch", {
          value: wrappedFetch,
          writable: true,
          configurable: true,
        });
        windowFetchPatched = true;
      }
    } catch {
      windowFetchPatched = false;
    }

    // Fallback: route apiFetch & auth session calls through wrappedFetch when window.fetch is getter-only/locked
    setApiFetchTransport(windowFetchPatched ? null : wrappedFetch);
  }
}

export interface FetchErrorLogsResult {
  logs: ErrorLogEntry[];
  tableMissing?: boolean;
  backendError?: string;
}

export async function fetchAllErrorLogs(limitCount = 200): Promise<FetchErrorLogsResult> {
  const localLogs = loadLocalErrorLogs();
  const provider = getCurrentDatabaseProvider();

  if (provider === "supabase") {
    try {
      if (!nativeFetch) return { logs: localLogs };
      const headers: Record<string, string> = {};
      const token = getPreferredAuthToken(true);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await nativeFetch(`/api/supabase/error-logs?limit=${limitCount}`, {
        headers,
      });
      if (!res.ok) {
        return {
          logs: localLogs,
          backendError: `HTTP ${res.status} saat membaca log error Supabase`,
        };
      }
      const json = (await res.json()) as {
        logs?: ErrorLogEntry[];
        tableMissing?: boolean;
      };
      const remoteLogs = Array.isArray(json.logs) ? json.logs : [];
      const mergedMap = new Map<string, ErrorLogEntry>();
      for (const item of remoteLogs) mergedMap.set(item.id, item);
      for (const item of localLogs) {
        if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) =>
        (b.lastOccurredAt || b.createdAt).localeCompare(a.lastOccurredAt || a.createdAt)
      );
      return {
        logs: merged,
        tableMissing: Boolean(json.tableMissing),
      };
    } catch (err) {
      return {
        logs: localLogs,
        backendError: err instanceof Error ? err.message : "Gagal memuat log error Supabase",
      };
    }
  }

  try {
    const q = query(
      collection(db, ERROR_LOGS_COLLECTION),
      orderBy("lastOccurredAt", "desc"),
      limit(limitCount)
    );
    const snap = await getDocs(q);
    const remoteLogs: ErrorLogEntry[] = [];
    snap.forEach((docSnap) => {
      remoteLogs.push(docSnap.data() as ErrorLogEntry);
    });
    const mergedMap = new Map<string, ErrorLogEntry>();
    for (const item of remoteLogs) mergedMap.set(item.id, item);
    for (const item of localLogs) {
      if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      (b.lastOccurredAt || b.createdAt).localeCompare(a.lastOccurredAt || a.createdAt)
    );
    return { logs: merged };
  } catch (err) {
    return {
      logs: localLogs,
      backendError: err instanceof Error ? err.message : "Gagal memuat log error Firestore",
    };
  }
}

export async function updateErrorLogResolution(
  entry: ErrorLogEntry,
  status: ErrorLogStatus,
  developerNote: string
): Promise<ErrorLogEntry> {
  const cleanNote = developerNote.trim().slice(0, 500);
  const resolvedAt = status === "RESOLVED" ? new Date().toISOString() : null;
  const updated: ErrorLogEntry = {
    ...entry,
    status,
    developerNote: cleanNote,
    resolvedAt,
  };

  upsertLocalErrorLog(updated);

  const provider = getCurrentDatabaseProvider();
  if (provider === "supabase") {
    if (nativeFetch) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const token = getPreferredAuthToken(true);
      if (token) headers.Authorization = `Bearer ${token}`;
      await nativeFetch(`/api/supabase/error-logs/${encodeURIComponent(entry.id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status, developerNote: cleanNote, resolvedAt }),
      }).catch(() => {});
    }
    return updated;
  }

  try {
    await updateDoc(doc(db, ERROR_LOGS_COLLECTION, entry.id), {
      status,
      developerNote: cleanNote,
      resolvedAt,
    });
  } catch {
    // fallback if doc only existed in local buffer
    await setDoc(doc(db, ERROR_LOGS_COLLECTION, entry.id), updated).catch(() => {});
  }
  return updated;
}

export async function deleteErrorLogEntry(id: string): Promise<void> {
  const nextLocal = loadLocalErrorLogs().filter((item) => item.id !== id);
  saveLocalErrorLogs(nextLocal);
  notifyLocalListeners();

  const provider = getCurrentDatabaseProvider();
  if (provider === "supabase") {
    if (nativeFetch) {
      const headers: Record<string, string> = {};
      const token = getPreferredAuthToken(true);
      if (token) headers.Authorization = `Bearer ${token}`;
      await nativeFetch(`/api/supabase/error-logs/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      }).catch(() => {});
    }
    return;
  }

  await deleteDoc(doc(db, ERROR_LOGS_COLLECTION, id)).catch(() => {});
}

export async function clearErrorLogEntries(
  entries: ErrorLogEntry[],
  onlyResolved = false
): Promise<void> {
  const targetIds = new Set(
    entries
      .filter((item) => (onlyResolved ? item.status === "RESOLVED" : true))
      .map((item) => item.id)
  );
  if (targetIds.size === 0) return;

  const remainingLocal = loadLocalErrorLogs().filter((item) => !targetIds.has(item.id));
  saveLocalErrorLogs(remainingLocal);
  notifyLocalListeners();

  const provider = getCurrentDatabaseProvider();
  if (provider === "supabase") {
    if (nativeFetch) {
      const headers: Record<string, string> = {};
      const token = getPreferredAuthToken(true);
      if (token) headers.Authorization = `Bearer ${token}`;
      const qs = onlyResolved ? "?status=RESOLVED" : "";
      await nativeFetch(`/api/supabase/error-logs${qs}`, {
        method: "DELETE",
        headers,
      }).catch(() => {});
    }
    return;
  }

  const idsArr = Array.from(targetIds);
  for (let i = 0; i < idsArr.length; i += 400) {
    const batch = writeBatch(db);
    idsArr.slice(i, i + 400).forEach((id) => {
      batch.delete(doc(db, ERROR_LOGS_COLLECTION, id));
    });
    await batch.commit().catch(() => {});
  }
}

export async function initSupabaseErrorLogsTable(): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  if (!nativeFetch) return { ok: false, error: "Fetch tidak tersedia." };
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = getPreferredAuthToken(true);
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await nativeFetch("/api/supabase/error-logs/init", {
    method: "POST",
    headers,
  });
  return (await res.json()) as { ok: boolean; message?: string; error?: string };
}
