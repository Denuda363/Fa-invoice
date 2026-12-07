import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Crown,
  Database,
  Flame,
  Layers,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useDatabase } from "../context/DatabaseContext";
import {
  DatabaseProvider,
  MigrationDirection,
  MigrationMode,
  MigrationResult,
  MigrationScopes,
} from "../types";
import {
  SUPABASE_SCHEMA_SQL,
  buildSupabaseTablesSql,
} from "../utils/supabaseSchemaSql";
import { logActivity } from "../utils/activityLogger";
import { formatIndonesianDateTime } from "../utils/licensePricing";

export function DatabaseSettingsPanel() {
  const { canManageAccounts } = useAuth();
  const {
    activeProvider,
    engineConfig,
    dbStatus,
    isLoadingStatus,
    refreshStatus,
    initializeSupabaseSchema,
    switchDatabase,
    migrateDatabase,
  } = useDatabase();

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isInitializingSchema, setIsInitializingSchema] = useState(false);
  const [isInitializingFirebase, setIsInitializingFirebase] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [confirmSwitchTarget, setConfirmSwitchTarget] =
    useState<DatabaseProvider | null>(null);

  const [showSqlPreview, setShowSqlPreview] = useState(false);
  const [sqlPreviewScope, setSqlPreviewScope] = useState<"missing" | "all">("missing");
  const [copiedSqlMode, setCopiedSqlMode] = useState<"missing" | "all" | null>(null);

  const [direction, setDirection] = useState<MigrationDirection>(
    "firebase-to-supabase"
  );
  const [mode, setMode] = useState<MigrationMode>("merge");
  const [scopes, setScopes] = useState<MigrationScopes>({
    appData: true,
    appAuth: true,
    licensing: true,
    activityLogs: true,
  });
  const [confirmMigrateOpen, setConfirmMigrateOpen] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [lastMigrationResult, setLastMigrationResult] =
    useState<MigrationResult | null>(null);

  const showMsg = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
  };

  if (!canManageAccounts) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-white shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-6 py-5 text-white flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 flex items-center justify-center shrink-0">
            <ShieldAlert size={22} />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">
              Akses Terbatas — Khusus Superuser
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Pengaturan pilihan database dan migrasi data antar database hanya dapat diakses oleh akun Superuser.
            </p>
          </div>
        </div>
        <div className="p-6 text-sm text-slate-600 leading-relaxed">
          Anda sedang masuk sebagai pengguna standar. Hubungi pemilik atau akun{" "}
          <span className="font-bold text-slate-900">Superuser</span> apabila perlu memindahkan atau menyinkronkan database.
        </div>
      </div>
    );
  }

  const supabaseConfigured = Boolean(dbStatus?.supabaseConfigured);
  const supabaseConnected = Boolean(dbStatus?.supabaseConnected);
  const pgDirectConfigured = Boolean(dbStatus?.pgDirectConfigured);
  const schemaReady = Boolean(dbStatus?.schemaReady);
  const tableChecks = dbStatus?.tableChecks || [];
  const missingTables = dbStatus?.missingTables || [];
  const firebaseConnected = dbStatus ? Boolean(dbStatus.firebaseConnected) : true;
  const firebaseReady = Boolean(dbStatus?.firebaseReady);
  const firebaseChecks = dbStatus?.firebaseChecks || [];

  const activeSqlScript =
    sqlPreviewScope === "missing" && missingTables.length > 0
      ? buildSupabaseTablesSql(missingTables)
      : SUPABASE_SCHEMA_SQL;

  const handleCopySql = async (scope: "missing" | "all") => {
    const targetTables = scope === "missing" && missingTables.length > 0 ? missingTables : undefined;
    const sqlText =
      scope === "missing" && targetTables
        ? buildSupabaseTablesSql(targetTables)
        : SUPABASE_SCHEMA_SQL;
    try {
      await navigator.clipboard.writeText(sqlText);
      setCopiedSqlMode(scope);
      window.setTimeout(() => setCopiedSqlMode(null), 2500);
      void logActivity({
        category: "SETTINGS",
        action: "DATABASE_SQL_SCRIPT_COPIED",
        title:
          scope === "missing" && targetTables
            ? `Salin Script SQL ${targetTables.length} Tabel Belum Tersedia`
            : "Salin Script SQL Lengkap Supabase",
        description: `Menyalin script SQL PostgreSQL (${
          targetTables ? targetTables.join(", ") : "5 tabel utama"
        }, ${sqlText.length} karakter) ke clipboard.`,
      });
    } catch {
      showMsg("error", "Gagal menyalin SQL ke clipboard. Gunakan pratinjau SQL di bawah.");
      setSqlPreviewScope(scope);
      setShowSqlPreview(true);
    }
  };

  const handleManualCheckDatabase = async () => {
    setFeedback(null);
    const result = await refreshStatus({ logCheck: true });
    if (!result) {
      showMsg("error", "Gagal memeriksa status koneksi database.");
      return;
    }
    const readyTables = result.tableChecks.filter((t) => t.exists).length;
    const totalTables = result.tableChecks.length;
    if (result.schemaReady && result.firebaseReady) {
      showMsg(
        "success",
        `Pemeriksaan selesai: Firebase terhubung & lengkap, Supabase terhubung (${readyTables}/${totalTables} tabel tersedia).`
      );
    } else if (result.missingTables.length > 0) {
      showMsg(
        "error",
        `Pemeriksaan selesai: ${result.missingTables.length} tabel Supabase belum tersedia (${result.missingTables.join(
          ", "
        )}). Gunakan Buat Tabel Otomatis atau Salin Script SQL.`
      );
    } else {
      showMsg("success", "Pemeriksaan database dan tabel selesai diperbarui.");
    }
  };

  const handleAutoInitSchema = async () => {
    if (isInitializingSchema) return;
    setIsInitializingSchema(true);
    setFeedback(null);
    try {
      const res = await initializeSupabaseSchema({
        target: "supabase",
        tables: missingTables.length > 0 ? missingTables : undefined,
      });
      showMsg(res.ok ? "success" : "error", res.message);
      if (!res.ok) {
        setSqlPreviewScope(missingTables.length > 0 ? "missing" : "all");
        setShowSqlPreview(true);
      }
    } catch (err) {
      showMsg(
        "error",
        err instanceof Error ? err.message : "Gagal membuat tabel Supabase."
      );
    } finally {
      setIsInitializingSchema(false);
    }
  };

  const handleAutoInitFirebaseDocs = async () => {
    if (isInitializingFirebase) return;
    setIsInitializingFirebase(true);
    setFeedback(null);
    try {
      const res = await initializeSupabaseSchema({ target: "firebase" });
      showMsg(res.ok ? "success" : "error", res.message);
    } catch (err) {
      showMsg(
        "error",
        err instanceof Error ? err.message : "Gagal membuat dokumen dasar Firebase."
      );
    } finally {
      setIsInitializingFirebase(false);
    }
  };

  const handleConfirmSwitch = async () => {
    if (!confirmSwitchTarget || isSwitching) return;
    setIsSwitching(true);
    setFeedback(null);
    try {
      await switchDatabase(confirmSwitchTarget);
      showMsg(
        "success",
        `Penyimpanan utama berhasil dialihkan ke ${
          confirmSwitchTarget === "supabase"
            ? "Supabase (PostgreSQL)"
            : "Firebase Firestore"
        }.`
      );
      setConfirmSwitchTarget(null);
    } catch (err) {
      showMsg(
        "error",
        err instanceof Error ? err.message : "Gagal mengganti engine database."
      );
    } finally {
      setIsSwitching(false);
    }
  };

  const handleConfirmMigrate = async () => {
    if (isMigrating) return;
    setIsMigrating(true);
    setFeedback(null);
    try {
      const result = await migrateDatabase({ direction, mode, scopes });
      setLastMigrationResult(result);
      setConfirmMigrateOpen(false);
      showMsg(
        "success",
        `Migrasi ${
          direction === "firebase-to-supabase"
            ? "Firebase → Supabase"
            : "Supabase → Firebase"
        } berhasil diselesaikan.`
      );
    } catch (err) {
      showMsg(
        "error",
        err instanceof Error ? err.message : "Gagal menjalankan migrasi data."
      );
    } finally {
      setIsMigrating(false);
    }
  };

  const anyScopeSelected =
    scopes.appData || scopes.appAuth || scopes.licensing || scopes.activityLogs;

  const canRunMigration = supabaseConfigured && schemaReady && anyScopeSelected;

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-b from-emerald-500 to-teal-700 text-white flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#115e59]">
              <Database size={21} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                  Engine Database & Migrasi Data
                </h3>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-extrabold">
                  <Crown size={11} />
                  Khusus Superuser
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Pilih database aktif antara Firebase Firestore atau Supabase PostgreSQL, serta migrasikan seluruh data secara dua arah.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoadingStatus}
            onClick={() => void handleManualCheckDatabase()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition-colors shrink-0 disabled:opacity-50"
          >
            <RefreshCw size={14} className={isLoadingStatus ? "animate-spin" : ""} />
            <span>Cek Database & Tabel Sekarang</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
              feedback.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {feedback.type === "success" ? (
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle size={18} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="Tutup pesan"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Dual Database Provider Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Firebase Card */}
          <div
            className={`rounded-2xl border p-5 transition-all flex flex-col justify-between gap-4 ${
              activeProvider === "firebase"
                ? "border-amber-400 bg-amber-50/40 ring-2 ring-amber-500/20"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-amber-500 to-orange-600 text-white flex items-center justify-center shrink-0 shadow-[0_3px_0_#9a3412]">
                    <Flame size={19} />
                  </div>
                  <div>
                    <h4 className="text-base font-extrabold text-slate-900">
                      Firebase Firestore
                    </h4>
                    <p className="text-xs text-slate-500">
                      Cloud NoSQL sinkronisasi real-time
                    </p>
                  </div>
                </div>
                {activeProvider === "firebase" ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                    Database Aktif
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                    Siap Pakai
                  </span>
                )}
              </div>

              {dbStatus?.firebaseCounts && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Faktur
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.invoices}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Konsumen
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.customers}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Akun Login
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.authAccounts}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Kode Aktivasi
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.activationCodes}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Pesanan
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.activationOrders}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Log Aktivitas
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.firebaseCounts.activityLogs}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {activeProvider === "firebase"
                  ? `Diaktifkan oleh ${engineConfig.updatedBy}`
                  : "Klik untuk kembali memakai Firebase"}
              </span>
              <button
                type="button"
                disabled={activeProvider === "firebase" || isSwitching}
                onClick={() => setConfirmSwitchTarget("firebase")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeProvider === "firebase"
                    ? "bg-emerald-100 text-emerald-800 cursor-default"
                    : "bg-slate-900 hover:bg-slate-800 text-white"
                }`}
              >
                {activeProvider === "firebase" ? "Sedang Digunakan" : "Gunakan Firebase"}
              </button>
            </div>
          </div>

          {/* Supabase Card */}
          <div
            className={`rounded-2xl border p-5 transition-all flex flex-col justify-between gap-4 ${
              activeProvider === "supabase"
                ? "border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/20"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-700 text-white flex items-center justify-center shrink-0 shadow-[0_3px_0_#065f46]">
                    <Server size={19} />
                  </div>
                  <div>
                    <h4 className="text-base font-extrabold text-slate-900">
                      Supabase PostgreSQL
                    </h4>
                    <p className="text-xs text-slate-500">
                      {dbStatus?.supabaseProjectHost
                        ? dbStatus.supabaseProjectHost
                        : "Server PostgreSQL via API aman"}
                    </p>
                  </div>
                </div>
                {activeProvider === "supabase" ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                    Database Aktif
                  </span>
                ) : supabaseConfigured && schemaReady ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                    Siap Digunakan
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                    Perlu Pengaturan
                  </span>
                )}
              </div>

              {/* Status Checklist */}
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="font-semibold text-slate-700">
                    Kredensial Server (Secrets)
                  </span>
                  <span
                    className={`font-bold ${
                      supabaseConfigured ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    {supabaseConfigured ? "Terkonfigurasi" : "Belum Disetel"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="font-semibold text-slate-700">
                    Skema 5 Tabel PostgreSQL
                  </span>
                  <span
                    className={`font-bold ${
                      schemaReady ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {schemaReady ? "Lengkap & Siap" : "Belum Lengkap"}
                  </span>
                </div>
              </div>

              {dbStatus?.supabaseCounts && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Faktur
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.invoices}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Konsumen
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.customers}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Akun Login
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.authAccounts}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Kode Aktivasi
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.activationCodes}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Pesanan
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.activationOrders}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2">
                    <span className="block text-[10px] text-slate-400 font-bold uppercase">
                      Log Aktivitas
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {dbStatus.supabaseCounts.activityLogs}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {!supabaseConfigured
                  ? "Setel Secrets server lebih dulu"
                  : !schemaReady
                  ? "Buat 5 tabel Supabase lebih dulu"
                  : activeProvider === "supabase"
                  ? `Diaktifkan oleh ${engineConfig.updatedBy}`
                  : "Siap dialihkan kapan saja"}
              </span>
              <button
                type="button"
                disabled={
                  activeProvider === "supabase" ||
                  !supabaseConfigured ||
                  !schemaReady ||
                  isSwitching
                }
                onClick={() => setConfirmSwitchTarget("supabase")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-50 ${
                  activeProvider === "supabase"
                    ? "bg-emerald-100 text-emerald-800 cursor-default"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white"
                }`}
              >
                {activeProvider === "supabase" ? "Sedang Digunakan" : "Gunakan Supabase"}
              </button>
            </div>
          </div>
        </div>

        {/* Detailed Database & Table Inspection Box (Always Visible) */}
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            !supabaseConfigured || !schemaReady || !firebaseReady
              ? "border-amber-200 bg-amber-50/60"
              : "border-emerald-200 bg-emerald-50/40"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Wrench
                size={18}
                className={
                  !supabaseConfigured || !schemaReady || !firebaseReady
                    ? "text-amber-700 shrink-0 mt-0.5"
                    : "text-emerald-700 shrink-0 mt-0.5"
                }
              />
              <div>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Pemeriksaan Koneksi, Tabel Supabase & Koleksi Firebase
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  Pantau ketersediaan setiap tabel/dokumen database. Jika ada yang belum tersedia, buat otomatis atau salin script SQL-nya.
                  {dbStatus?.checkedAt && (
                    <span className="ml-1.5 text-slate-500">
                      (Terakhir dicek: {formatIndonesianDateTime(dbStatus.checkedAt)})
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isLoadingStatus}
              onClick={() => void handleManualCheckDatabase()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 shrink-0 disabled:opacity-50"
            >
              <RefreshCw size={13} className={isLoadingStatus ? "animate-spin" : ""} />
              <span>Cek Ulang</span>
            </button>
          </div>

          {!supabaseConfigured && (
            <p className="text-xs text-amber-900 leading-relaxed bg-white/80 border border-amber-200 rounded-xl px-3.5 py-2.5">
              Kunci Supabase disimpan di environment secrets server. Tambahkan{" "}
              <code className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-bold">
                SUPABASE_URL
              </code>
              ,{" "}
              <code className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-bold">
                SUPABASE_SERVICE_ROLE_KEY
              </code>
              , dan{" "}
              <code className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-bold">
                SUPABASE_DB_URL
              </code>{" "}
              (atau{" "}
              <code className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-bold">
                SUPABASE_DB_PASSWORD
              </code>
              ) melalui panel Secrets agar tabel dapat diperiksa & dibuat otomatis.
            </p>
          )}

          {/* Side-by-side Table & Collection Inspection */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Supabase Tables */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Server size={15} className="text-emerald-600" />
                  <span className="text-xs font-extrabold text-slate-900">
                    Tabel Supabase PostgreSQL
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    schemaReady
                      ? "bg-emerald-100 text-emerald-800"
                      : supabaseConnected
                      ? "bg-amber-100 text-amber-800"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {schemaReady
                    ? `${tableChecks.length}/${tableChecks.length} Tersedia`
                    : supabaseConfigured
                    ? `${tableChecks.filter((t) => t.exists).length}/${tableChecks.length} Tersedia`
                    : "Belum Terkonfigurasi"}
                </span>
              </div>

              {dbStatus?.supabaseError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] text-rose-700 font-medium">
                  {dbStatus.supabaseError}
                </div>
              )}

              <div className="space-y-1.5">
                {tableChecks.map((tbl) => (
                  <div
                    key={tbl.name}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                      tbl.exists
                        ? "border-emerald-200/80 bg-emerald-50/40"
                        : "border-amber-200 bg-amber-50/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <code className="font-mono font-bold text-[11px] text-slate-900">
                          public.{tbl.name}
                        </code>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{tbl.label}</p>
                      {!tbl.exists && tbl.error && (
                        <p className="text-[10px] text-amber-800 mt-0.5 truncate" title={tbl.error}>
                          {tbl.error}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {tbl.exists ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          <Check size={11} />
                          Tersedia ({tbl.rowCount ?? 0})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                          <AlertTriangle size={11} />
                          Belum Tersedia
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Supabase Auto-Create & Script Copy Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                {!schemaReady && pgDirectConfigured && (
                  <button
                    type="button"
                    disabled={isInitializingSchema}
                    onClick={() => void handleAutoInitSchema()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isInitializingSchema ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    <span>
                      Buat {missingTables.length > 0 ? `${missingTables.length} Tabel` : "Tabel"} Otomatis
                    </span>
                  </button>
                )}

                {missingTables.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopySql("missing")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200/80 border border-amber-300 text-amber-950 text-xs font-bold"
                  >
                    {copiedSqlMode === "missing" ? (
                      <Check size={13} />
                    ) : (
                      <ClipboardCopy size={13} />
                    )}
                    <span>
                      {copiedSqlMode === "missing"
                        ? "Script Tersalin!"
                        : `Copy Script Tabel Belum Ada (${missingTables.length})`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopySql("all")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/70 border border-slate-300 text-slate-800 text-xs font-bold"
                >
                  {copiedSqlMode === "all" ? <Check size={13} /> : <ClipboardCopy size={13} />}
                  <span>
                    {copiedSqlMode === "all" ? "SQL Lengkap Tersalin!" : "Copy Semua Script SQL"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!showSqlPreview) {
                      setSqlPreviewScope(missingTables.length > 0 ? "missing" : "all");
                    }
                    setShowSqlPreview((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>{showSqlPreview ? "Tutup Script" : "Lihat Script SQL"}</span>
                </button>
              </div>

              {!schemaReady && !pgDirectConfigured && (
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  Untuk tombol <span className="font-bold">Buat Tabel Otomatis</span>, tambahkan{" "}
                  <code className="font-mono font-bold">SUPABASE_DB_URL</code> atau{" "}
                  <code className="font-mono font-bold">SUPABASE_DB_PASSWORD</code> di Secrets server, atau langsung salin script SQL di atas dan jalankan di Supabase SQL Editor.
                </p>
              )}
            </div>

            {/* Firebase Collections & Baseline Docs */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Flame size={15} className="text-amber-600" />
                  <span className="text-xs font-extrabold text-slate-900">
                    Dokumen & Koleksi Firebase Firestore
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    !firebaseConnected
                      ? "bg-rose-100 text-rose-700"
                      : firebaseReady
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {!firebaseConnected
                    ? "Koneksi Bermasalah"
                    : firebaseReady
                    ? "Lengkap & Terhubung"
                    : "Ada Dokumen Belum Dibuat"}
                </span>
              </div>

              {dbStatus?.firebaseError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] text-rose-700 font-medium">
                  {dbStatus.firebaseError}
                </div>
              )}

              <div className="space-y-1.5">
                {firebaseChecks.map((item) => (
                  <div
                    key={item.path}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                      item.exists
                        ? "border-emerald-200/80 bg-emerald-50/40"
                        : "border-amber-200 bg-amber-50/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <code className="font-mono font-bold text-[11px] text-slate-900">
                          /{item.path}
                        </code>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                          {item.kind === "document" ? "Dokumen" : "Koleksi"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      {item.exists ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          <Check size={11} />
                          Tersedia ({item.count ?? 0})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                          <AlertTriangle size={11} />
                          Belum Dibuat
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {!firebaseReady && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={isInitializingFirebase}
                    onClick={() => void handleAutoInitFirebaseDocs()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isInitializingFirebase ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    <span>Buat Dokumen Dasar Firebase Otomatis</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {showSqlPreview && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  {missingTables.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSqlPreviewScope("missing")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                        sqlPreviewScope === "missing"
                          ? "bg-amber-100 border-amber-300 text-amber-950"
                          : "bg-white border-slate-200 text-slate-600"
                      }`}
                    >
                      Tabel Belum Tersedia ({missingTables.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSqlPreviewScope("all")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      sqlPreviewScope === "all" || missingTables.length === 0
                        ? "bg-slate-900 border-slate-900 text-white"
                        : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    Semua Tabel (5)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopySql(
                      sqlPreviewScope === "missing" && missingTables.length > 0
                        ? "missing"
                        : "all"
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  <ClipboardCopy size={12} />
                  <span>Copy Script Ini</span>
                </button>
              </div>
              <pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 text-slate-100 p-3.5 text-[11px] leading-relaxed font-mono">
                {activeSqlScript}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Bi-Directional Migration Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-[0_3px_0_#312e81]">
              <ArrowRightLeft size={18} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                Migrasi Data Dua Arah
              </h3>
              <p className="text-xs text-slate-500">
                Salin atau gabungkan data faktur, konsumen, akun login, lisensi, dan log aktivitas antar Firebase dan Supabase.
              </p>
            </div>
          </div>
        </div>

        {/* Step 1: Direction */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            1. Pilih Arah Migrasi
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDirection("firebase-to-supabase")}
              className={`rounded-xl border p-3.5 text-left transition-all flex items-center justify-between gap-3 ${
                direction === "firebase-to-supabase"
                  ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <span>Firebase</span>
                  <ArrowRight size={14} className="text-blue-600" />
                  <span>Supabase</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin data dari Firestore ke tabel PostgreSQL Supabase.
                </p>
              </div>
              <div
                className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                  direction === "firebase-to-supabase"
                    ? "border-blue-600 bg-blue-600"
                    : "border-slate-300"
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setDirection("supabase-to-firebase")}
              className={`rounded-xl border p-3.5 text-left transition-all flex items-center justify-between gap-3 ${
                direction === "supabase-to-firebase"
                  ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <span>Supabase</span>
                  <ArrowRight size={14} className="text-blue-600" />
                  <span>Firebase</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin data dari PostgreSQL Supabase kembali ke Firestore.
                </p>
              </div>
              <div
                className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                  direction === "supabase-to-firebase"
                    ? "border-blue-600 bg-blue-600"
                    : "border-slate-300"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Step 2: Data Scopes & Conflict Mode */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Data yang Dimigrasikan
            </label>
            <div className="space-y-2">
              {[
                {
                  key: "appData" as const,
                  title: "Data Usaha (Faktur, Konsumen & Profil)",
                  desc: "Seluruh faktur, riwayat pembayaran, data konsumen, dan profil perusahaan.",
                },
                {
                  key: "appAuth" as const,
                  title: "Konfigurasi Login & Akun Pengguna",
                  desc: "Pengaturan aktif/nonaktif login, daftar akun, peran Superuser, & hak akses.",
                },
                {
                  key: "licensing" as const,
                  title: "Lisensi, Paket Harga, Kode & Pesanan",
                  desc: "Status aktivasi, paket harga, kode sekali pakai, dan riwayat pesanan.",
                },
                {
                  key: "activityLogs" as const,
                  title: "Log Aktivitas Sistem",
                  desc: "Seluruh catatan audit aktivitas akun dan transaksi.",
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50/70 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={scopes[item.key]}
                    onChange={(e) =>
                      setScopes((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-bold text-slate-900">
                      {item.title}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {item.desc}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              3. Mode Penanganan Data Tujuan
            </label>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setMode("merge")}
                className={`w-full rounded-xl border p-3.5 text-left transition-all flex items-start gap-3 ${
                  mode === "merge"
                    ? "border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Layers
                  size={18}
                  className={
                    mode === "merge" ? "text-emerald-600 mt-0.5" : "text-slate-400 mt-0.5"
                  }
                />
                <div>
                  <span className="block text-sm font-extrabold text-slate-900">
                    Gabung Aman (Merge)
                  </span>
                  <span className="block text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Menambahkan data dari sumber yang belum ada di tujuan tanpa menghapus data existing di database tujuan.
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode("replace")}
                className={`w-full rounded-xl border p-3.5 text-left transition-all flex items-start gap-3 ${
                  mode === "replace"
                    ? "border-rose-400 bg-rose-50/60 ring-2 ring-rose-500/20"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <AlertTriangle
                  size={18}
                  className={
                    mode === "replace" ? "text-rose-600 mt-0.5" : "text-slate-400 mt-0.5"
                  }
                />
                <div>
                  <span className="block text-sm font-extrabold text-slate-900">
                    Timpa Penuh (Replace)
                  </span>
                  <span className="block text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Mengganti isi database tujuan untuk data yang dipilih agar identik dengan database sumber.
                  </span>
                </div>
              </button>
            </div>

            <div className="pt-3">
              <button
                type="button"
                disabled={!canRunMigration || isMigrating}
                onClick={() => setConfirmMigrateOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-3 text-sm font-extrabold text-white transition-all disabled:opacity-50"
              >
                <ArrowRightLeft size={16} />
                <span>
                  {direction === "firebase-to-supabase"
                    ? "Mulai Migrasi Firebase → Supabase"
                    : "Mulai Migrasi Supabase → Firebase"}
                </span>
              </button>
              {!canRunMigration && (
                <p className="text-[11px] text-amber-700 mt-1.5 font-medium">
                  {!supabaseConfigured
                    ? "Konfigurasi Secrets Supabase terlebih dahulu."
                    : !schemaReady
                    ? "Buat 5 tabel skema Supabase terlebih dahulu."
                    : "Pilih minimal satu kelompok data."}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Last Migration Summary */}
        {lastMigrationResult && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-emerald-900">
                <CheckCircle2 size={16} className="text-emerald-600" />
                <span>
                  Hasil Migrasi Terakhir (
                  {lastMigrationResult.direction === "firebase-to-supabase"
                    ? "Firebase → Supabase"
                    : "Supabase → Firebase"}
                  )
                </span>
              </div>
              <span className="text-[11px] text-emerald-700">
                {formatIndonesianDateTime(lastMigrationResult.completedAt)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs">
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Faktur</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.invoices}
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Konsumen</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.customers}
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Akun Login</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.authAccounts}
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Kode Aktivasi</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.activationCodes}
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Pesanan</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.activationOrders}
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                <span className="text-slate-500 block text-[10px]">Log Aktivitas</span>
                <span className="font-extrabold text-slate-900">
                  {lastMigrationResult.migrated.activityLogs}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Confirm Switch Modal */}
      {confirmSwitchTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isSwitching && setConfirmSwitchTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Database size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900">
                  Alihkan Database Aktif?
                </h4>
              </div>
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => setConfirmSwitchTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Aplikasi akan membaca dan menyimpan seluruh data ke{" "}
              <span className="font-bold text-slate-900">
                {confirmSwitchTarget === "supabase"
                  ? "Supabase PostgreSQL"
                  : "Firebase Firestore"}
              </span>
              . Pastikan Anda telah memigrasikan data terbaru ke database tersebut agar faktur dan akun tetap lengkap.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => setConfirmSwitchTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => void handleConfirmSwitch()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-sm font-bold text-white disabled:opacity-50 inline-flex items-center gap-2"
              >
                {isSwitching && <Loader2 size={14} className="animate-spin" />}
                <span>
                  Ya, Aktifkan{" "}
                  {confirmSwitchTarget === "supabase" ? "Supabase" : "Firebase"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Migration Modal */}
      {confirmMigrateOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isMigrating && setConfirmMigrateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    mode === "replace"
                      ? "bg-rose-100 text-rose-600"
                      : "bg-blue-100 text-blue-600"
                  }`}
                >
                  <ArrowRightLeft size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900">
                  Konfirmasi Migrasi Data
                </h4>
              </div>
              <button
                type="button"
                disabled={isMigrating}
                onClick={() => setConfirmMigrateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda akan memigrasikan data{" "}
              <span className="font-bold text-slate-900">
                {direction === "firebase-to-supabase"
                  ? "Firebase → Supabase"
                  : "Supabase → Firebase"}
              </span>{" "}
              dengan mode{" "}
              <span className="font-bold text-slate-900">
                {mode === "replace" ? "Timpa Penuh (Replace)" : "Gabung Aman (Merge)"}
              </span>
              .{" "}
              {mode === "replace"
                ? "Data existing pada kategori terpilih di database tujuan akan diganti dengan data dari sumber."
                : "Data yang sudah ada di database tujuan tetap aman dan data baru dari sumber akan ditambahkan."}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isMigrating}
                onClick={() => setConfirmMigrateOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isMigrating}
                onClick={() => void handleConfirmMigrate()}
                className={`px-4 py-2 rounded-xl text-sm font-bold text-white disabled:opacity-50 inline-flex items-center gap-2 ${
                  mode === "replace"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {isMigrating && <Loader2 size={14} className="animate-spin" />}
                <span>{isMigrating ? "Memproses..." : "Jalankan Migrasi"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
