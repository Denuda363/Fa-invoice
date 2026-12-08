import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  writeBatch,
} from "firebase/firestore";
import {
  Activity,
  AlertTriangle,
  Crown,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Lock,
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  Trash2,
  User,
  Users,
  X,
  Database,
  RefreshCw,
  Upload,
  Download,
} from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { db } from "../firebase";
import { useAuth } from "../context/AuthContext";
import { useDatabase } from "../context/DatabaseContext";
import { ActivityLogCategory, ActivityLogEntry } from "../types";
import {
  ACTIVITY_LOGS_COLLECTION,
  formatFileSize,
  getFileTransferDirection,
  isDeveloperActivityEntry,
  isFileTransferLog,
  logActivity,
  writeXlsxAndMeasure,
} from "../utils/activityLogger";
import { apiFetch } from "../utils/authSessionBridge";
import { formatIndonesianDateTime } from "../utils/licensePricing";
import { getTodayLocalISO } from "../utils";

const CATEGORY_META: Record<
  ActivityLogCategory,
  {
    label: string;
    badgeCls: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }
> = {
  AUTH: {
    label: "Login & Sesi",
    badgeCls: "bg-indigo-50 text-indigo-700 border-indigo-200",
    icon: KeyRound,
  },
  INVOICE: {
    label: "Faktur",
    badgeCls: "bg-blue-50 text-blue-700 border-blue-200",
    icon: FileText,
  },
  PAYMENT: {
    label: "Pembayaran",
    badgeCls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: Receipt,
  },
  CUSTOMER: {
    label: "Konsumen",
    badgeCls: "bg-cyan-50 text-cyan-700 border-cyan-200",
    icon: Users,
  },
  ACCOUNT: {
    label: "Akun & Hak Akses",
    badgeCls: "bg-amber-50 text-amber-800 border-amber-200",
    icon: Crown,
  },
  SETTINGS: {
    label: "Pengaturan",
    badgeCls: "bg-violet-50 text-violet-700 border-violet-200",
    icon: SettingsIcon,
  },
  DATA: {
    label: "Data & Backup",
    badgeCls: "bg-rose-50 text-rose-700 border-rose-200",
    icon: Database,
  },
  REPORT: {
    label: "Laporan & Ekspor",
    badgeCls: "bg-teal-50 text-teal-700 border-teal-200",
    icon: FileSpreadsheet,
  },
};

