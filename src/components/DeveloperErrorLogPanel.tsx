import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  Download,
  FileCode2,
  Globe,
  Info,
  Layers,
  RefreshCw,
  RotateCcw,
  Search,
  ServerCrash,
  ShieldAlert,
  Terminal,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import {
  ErrorLogEntry,
  ErrorLogSeverity,
  ErrorLogSource,
  ErrorLogStatus,
} from "../types";
import {
  clearErrorLogEntries,
  deleteErrorLogEntry,
  fetchAllErrorLogs,
  initSupabaseErrorLogsTable,
  onErrorLogsChanged,
  reportErrorLog,
  updateErrorLogResolution,
} from "../utils/errorLogger";
import { SUPABASE_ERROR_LOGS_DDL } from "../utils/supabaseSchemaSql";
import { formatIndonesianDateTime } from "../utils/licensePricing";
import { downloadBlobAndMeasure } from "../utils/activityLogger";
import { useDatabase } from "../context/DatabaseContext";

const SOURCE_LABELS: Record<ErrorLogSource, string> = {
  CLIENT_RUNTIME: "Runtime JS",
  PROMISE_REJECTION: "Async Promise",
  REACT_BOUNDARY: "React UI Crash",
  CONSOLE_ERROR: "Console Error",
  FIREBASE: "Firebase / Firestore",
  NETWORK_API: "Network / API",
  SERVER_API: "Server 5xx",
  MANUAL: "Uji Diagnostik",
};

const SEVERITY_BADGE: Record<
  ErrorLogSeverity,
  { label: string; cls: string; icon: React.ComponentType<{ size?: number }> }
> = {
  CRITICAL: {
    label: "CRITICAL",
    cls: "bg-rose-500/20 text-rose-200 border-rose-500/40",
    icon: ShieldAlert,
  },
  ERROR: {
    label: "ERROR",
    cls: "bg-amber-500/20 text-amber-200 border-amber-500/40",
    icon: AlertCircle,
  },
  WARNING: {
    label: "WARNING",
    cls: "bg-sky-500/20 text-sky-200 border-sky-500/40",
    icon: AlertTriangle,
  },
};