export function ActivityLogView() {
  const { isSuperuser } = useAuth();
  const { activeProvider, resyncVersion } = useDatabase();
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [logLimit, setLogLimit] = useState(200);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<ActivityLogCategory | "ALL">("ALL");
  const [transferFilter, setTransferFilter] = useState<"ALL" | "FILES_ONLY" | "UPLOAD" | "DOWNLOAD">("ALL");
  const [actorFilter, setActorFilter] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<"ALL" | "TODAY" | "7D" | "30D">("ALL");
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    if (!isSuperuser) {
      setLogs([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    if (activeProvider === "firebase") {
      setIsLoading(true);
      const q = query(
        collection(db, ACTIVITY_LOGS_COLLECTION),
        orderBy("createdAt", "desc"),
        limit(logLimit)
      );
      const unsubscribe = onSnapshot(
        q,
        (snap) => {
          if (cancelled) return;
          const items: ActivityLogEntry[] = [];
          snap.forEach((docSnap) => {
            items.push(docSnap.data() as ActivityLogEntry);
          });
          setLogs(items);
          setIsLoading(false);
        },
        (err) => {
          console.error("Failed loading activity logs:", err);
          if (!cancelled) setIsLoading(false);
        }
      );

      return () => {
        cancelled = true;
        unsubscribe();
      };
    }

    const fetchSupabaseLogs = async () => {
      try {
        const res = await apiFetch(`/api/supabase/activity-logs?limit=${logLimit}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { logs?: ActivityLogEntry[] };
        if (!cancelled) {
          setLogs(Array.isArray(json.logs) ? json.logs : []);
        }
      } catch (err) {
        console.error("Failed loading Supabase activity logs:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    setIsLoading(true);
    void fetchSupabaseLogs();
    const timer = window.setInterval(() => {
      void fetchSupabaseLogs();
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isSuperuser, logLimit, activeProvider, resyncVersion]);

  const visibleLogs = useMemo(
    () => logs.filter((entry) => !isDeveloperActivityEntry(entry)),
    [logs]
  );

  const actorOptions = useMemo(() => {
    const names = new Set<string>();
    visibleLogs.forEach((l) => {
      if (l.actorUsername) names.add(l.actorUsername);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [visibleLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    const todayStr = getTodayLocalISO();

    return visibleLogs.filter((entry) => {
      if (categoryFilter !== "ALL" && entry.category !== categoryFilter) {
        return false;
      }
      if (transferFilter !== "ALL") {
        const dir = getFileTransferDirection(entry);
        if (transferFilter === "FILES_ONLY" && !dir) return false;
        if (transferFilter === "UPLOAD" && dir !== "UPLOAD") return false;
        if (transferFilter === "DOWNLOAD" && dir !== "DOWNLOAD") return false;
      }
      if (actorFilter !== "ALL" && entry.actorUsername !== actorFilter) {
        return false;
      }
      if (dateFilter !== "ALL") {
        const ts = new Date(entry.createdAt).getTime();
        if (Number.isNaN(ts)) return false;
        if (dateFilter === "TODAY") {
          const localIso = new Date(ts - new Date().getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 10);
          if (localIso !== todayStr) return false;
        } else if (dateFilter === "7D" && now - ts > 7 * 86400000) {
          return false;
        } else if (dateFilter === "30D" && now - ts > 30 * 86400000) {
          return false;
        }
      }
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.actorUsername.toLowerCase().includes(q) ||
        entry.actorDisplayName.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q)
      );
    });
  }, [visibleLogs, categoryFilter, transferFilter, actorFilter, dateFilter, searchQuery]);

  const stats = useMemo(() => {
    const todayStr = getTodayLocalISO();
    const offsetMs = new Date().getTimezoneOffset() * 60000;
    let todayCount = 0;
    let authAccountCount = 0;
    let transactionCount = 0;
    let fileTransferCount = 0;

    visibleLogs.forEach((l) => {
      const ts = new Date(l.createdAt).getTime();
      if (!Number.isNaN(ts)) {
        const localDay = new Date(ts - offsetMs).toISOString().slice(0, 10);
        if (localDay === todayStr) todayCount++;
      }
      if (l.category === "AUTH" || l.category === "ACCOUNT") authAccountCount++;
      if (l.category === "INVOICE" || l.category === "PAYMENT") transactionCount++;
      if (isFileTransferLog(l)) fileTransferCount++;
    });

    return {
      total: visibleLogs.length,
      todayCount,
      authAccountCount,
      transactionCount,
      fileTransferCount,
    };
  }, [visibleLogs]);

  if (!isSuperuser) {
    return (
      <div className="w-full max-w-3xl mx-auto rounded-2xl border border-rose-200 bg-white shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-6 py-5 text-white flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 flex items-center justify-center shrink-0">
            <ShieldAlert size={22} />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold">
              Akses Terbatas — Khusus Superuser
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Halaman Log Aktivitas hanya dapat dibuka oleh akun dengan peran Superuser.
            </p>
          </div>
        </div>
        <div className="p-6 text-sm text-slate-600 leading-relaxed">
          Pastikan fitur login aplikasi aktif dan Anda masuk menggunakan akun berstatus{" "}
          <span className="font-bold text-slate-900">Superuser</span> untuk memantau seluruh catatan aktivitas pengguna, perubahan hak akses, dan transaksi.
        </div>
      </div>
    );
  }

  const handleExportExcel = () => {
    const rows = [
      [
        "Waktu",
        "Kategori",
        "Aksi",
        "Judul Aktivitas",
        "Keterangan",
        "Target / File",
        "Username Pelaku",
        "Nama Pelaku",
        "Peran",
      ],
      ...filteredLogs.map((entry) => [
        formatIndonesianDateTime(entry.createdAt),
        CATEGORY_META[entry.category]?.label || entry.category,
        entry.action,
        entry.title,
        entry.description,
        entry.targetId || "-",
        entry.actorUsername,
        entry.actorDisplayName || "-",
        entry.actorRole === "superuser"
          ? "Superuser"
          : entry.actorRole === "user"
          ? "Pengguna"
          : "Tanpa Login",
      ]),
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [
      { wch: 22 },
      { wch: 18 },
      { wch: 24 },
      { wch: 30 },
      { wch: 52 },
      { wch: 26 },
      { wch: 18 },
      { wch: 20 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, "Log Aktivitas");
    const filename = `log_aktivitas_${getTodayLocalISO()}.xlsx`;
    const byteSize = writeXlsxAndMeasure(XLSX.write, wb, filename);

    void logActivity({
      category: "DATA",
      action: "EXPORT_ACTIVITY_LOG_EXCEL",
      title: `Download Excel Log Aktivitas (${filteredLogs.length} Baris)`,
      description: `Mengunduh file ${filename} (${formatFileSize(
        byteSize
      )}, format XLSX, 1 sheet "Log Aktivitas", ${
        filteredLogs.length
      } catatan). Filter: kategori=${categoryFilter}, transfer=${transferFilter}, akun=${actorFilter}, periode=${dateFilter}${
        searchQuery.trim() ? `, cari="${searchQuery.trim()}"` : ""
      }.`,
      targetId: filename,
    });
  };

  const handleDeleteSingleLog = async (entry: ActivityLogEntry) => {
    try {
      if (activeProvider === "supabase") {
        const res = await apiFetch(`/api/supabase/activity-logs/${encodeURIComponent(entry.id)}`, {
          method: "DELETE",
        });
        if (res.ok) {
          setLogs((prev) => prev.filter((item) => item.id !== entry.id));
        }
      } else {
        await deleteDoc(doc(db, ACTIVITY_LOGS_COLLECTION, entry.id));
      }
      void logActivity({
        category: "DATA",
        action: "ACTIVITY_LOG_DELETED",
        title: `Hapus 1 Catatan Log (${entry.action})`,
        description: `Menghapus entri log "${entry.title}" milik ${entry.actorUsername} (${formatIndonesianDateTime(
          entry.createdAt
        )}).`,
        targetId: entry.id,
      });
    } catch (err) {
      console.error("Failed deleting activity log entry:", err);
    }
  };

  const handleClearVisibleLogs = async () => {
    if (isClearing || logs.length === 0) return;
    setIsClearing(true);
    const clearedCount = logs.length;
    try {
      if (activeProvider === "supabase") {
        const res = await apiFetch("/api/supabase/activity-logs", {
          method: "DELETE",
        });
        if (res.ok) {
          setLogs([]);
          setConfirmClearOpen(false);
        }
      } else {
        const batchSize = 400;
        for (let i = 0; i < logs.length; i += batchSize) {
          const batch = writeBatch(db);
          logs.slice(i, i + batchSize).forEach((entry) => {
            batch.delete(doc(db, ACTIVITY_LOGS_COLLECTION, entry.id));
          });
          await batch.commit();
        }
        setConfirmClearOpen(false);
      }
      await logActivity({
        category: "DATA",
        action: "ACTIVITY_LOGS_CLEARED",
        title: `Bersihkan ${clearedCount} Catatan Log Aktivitas`,
        description: `Superuser membersihkan seluruh ${clearedCount} catatan log aktivitas yang tersimpan di database ${
          activeProvider === "supabase" ? "Supabase" : "Firebase"
        }.`,
      });
    } catch (err) {
      console.error("Failed clearing activity logs:", err);
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="space-y-5 w-full max-w-6xl mx-auto">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-b from-indigo-500 to-indigo-700 text-white flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_0_#312e81]">
              <Activity size={21} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Log Aktivitas Sistem
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-extrabold">
                  <Crown size={11} />
                  Khusus Superuser
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Rekam jejak otomatis login akun, transaksi faktur/pembayaran, perubahan hak akses, dan pemeliharaan data.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredLogs.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet size={15} className="text-emerald-600" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              disabled={visibleLogs.length === 0}
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-bold text-rose-700 transition-colors disabled:opacity-50"
            >
              <Trash2 size={14} />
              <span>Bersihkan Log</span>
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Log Tersimpan
            </span>
            <span className="text-lg font-extrabold text-slate-900">{stats.total}</span>
          </div>
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-2.5">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-600">
              Aktivitas Hari Ini
            </span>
            <span className="text-lg font-extrabold text-blue-900">{stats.todayCount}</span>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-700">
              Login & Hak Akses
            </span>
            <span className="text-lg font-extrabold text-amber-950">{stats.authAccountCount}</span>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Faktur & Pembayaran
            </span>
            <span className="text-lg font-extrabold text-emerald-950">{stats.transactionCount}</span>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-3.5 py-2.5 col-span-2 sm:col-span-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Upload & Download File
            </span>
            <span className="text-lg font-extrabold text-rose-950">{stats.fileTransferCount}</span>
          </div>
        </div>
      </div>

      {/* Filters & Search Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("ALL")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              categoryFilter === "ALL"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Semua Kategori
          </button>
          {(Object.keys(CATEGORY_META) as ActivityLogCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                categoryFilter === cat
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {CATEGORY_META[cat].label}
            </button>
          ))}
        </div>

        {/* File Transfer Quick Filters */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
          <span className="text-[11px] font-bold text-slate-500 mr-1">Filter Transfer File:</span>
          {[
            { id: "ALL" as const, label: "Semua Aktivitas" },
            { id: "FILES_ONLY" as const, label: "Semua Upload & Download" },
            { id: "UPLOAD" as const, label: "Upload File Saja" },
            { id: "DOWNLOAD" as const, label: "Download & Cetak Saja" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTransferFilter(opt.id)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                transferFilter === opt.id
                  ? "bg-rose-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {opt.id === "UPLOAD" && <Upload size={11} />}
              {opt.id === "DOWNLOAD" && <Download size={11} />}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-6 relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari username, faktur, keterangan aktivitas..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="ALL">Semua Akun Pelaku</option>
              {actorOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={dateFilter}
              onChange={(e) =>
                setDateFilter(e.target.value as "ALL" | "TODAY" | "7D" | "30D")
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="ALL">Semua Waktu</option>
              <option value="TODAY">Hari Ini</option>
              <option value="7D">7 Hari Terakhir</option>
              <option value="30D">30 Hari Terakhir</option>
            </select>
          </div>
        </div>
      </div>

      {/* Log Timeline */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs sm:text-sm text-slate-500">
            Memuat catatan aktivitas...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Lock size={24} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-700">
              Belum ada catatan aktivitas yang sesuai filter
            </p>
            <p className="text-xs text-slate-500">
              Setiap transaksi, login akun, dan perubahan pengaturan akan tercatat otomatis di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLogs.map((entry) => {
              const meta = CATEGORY_META[entry.category] || CATEGORY_META.SETTINGS;
              const CatIcon = meta.icon;
              return (
                <div
                  key={entry.id}
                  className="p-4 sm:px-6 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${meta.badgeCls}`}
                    >
                      <CatIcon size={16} />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">
                          {entry.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeCls}`}
                        >
                          {meta.label}
                        </span>
                        {getFileTransferDirection(entry) === "UPLOAD" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-800 border border-cyan-200 text-[10px] font-bold">
                            <Upload size={10} />
                            <span>Upload File</span>
                          </span>
                        )}
                        {getFileTransferDirection(entry) === "DOWNLOAD" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">
                            <Download size={10} />
                            <span>Download File</span>
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            entry.actorRole === "superuser"
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : entry.actorRole === "user"
                              ? "bg-slate-100 text-slate-700 border border-slate-200"
                              : "bg-slate-50 text-slate-500 border border-slate-200"
                          }`}
                        >
                          {entry.actorRole === "superuser" ? (
                            <Crown size={10} />
                          ) : (
                            <User size={10} />
                          )}
                          <span>
                            {entry.actorUsername}
                            {entry.actorDisplayName ? ` (${entry.actorDisplayName})` : ""}
                          </span>
                        </span>
                      </div>
                      {entry.description && (
                        <p className="text-xs text-slate-600 leading-relaxed break-words">
                          {entry.description}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-400">
                        {formatIndonesianDateTime(entry.createdAt)} · Kode: {entry.action}
                        {entry.targetId ? ` · Target: ${entry.targetId}` : ""}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeleteSingleLog(entry)}
                    className="self-end sm:self-center p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                    title="Hapus catatan log ini"
                    aria-label="Hapus catatan log"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {logs.length >= logLimit && (
          <div className="p-4 border-t border-slate-100 bg-slate-50/70 text-center">
            <button
              type="button"
              onClick={() => setLogLimit((prev) => prev + 200)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              <RefreshCw size={13} />
              <span>Muat Lebih Banyak Catatan</span>
            </button>
          </div>
        )}
      </div>

      {/* Clear Confirmation Modal */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isClearing && setConfirmClearOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900">
                  Bersihkan Log Aktivitas?
                </h4>
              </div>
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setConfirmClearOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Seluruh {visibleLogs.length} catatan aktivitas yang tampil akan dihapus permanen dari riwayat log. Pastikan Anda sudah mengekspor ke Excel jika masih dibutuhkan.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={handleClearVisibleLogs}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-bold text-white disabled:opacity-50"
              >
                {isClearing ? "Membersihkan..." : "Ya, Bersihkan Log"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