function formatMarkdownBugReport(entry: ErrorLogEntry): string {
  return [
    `# Laporan Bug & Error [${entry.severity}] (${entry.status})`,
    `- **ID**: ${entry.id}`,
    `- **Error**: ${entry.errorName}`,
    `- **Sumber**: ${SOURCE_LABELS[entry.source] || entry.source} (${entry.source})`,
    `- **Pesan**: ${entry.message}`,
    `- **Waktu Pertama**: ${entry.createdAt}`,
    `- **Waktu Terakhir**: ${entry.lastOccurredAt} (${entry.occurrenceCount}x kejadian)`,
    `- **View / Halaman**: ${entry.routeView || "-"}`,
    `- **URL**: ${entry.pageUrl || "-"}`,
    `- **Database Aktif**: ${entry.databaseProvider}`,
    `- **Pengguna**: ${entry.actorUsername || "-"} (${entry.actorRole || "-"})`,
    `- **Viewport & Status**: ${entry.viewport || "-"}`,
    `- **User Agent**: ${entry.userAgent || "-"}`,
    `- **Fingerprint**: ${entry.fingerprint}`,
    ``,
    `## Saran Penanggulangan`,
    entry.troubleshootingHint || "-",
    ``,
    `## Stack Trace`,
    "```",
    entry.stackTrace || "(tidak tersedia)",
    "```",
    entry.componentStack
      ? `\n## React Component Stack / Lokasi\n\`\`\`\n${entry.componentStack}\n\`\`\``
      : "",
    entry.breadcrumbs
      ? `\n## Jejak Aktivitas Sebelum Error (Breadcrumbs)\n\`\`\`\n${entry.breadcrumbs}\n\`\`\``
      : "",
    entry.extraData
      ? `\n## Data Tambahan / Payload\n\`\`\`json\n${entry.extraData}\n\`\`\``
      : "",
    entry.developerNote ? `\n## Catatan Developer\n${entry.developerNote}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

interface DeveloperErrorLogPanelProps {
  onNotify: (type: "success" | "error", text: string) => void;
  onOpenCountChange?: (openCount: number) => void;
}

export function DeveloperErrorLogPanel({
  onNotify,
  onOpenCountChange,
}: DeveloperErrorLogPanelProps) {
  const { activeProvider } = useDatabase();
  const [logs, setLogs] = useState<ErrorLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState<ErrorLogSeverity | "ALL">("ALL");
  const [sourceFilter, setSourceFilter] = useState<ErrorLogSource | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<ErrorLogStatus | "ALL">("ALL");

  const [noteDraft, setNoteDraft] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchAllErrorLogs(250);
      setLogs(res.logs);
      setTableMissing(Boolean(res.tableMissing));
      setBackendError(res.backendError || null);
      onOpenCountChange?.(res.logs.filter((l) => l.status === "OPEN").length);
    } finally {
      setIsLoading(false);
    }
  }, [onOpenCountChange]);

  useEffect(() => {
    void loadLogs();
    const unsub = onErrorLogsChanged(() => {
      void loadLogs();
    });
    return unsub;
  }, [loadLogs, activeProvider]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (severityFilter !== "ALL" && entry.severity !== severityFilter) return false;
      if (sourceFilter !== "ALL" && entry.source !== sourceFilter) return false;
      if (statusFilter !== "ALL" && entry.status !== statusFilter) return false;
      if (!q) return true;
      return (
        entry.message.toLowerCase().includes(q) ||
        entry.errorName.toLowerCase().includes(q) ||
        entry.stackTrace.toLowerCase().includes(q) ||
        entry.componentStack.toLowerCase().includes(q) ||
        entry.routeView.toLowerCase().includes(q) ||
        entry.actorUsername.toLowerCase().includes(q) ||
        entry.extraData.toLowerCase().includes(q) ||
        entry.troubleshootingHint.toLowerCase().includes(q) ||
        entry.fingerprint.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q)
      );
    });
  }, [logs, severityFilter, sourceFilter, statusFilter, searchQuery]);

  const selectedEntry = useMemo(() => {
    if (filteredLogs.length === 0) return null;
    if (selectedId) {
      const match = filteredLogs.find((item) => item.id === selectedId);
      if (match) return match;
    }
    return filteredLogs[0];
  }, [filteredLogs, selectedId]);

  useEffect(() => {
    setNoteDraft(selectedEntry?.developerNote || "");
  }, [selectedEntry?.id, selectedEntry?.developerNote]);

  const stats = useMemo(() => {
    const total = logs.length;
    const open = logs.filter((l) => l.status === "OPEN").length;
    const resolved = logs.filter((l) => l.status === "RESOLVED").length;
    const criticalOrError = logs.filter(
      (l) => l.severity === "CRITICAL" || l.severity === "ERROR"
    ).length;
    return { total, open, resolved, criticalOrError };
  }, [logs]);

  const copyValue = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      onNotify("error", "Gagal menyalin ke clipboard.");
    }
  };

  const handleInitSupabaseTable = async () => {
    setIsBusy(true);
    try {
      const res = await initSupabaseErrorLogsTable();
      if (!res.ok) {
        onNotify("error", res.error || "Gagal membuat tabel error_logs di Supabase.");
        return;
      }
      onNotify("success", res.message || "Tabel error_logs berhasil dibuat di Supabase.");
      await loadLogs();
    } finally {
      setIsBusy(false);
    }
  };

  const handleTriggerDiagnosticTest = async () => {
    setIsBusy(true);
    try {
      await reportErrorLog({
        source: "MANUAL",
        severity: "WARNING",
        errorName: "DiagnosticSelfTest",
        message: "Uji pencatatan log error & bug dari Mode Developer berhasil dijalankan.",
        stackTrace: new Error("DiagnosticSelfTest: Simulasi stack trace diagnostik").stack || "",
        componentStack: "DeveloperModeModal -> DeveloperErrorLogPanel",
        extra: {
          triggeredBy: "Developer Console",
          databaseProvider: activeProvider,
          timestamp: new Date().toISOString(),
        },
      });
      await loadLogs();
      onNotify("success", "Uji tangkap error diagnostik berhasil dicatat.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleStatus = async (entry: ErrorLogEntry) => {
    setIsBusy(true);
    try {
      const nextStatus: ErrorLogStatus = entry.status === "RESOLVED" ? "OPEN" : "RESOLVED";
      await updateErrorLogResolution(entry, nextStatus, noteDraft);
      await loadLogs();
      onNotify(
        "success",
        nextStatus === "RESOLVED"
          ? "Error ditandai Sudah Diperbaiki (RESOLVED)."
          : "Error dibuka kembali (OPEN)."
      );
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Gagal memperbarui status.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveNote = async (entry: ErrorLogEntry) => {
    setIsBusy(true);
    try {
      await updateErrorLogResolution(entry, entry.status, noteDraft);
      await loadLogs();
      onNotify("success", "Catatan penanggulangan berhasil disimpan.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Gagal menyimpan catatan.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setIsBusy(true);
    try {
      await deleteErrorLogEntry(id);
      if (selectedId === id) setSelectedId(null);
      await loadLogs();
      onNotify("success", "Entri log error dihapus.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearResolved = async () => {
    setIsBusy(true);
    try {
      await clearErrorLogEntries(logs, true);
      await loadLogs();
      onNotify("success", "Seluruh log error berstatus RESOLVED telah dibersihkan.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearAll = async () => {
    setIsBusy(true);
    try {
      await clearErrorLogEntries(logs, false);
      setConfirmClearAll(false);
      setSelectedId(null);
      await loadLogs();
      onNotify("success", "Seluruh catatan log error telah dibersihkan.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(filteredLogs, null, 2);
    const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
    const filename = `developer_error_logs_${new Date().toISOString().slice(0, 10)}.json`;
    downloadBlobAndMeasure(blob, filename);
    onNotify("success", `Berhasil mengunduh ${filteredLogs.length} catatan log error (${filename}).`);
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Total Catatan Error
          </span>
          <span className="text-xl font-extrabold text-white">{stats.total}</span>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-3.5 py-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-rose-300">
            Belum Diperbaiki (OPEN)
          </span>
          <span className="text-xl font-extrabold text-rose-200">{stats.open}</span>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-3.5 py-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Critical &amp; Error
          </span>
          <span className="text-xl font-extrabold text-amber-200">{stats.criticalOrError}</span>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            Sudah Diperbaiki
          </span>
          <span className="text-xl font-extrabold text-emerald-200">{stats.resolved}</span>
        </div>
      </div>

      {/* Supabase Missing Table Helper */}
      {activeProvider === "supabase" && tableMissing && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold text-amber-200 flex items-center gap-2">
              <Database size={15} />
              <span>Tabel Supabase `error_logs` Belum Tersedia</span>
            </p>
            <p className="text-xs text-amber-100/80">
              Untuk menyimpan log error lintas perangkat di Supabase, buat tabel `error_logs` otomatis atau salin script SQL ke Supabase SQL Editor. Catatan sementara tetap aman di buffer lokal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleInitSupabaseTable()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold disabled:opacity-50"
            >
              <Wrench size={13} />
              <span>Buat Tabel Otomatis</span>
            </button>
            <button
              type="button"
              onClick={() => void copyValue(SUPABASE_ERROR_LOGS_DDL, "ddl")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-200 text-xs font-bold"
            >
              {copiedKey === "ddl" ? <Check size={13} /> : <ClipboardCopy size={13} />}
              <span>{copiedKey === "ddl" ? "SQL Disalin" : "Salin Script SQL"}</span>
            </button>
          </div>
        </div>
      )}

      {backendError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2">
          <Info size={14} className="shrink-0 text-rose-400" />
          <span>Catatan backend: {backendError} (Menampilkan cadangan lokal yang tersimpan).</span>
        </div>
      )}

      {/* Toolbar & Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-100 disabled:opacity-50"
            >
              <RefreshCw size={13} className={isLoading ? "animate-spin" : ""} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleTriggerDiagnosticTest()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs font-bold text-indigo-200 disabled:opacity-50"
            >
              <Bug size={13} />
              <span>Uji Tangkap Error</span>
            </button>
            <button
              type="button"
              disabled={filteredLogs.length === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 disabled:opacity-40"
            >
              <Download size={13} />
              <span>Export JSON ({filteredLogs.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {stats.resolved > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleClearResolved()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-300"
              >
                <CheckCircle2 size={13} className="text-emerald-400" />
                <span>Hapus Yang Resolved ({stats.resolved})</span>
              </button>
            )}
            {logs.length > 0 &&
              (!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-bold text-rose-200"
                >
                  <Trash2 size={13} />
                  <span>Bersihkan Semua</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleClearAll()}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
                  >
                    Ya, Hapus Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
                  >
                    Batal
                  </button>
                </div>
              ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-5 relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari pesan error, file, stack trace, view, akun..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
            />
          </div>
          <div className="sm:col-span-2">
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as ErrorLogSeverity | "ALL")}
              className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200"
            >
              <option value="ALL">Semua Level</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="ERROR">ERROR</option>
              <option value="WARNING">WARNING</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as ErrorLogSource | "ALL")}
              className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200"
            >
              <option value="ALL">Semua Sumber Error</option>
              {(Object.keys(SOURCE_LABELS) as ErrorLogSource[]).map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ErrorLogStatus | "ALL")}
              className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200"
            >
              <option value="ALL">Semua Status</option>
              <option value="OPEN">OPEN</option>
              <option value="RESOLVED">RESOLVED</option>
            </select>
          </div>
        </div>
      </div>

      {/* Master-Detail Inspector */}
      {isLoading && logs.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-10 text-center text-xs text-slate-400">
          Memuat catatan error &amp; diagnostik sistem...
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-10 text-center space-y-2">
          <CheckCircle2 size={28} className="mx-auto text-emerald-400" />
          <p className="text-sm font-bold text-white">
            Tidak ada catatan error yang sesuai filter
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Semua error runtime JS, rejected promise, crash komponen React, error Firebase/Firestore, serta kegagalan request API otomatis ditangkap dan disimpan di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Error List */}
          <div className="lg:col-span-5 space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {filteredLogs.map((entry) => {
              const sev = SEVERITY_BADGE[entry.severity] || SEVERITY_BADGE.ERROR;
              const SevIcon = sev.icon;
              const isSelected = selectedEntry?.id === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedId(entry.id)}
                  className={`w-full text-left rounded-xl border p-3 transition-all space-y-1.5 ${
                    isSelected
                      ? "bg-slate-800/90 border-indigo-400 ring-1 ring-indigo-400/30"
                      : "bg-slate-950/70 border-slate-800 hover:border-slate-700 hover:bg-slate-900/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${sev.cls}`}
                      >
                        <SevIcon size={10} />
                        <span>{sev.label}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300">
                        {SOURCE_LABELS[entry.source] || entry.source}
                      </span>
                      {entry.occurrenceCount > 1 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-[10px] font-extrabold text-indigo-200">
                          x{entry.occurrenceCount}
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        entry.status === "RESOLVED"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : "bg-rose-500/20 text-rose-200 border border-rose-500/30"
                      }`}
                    >
                      {entry.status === "RESOLVED" ? "RESOLVED" : "OPEN"}
                    </span>
                  </div>

                  <p className="text-xs font-bold text-white truncate">{entry.errorName}</p>
                  <p className="text-[11px] text-slate-300 line-clamp-2 break-words">
                    {entry.message}
                  </p>

                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 pt-0.5">
                    <span className="truncate">
                      {entry.routeView || "-"} · {entry.databaseProvider}
                    </span>
                    <span className="shrink-0">
                      {formatIndonesianDateTime(entry.lastOccurredAt || entry.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detail Inspector */}
          {selectedEntry && (
            <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5 space-y-4">
              {/* Detail Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${
                        (SEVERITY_BADGE[selectedEntry.severity] || SEVERITY_BADGE.ERROR).cls
                      }`}
                    >
                      {selectedEntry.severity}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300">
                      {SOURCE_LABELS[selectedEntry.source] || selectedEntry.source}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {selectedEntry.id}
                    </span>
                  </div>
                  <h4 className="text-sm sm:text-base font-extrabold text-white break-words">
                    {selectedEntry.errorName}
                  </h4>
                  <p className="text-xs text-rose-200 bg-rose-950/40 border border-rose-500/30 rounded-xl px-3 py-2 break-words font-mono">
                    {selectedEntry.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue(formatMarkdownBugReport(selectedEntry), "full-report")
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white"
                  >
                    {copiedKey === "full-report" ? (
                      <Check size={13} />
                    ) : (
                      <ClipboardCopy size={13} />
                    )}
                    <span>
                      {copiedKey === "full-report"
                        ? "Laporan Disalin"
                        : "Salin Laporan Lengkap"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDeleteEntry(selectedEntry.id)}
                    className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200"
                    title="Hapus entri log error ini"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* Automated Troubleshooting Diagnosis */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Wrench size={13} />
                  <span>Analisa &amp; Saran Penanggulangan Perbaikan</span>
                </span>
                <p className="text-xs text-amber-100 leading-relaxed">
                  {selectedEntry.troubleshootingHint}
                </p>
              </div>

              {/* Execution Context Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Layers size={11} /> Halaman / View &amp; Database
                  </span>
                  <p className="font-semibold text-white">
                    {selectedEntry.routeView || "-"} ·{" "}
                    <span className="text-indigo-300 uppercase">
                      {selectedEntry.databaseProvider}
                    </span>
                  </p>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <User size={11} /> Pengguna &amp; Frekuensi
                  </span>
                  <p className="font-semibold text-white">
                    {selectedEntry.actorUsername || "-"} ({selectedEntry.actorRole || "-"}) ·{" "}
                    <span className="text-amber-300">{selectedEntry.occurrenceCount}x</span>
                  </p>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Globe size={11} /> Waktu Kejadian
                  </span>
                  <p className="text-[11px] text-slate-200">
                    Awal: {formatIndonesianDateTime(selectedEntry.createdAt)}
                    <br />
                    Akhir: {formatIndonesianDateTime(selectedEntry.lastOccurredAt)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 space-y-0.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <ServerCrash size={11} /> Viewport &amp; Jaringan
                  </span>
                  <p className="text-[11px] text-slate-200 break-words">
                    {selectedEntry.viewport || "-"}
                  </p>
                </div>
              </div>

              {selectedEntry.pageUrl && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-[11px] text-slate-300 break-all">
                  <span className="font-bold text-slate-400 mr-1.5">URL:</span>
                  {selectedEntry.pageUrl}
                </div>
              )}

              {selectedEntry.userAgent && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-[11px] text-slate-400 break-words">
                  <span className="font-bold text-slate-300 mr-1.5">Perangkat / Browser:</span>
                  {selectedEntry.userAgent}
                </div>
              )}

              {/* Stack Trace */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Terminal size={13} className="text-rose-400" />
                    <span>Stack Trace Lengkap</span>
                  </span>
                  {selectedEntry.stackTrace && (
                    <button
                      type="button"
                      onClick={() => void copyValue(selectedEntry.stackTrace, "stack")}
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold"
                    >
                      {copiedKey === "stack" ? <Check size={12} /> : <ClipboardCopy size={12} />}
                      <span>{copiedKey === "stack" ? "Disalin" : "Salin Stack"}</span>
                    </button>
                  )}
                </div>
                <pre className="rounded-xl bg-slate-900 border border-slate-800 p-3 text-[11px] font-mono text-rose-200/90 overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
                  {selectedEntry.stackTrace || "(Stack trace tidak tersedia untuk error ini)"}
                </pre>
              </div>

              {/* React Component Stack / File Info */}
              {selectedEntry.componentStack && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <FileCode2 size={13} className="text-cyan-400" />
                    <span>Lokasi File / React Component Stack</span>
                  </span>
                  <pre className="rounded-xl bg-slate-900 border border-slate-800 p-3 text-[11px] font-mono text-cyan-200 overflow-x-auto max-h-36 whitespace-pre-wrap break-words">
                    {selectedEntry.componentStack}
                  </pre>
                </div>
              )}

              {/* Breadcrumbs */}
              {selectedEntry.breadcrumbs && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Jejak Aktivitas Sebelum Error (Breadcrumbs)
                  </span>
                  <pre className="rounded-xl bg-slate-900 border border-slate-800 p-3 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-36 whitespace-pre-wrap break-words">
                    {selectedEntry.breadcrumbs}
                  </pre>
                </div>
              )}

              {/* Extra Data */}
              {selectedEntry.extraData && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Extra Data (HTTP / Firestore / Payload Diagnostik)
                  </span>
                  <pre className="rounded-xl bg-slate-900 border border-slate-800 p-3 text-[11px] font-mono text-emerald-200 overflow-x-auto max-h-44 whitespace-pre-wrap break-words">
                    {selectedEntry.extraData}
                  </pre>
                </div>
              )}

              {/* Developer Fix Notes & Resolution Toggle */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    Catatan Perbaikan &amp; Status Penanganan
                  </span>
                  {selectedEntry.resolvedAt && (
                    <span className="text-[10px] text-emerald-300">
                      Selesai: {formatIndonesianDateTime(selectedEntry.resolvedAt)}
                    </span>
                  )}
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Tulis catatan perbaikan, akar masalah, atau versi patch..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSaveNote(selectedEntry)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 disabled:opacity-50"
                  >
                    Simpan Catatan
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleStatus(selectedEntry)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-50 ${
                      selectedEntry.status === "RESOLVED"
                        ? "bg-amber-600 hover:bg-amber-500"
                        : "bg-emerald-600 hover:bg-emerald-500"
                    }`}
                  >
                    {selectedEntry.status === "RESOLVED" ? (
                      <>
                        <RotateCcw size={13} />
                        <span>Buka Kembali (OPEN)</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={13} />
                        <span>Tandai Sudah Diperbaiki</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
