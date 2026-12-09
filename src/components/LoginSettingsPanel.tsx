import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldOff,
  Eye,
  EyeOff,
  LogOut,
  CheckCircle2,
  AlertCircle,
  User,
  UserPlus,
  Pencil,
  Trash2,
  Search,
  Crown,
  X,
  Users,
  AlertTriangle,
  BadgeCheck,
  Shield,
  Sliders,
  Activity,
  Timer,
} from "lucide-react";
import { formatIdleTimeoutDuration, useAuth } from "../context/AuthContext";
import { useLicense } from "../context/LicenseContext";
import { AppAccountRole, AppFeatureKey, AppLoginAccount } from "../types";
import {
  ACCOUNT_PERMISSION_PRESETS,
  ALL_APP_FEATURE_KEYS,
  APP_FEATURE_CATALOG,
  FEATURE_CATEGORY_ORDER,
  FEATURE_PARENT_MAP,
  FeatureCategory,
  formatIndonesianDateTime,
} from "../utils/licensePricing";

interface AccountModalState {
  mode: "add" | "edit";
  accountId?: string;
}

interface LoginSettingsPanelProps {
  onOpenActivityLog?: () => void;
}

export function LoginSettingsPanel({ onOpenActivityLog }: LoginSettingsPanelProps) {
  const {
    authConfig,
    accounts,
    activeAccountCount,
    activeSuperuserCount,
    totalSuperuserCount,
    idleTimeoutSeconds,
    isLoginRequired,
    isAuthenticated,
    isSuperuser,
    canManageAccounts,
    currentUser,
    verifySuperuserSession,
    logout,
    setLoginEnabled,
    setIdleTimeoutSeconds,
    addLoginAccount,
    updateLoginAccount,
    deleteLoginAccount,
    changeOwnPassword,
  } = useAuth();
  const { isFeatureLocked, openLicenseModal } = useLicense();

  const toggleLocked = isFeatureLocked("SETTINGS_LOGIN_TOGGLE");
  const usernameLocked = isFeatureLocked("SETTINGS_LOGIN_USERNAME");

  const [isToggling, setIsToggling] = useState(false);
  const [timeoutUnit, setTimeoutUnit] = useState<"seconds" | "minutes">(
    idleTimeoutSeconds > 0 && idleTimeoutSeconds % 60 !== 0 ? "seconds" : "minutes"
  );
  const [timeoutInput, setTimeoutInput] = useState<string>(
    idleTimeoutSeconds > 0
      ? idleTimeoutSeconds % 60 === 0
        ? String(idleTimeoutSeconds / 60)
        : String(idleTimeoutSeconds)
      : "15"
  );
  const [isSavingTimeout, setIsSavingTimeout] = useState(false);

  useEffect(() => {
    if (idleTimeoutSeconds > 0) {
      if (idleTimeoutSeconds % 60 === 0) {
        setTimeoutUnit("minutes");
        setTimeoutInput(String(idleTimeoutSeconds / 60));
      } else {
        setTimeoutUnit("seconds");
        setTimeoutInput(String(idleTimeoutSeconds));
      }
    }
  }, [idleTimeoutSeconds]);
  const [searchQuery, setSearchQuery] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Standard user self-service password change state
  const [ownCurrentPass, setOwnCurrentPass] = useState("");
  const [ownNewPass, setOwnNewPass] = useState("");
  const [ownConfirmPass, setOwnConfirmPass] = useState("");
  const [isSavingOwnPass, setIsSavingOwnPass] = useState(false);

  // Superuser verification (when login gate is off or session unverified)
  const [verifyUsername, setVerifyUsername] = useState("");
  const [verifyPassword, setVerifyPassword] = useState("");
  const [showVerifyPass, setShowVerifyPass] = useState(false);
  const [isVerifyingSuperuser, setIsVerifyingSuperuser] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const verifyInputRef = useRef<HTMLInputElement>(null);

  // Add/Edit Modal State
  const [modalState, setModalState] = useState<AccountModalState | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formDisplayName, setFormDisplayName] = useState("");
  const [formRoleLabel, setFormRoleLabel] = useState("");
  const [formRole, setFormRole] = useState<AppAccountRole>("user");
  const [formPermissions, setFormPermissions] = useState<AppFeatureKey[]>(
    ALL_APP_FEATURE_KEYS
  );
  const [permSearch, setPermSearch] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);
  const [formPassword, setFormPassword] = useState("");
  const [formConfirmPassword, setFormConfirmPassword] = useState("");
  const [showPass1, setShowPass1] = useState(false);
  const [showPass2, setShowPass2] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmittingAccount, setIsSubmittingAccount] = useState(false);

  // Delete Confirmation Modal State
  const [pendingDelete, setPendingDelete] = useState<AppLoginAccount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const showNotice = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const focusSuperuserVerify = () => {
    verifyInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => verifyInputRef.current?.focus(), 200);
  };

  const handleVerifySuperuserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifyingSuperuser) return;
    setVerifyError(null);
    setIsVerifyingSuperuser(true);
    try {
      const res = await verifySuperuserSession(verifyUsername, verifyPassword);
      if (!res.ok) {
        setVerifyError(res.error || "Gagal memverifikasi akun Superuser.");
        return;
      }
      setVerifyUsername("");
      setVerifyPassword("");
      setVerifyError(null);
      showNotice(
        "success",
        "Verifikasi Superuser berhasil. Anda sekarang dapat mengedit/menghapus akun Superuser dan mengatur hak akses."
      );
    } finally {
      setIsVerifyingSuperuser(false);
    }
  };

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (acc) =>
        acc.username.toLowerCase().includes(q) ||
        acc.displayName.toLowerCase().includes(q) ||
        acc.roleLabel.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const openAddModal = () => {
    setModalError(null);
    setFormUsername("");
    setFormDisplayName("");
    const needsFirstSuperuser = totalSuperuserCount === 0;
    setFormRole(needsFirstSuperuser ? "superuser" : "user");
    setFormRoleLabel(needsFirstSuperuser ? "Superuser" : "");
    setFormPermissions([...ALL_APP_FEATURE_KEYS]);
    setPermSearch("");
    setFormIsActive(true);
    setFormPassword("");
    setFormConfirmPassword("");
    setShowPass1(false);
    setShowPass2(false);
    setModalState({ mode: "add" });
  };

  const openEditModal = (acc: AppLoginAccount) => {
    if (acc.role === "superuser" && !isSuperuser) {
      showNotice(
        "error",
        "Akun Superuser hanya dapat diedit oleh akun Superuser. Verifikasi akun Superuser terlebih dahulu."
      );
      focusSuperuserVerify();
      return;
    }
    setModalError(null);
    setFormUsername(acc.username);
    setFormDisplayName(acc.displayName);
    setFormRoleLabel(acc.roleLabel);
    setFormRole(acc.role);
    setFormPermissions(
      acc.role === "superuser" ? [...ALL_APP_FEATURE_KEYS] : [...acc.permissions]
    );
    setPermSearch("");
    setFormIsActive(acc.isActive);
    setFormPassword("");
    setFormConfirmPassword("");
    setShowPass1(false);
    setShowPass2(false);
    setModalState({ mode: "edit", accountId: acc.id });
  };

  const closeAccountModal = () => {
    if (isSubmittingAccount) return;
    setModalState(null);
    setModalError(null);
  };

  const togglePermissionKey = (key: AppFeatureKey) => {
    if (!isSuperuser) return;
    setFormPermissions((prev) => {
      const exists = prev.includes(key);
      if (exists) {
        // Removing a parent module key also removes its children
        return prev.filter(
          (item) => item !== key && FEATURE_PARENT_MAP[item] !== key
        );
      }
      // Adding a child key also ensures its parent module key is allowed
      const parent = FEATURE_PARENT_MAP[key];
      const next = new Set<AppFeatureKey>(prev);
      next.add(key);
      if (parent) next.add(parent);
      return Array.from(next);
    });
  };

  const togglePermissionCategory = (category: FeatureCategory) => {
    if (!isSuperuser) return;
    const catKeys = APP_FEATURE_CATALOG.filter((f) => f.category === category).map(
      (f) => f.key
    );
    const allAllowed = catKeys.every((k) => formPermissions.includes(k));
    if (allAllowed) {
      setFormPermissions((prev) => prev.filter((k) => !catKeys.includes(k)));
    } else {
      setFormPermissions((prev) => Array.from(new Set([...prev, ...catKeys])));
    }
  };

  const handleToggleEnabled = async () => {
    if (toggleLocked || isToggling || !canManageAccounts) return;
    setFeedback(null);
    const nextEnabled = !authConfig.enabled;

    if (nextEnabled && activeSuperuserCount === 0) {
      showNotice(
        "error",
        "Tambahkan minimal 1 akun Superuser aktif terlebih dahulu sebelum mengaktifkan login aplikasi."
      );
      openAddModal();
      return;
    }

    setIsToggling(true);
    try {
      await setLoginEnabled(nextEnabled);
      showNotice(
        "success",
        nextEnabled
          ? "Fitur login aplikasi berhasil DIAKTIFKAN."
          : "Fitur login aplikasi berhasil DINONAKTIFKAN (akses langsung tanpa login)."
      );
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal mengubah status fitur login."
      );
    } finally {
      setIsToggling(false);
    }
  };

  const handleSaveTimeoutSeconds = async (seconds: number) => {
    if (isSavingTimeout || !canManageAccounts) return;
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 86400) {
      showNotice(
        "error",
        "Masukkan durasi timeout antara 0 (Nonaktif) hingga 86400 detik (24 jam)."
      );
      return;
    }
    const cleanSecs = Math.round(seconds);
    setIsSavingTimeout(true);
    setFeedback(null);
    try {
      await setIdleTimeoutSeconds(cleanSecs);
      if (cleanSecs > 0) {
        if (cleanSecs % 60 === 0) {
          setTimeoutUnit("minutes");
          setTimeoutInput(String(cleanSecs / 60));
        } else {
          setTimeoutUnit("seconds");
          setTimeoutInput(String(cleanSecs));
        }
      }
      showNotice(
        "success",
        cleanSecs > 0
          ? `Timeout kunci otomatis diatur ke ${formatIdleTimeoutDuration(cleanSecs, true)} menganggur.`
          : "Timeout kunci otomatis saat menganggur dinonaktifkan."
      );
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal menyimpan pengaturan timeout."
      );
    } finally {
      setIsSavingTimeout(false);
    }
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalState || isSubmittingAccount) return;
    setModalError(null);

    const cleanUsername = formUsername.trim();
    const cleanPass = formPassword.trim();
    const cleanConfirm = formConfirmPassword.trim();

    if (cleanUsername.length < 2) {
      setModalError("Username minimal 2 karakter.");
      return;
    }
    if (/\s/.test(cleanUsername)) {
      setModalError("Username tidak boleh mengandung spasi.");
      return;
    }

    if (modalState.mode === "add") {
      if (cleanPass.length < 4) {
        setModalError("Password akun baru minimal 4 karakter.");
        return;
      }
      if (cleanPass !== cleanConfirm) {
        setModalError("Konfirmasi password tidak cocok.");
        return;
      }
    } else if (cleanPass.length > 0) {
      if (cleanPass.length < 4) {
        setModalError("Password baru minimal 4 karakter.");
        return;
      }
      if (cleanPass !== cleanConfirm) {
        setModalError("Konfirmasi password baru tidak cocok.");
        return;
      }
    }

    setIsSubmittingAccount(true);
    try {
      const canAssignSuperuser =
        isSuperuser || (modalState.mode === "add" && totalSuperuserCount === 0);
      const effectiveRole: AppAccountRole =
        formRole === "superuser" && !canAssignSuperuser ? "user" : formRole;

      if (modalState.mode === "add") {
        const created = await addLoginAccount({
          username: cleanUsername,
          displayName: formDisplayName,
          roleLabel: formRoleLabel,
          role: effectiveRole,
          permissions:
            effectiveRole === "superuser"
              ? [...ALL_APP_FEATURE_KEYS]
              : isSuperuser
              ? formPermissions
              : undefined,
          password: cleanPass,
          isActive: formIsActive,
        });
        setModalState(null);
        showNotice(
          "success",
          `Akun ${created.role === "superuser" ? "Superuser" : "pengguna"} "${
            created.username
          }" berhasil ditambahkan.`
        );
      } else if (modalState.accountId) {
        const targetAcc = accounts.find((a) => a.id === modalState.accountId);
        const effectiveUsername =
          usernameLocked && targetAcc ? targetAcc.username : cleanUsername;
        const nextRoleForEdit: AppAccountRole =
          targetAcc && targetAcc.role !== "superuser" && effectiveRole === "superuser" && !isSuperuser
            ? targetAcc.role
            : effectiveRole;

        const updated = await updateLoginAccount(modalState.accountId, {
          username: effectiveUsername,
          displayName: formDisplayName,
          roleLabel: formRoleLabel,
          role: nextRoleForEdit,
          permissions:
            nextRoleForEdit === "superuser"
              ? [...ALL_APP_FEATURE_KEYS]
              : isSuperuser
              ? formPermissions
              : undefined,
          newPassword: cleanPass || undefined,
          isActive: formIsActive,
        });
        setModalState(null);
        showNotice(
          "success",
          isSuperuser
            ? `Akun "${updated.username}" & hak aksesnya berhasil diperbarui.`
            : `Profil akun "${updated.username}" berhasil diperbarui.`
        );
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal menyimpan data akun login."
      );
    } finally {
      setIsSubmittingAccount(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      const deletedUsername = pendingDelete.username;
      await deleteLoginAccount(pendingDelete.id);
      setPendingDelete(null);
      showNotice("success", `Akun login "${deletedUsername}" berhasil dihapus.`);
    } catch (err) {
      setPendingDelete(null);
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal menghapus akun login."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOwnPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingOwnPass) return;
    setFeedback(null);
    if (!ownCurrentPass) {
      showNotice("error", "Masukkan password Anda saat ini.");
      return;
    }
    if (ownNewPass.trim().length < 4) {
      showNotice("error", "Password baru minimal 4 karakter.");
      return;
    }
    if (ownNewPass.trim() !== ownConfirmPass.trim()) {
      showNotice("error", "Konfirmasi password baru tidak cocok.");
      return;
    }
    setIsSavingOwnPass(true);
    try {
      await changeOwnPassword(ownCurrentPass, ownNewPass.trim());
      setOwnCurrentPass("");
      setOwnNewPass("");
      setOwnConfirmPass("");
      showNotice("success", "Password akun Anda berhasil diperbarui.");
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal memperbarui password."
      );
    } finally {
      setIsSavingOwnPass(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Status Overview Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm ${
              authConfig.enabled && activeAccountCount > 0
                ? "bg-gradient-to-b from-emerald-500 to-emerald-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#065f46]"
                : "bg-gradient-to-b from-slate-500 to-slate-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#334155]"
            }`}
          >
            {authConfig.enabled && activeAccountCount > 0 ? (
              <ShieldCheck size={20} />
            ) : (
              <ShieldOff size={20} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Keamanan Login & Hak Akses
              </h3>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  authConfig.enabled && activeAccountCount > 0
                    ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                    : "bg-slate-100 text-slate-700 border border-slate-200"
                }`}
              >
                {authConfig.enabled && activeAccountCount > 0
                  ? "Aktif"
                  : "Nonaktif (Default)"}
              </span>
              {currentUser && isAuthenticated && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    currentUser.role === "superuser"
                      ? "bg-amber-100 text-amber-900 border-amber-300"
                      : "bg-blue-50 text-blue-700 border-blue-200"
                  }`}
                >
                  {currentUser.role === "superuser" ? (
                    <Crown size={11} />
                  ) : (
                    <BadgeCheck size={12} />
                  )}
                  <span>
                    {currentUser.username} (
                    {currentUser.role === "superuser"
                      ? isLoginRequired
                        ? "Superuser"
                        : "Superuser Terverifikasi"
                      : "Standar"}
                    )
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {authConfig.enabled && activeAccountCount > 0
                ? `Login aktif dengan ${activeAccountCount} akun (${activeSuperuserCount} Superuser berakses penuh).`
                : "Secara default fitur login nonaktif. Akun Superuser & pengeditan hak akses hanya dapat dikelola setelah masuk sebagai Superuser."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSuperuser && onOpenActivityLog && (
            <button
              type="button"
              onClick={onOpenActivityLog}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
            >
              <Activity size={15} />
              <span>Buka Log Aktivitas</span>
            </button>
          )}
          {(isLoginRequired || isAuthenticated) && (
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 transition-colors"
            >
              <LogOut size={15} />
              <span>{isLoginRequired ? "Kunci / Keluar Sesi" : "Keluar Mode Superuser"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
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
              <AlertCircle size={18} className="text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* NON-SUPERUSER VIEW WHEN LOGIN IS ACTIVE */}
      {!canManageAccounts && currentUser ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                <Lock size={18} />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  Hak Akses Akun Anda ({currentUser.username})
                </h4>
                <p className="text-xs text-slate-500">
                  Pengelolaan akun, pengaturan login, timeout kunci otomatis, hak akses, dan Log Aktivitas hanya dapat dikelola oleh akun Superuser.
                </p>
              </div>
            </div>

            {idleTimeoutSeconds > 0 && (
              <div className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900">
                <Timer size={15} className="text-blue-600 shrink-0" />
                <span>
                  <span className="font-bold">Kunci Otomatis Aktif:</span> Sesi Anda akan terkunci otomatis jika tidak digunakan selama{" "}
                  <span className="font-extrabold">{formatIdleTimeoutDuration(idleTimeoutSeconds, true)}</span>.
                </span>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="text-xs font-bold text-slate-800">
                Fitur yang Diizinkan ({currentUser.permissions.length} dari{" "}
                {ALL_APP_FEATURE_KEYS.length}):
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-60 overflow-y-auto pt-1">
                {APP_FEATURE_CATALOG.filter((f) =>
                  currentUser.permissions.includes(f.key)
                ).map((feat) => (
                  <span
                    key={feat.key}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700"
                  >
                    {feat.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <form
            onSubmit={handleOwnPasswordSubmit}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div>
              <h4 className="text-base font-bold text-slate-900">
                Ubah Password Saya
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbarui password untuk akun {currentUser.username}.
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Password Saat Ini
              </label>
              <input
                type="password"
                value={ownCurrentPass}
                onChange={(e) => setOwnCurrentPass(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                placeholder="Masukkan password saat ini..."
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Password Baru
              </label>
              <input
                type="password"
                value={ownNewPass}
                onChange={(e) => setOwnNewPass(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                placeholder="Minimal 4 karakter..."
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Konfirmasi Password Baru
              </label>
              <input
                type="password"
                value={ownConfirmPass}
                onChange={(e) => setOwnConfirmPass(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                placeholder="Ulangi password baru..."
              />
            </div>
            <button
              type="submit"
              disabled={isSavingOwnPass}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-bold text-white disabled:opacity-50"
            >
              {isSavingOwnPass ? "Menyimpan..." : "Simpan Password Baru"}
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* 2. Toggle Aktifkan / Nonaktifkan Fitur Login Aplikasi */}
          <div
            className={`rounded-2xl border p-5 sm:p-6 shadow-sm transition-colors ${
              toggleLocked
                ? "border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50/70"
                : authConfig.enabled
                ? "border-emerald-200 bg-white"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm sm:text-base font-bold text-slate-900">
                    Aktifkan / Nonaktifkan Fitur Login Aplikasi
                  </span>
                  {toggleLocked && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-200/90 border border-amber-300 text-amber-950 text-[11px] font-extrabold">
                      <Crown size={11} />
                      Fitur Premium Berbayar
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {toggleLocked
                    ? "Fitur untuk mengaktifkan atau menonaktifkan login aplikasi saat ini dijadikan fitur premium berbayar oleh Developer. Beli paket aktivasi atau masukkan kode aktivasi untuk membukanya."
                    : authConfig.enabled
                    ? "Gerbang login aplikasi sedang AKTIF. Nonaktifkan kapan saja jika ingin membuka akses langsung tanpa login."
                    : "Gerbang login aplikasi sedang NONAKTIF (default). Pastikan minimal 1 akun Superuser aktif tersedia sebelum mengaktifkan."}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {toggleLocked ? (
                  <button
                    type="button"
                    onClick={() =>
                      openLicenseModal(
                        "Aktif / Nonaktifkan Fitur Login Aplikasi (Fitur Premium Berbayar)"
                      )
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 border-b-[3px] border-amber-800 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-all"
                  >
                    <Crown size={15} />
                    <span>Beli Paket / Masukkan Kode</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-xs font-bold ${
                        authConfig.enabled ? "text-emerald-700" : "text-slate-500"
                      }`}
                    >
                      {isToggling
                        ? "Menyimpan..."
                        : authConfig.enabled
                        ? "Aktif"
                        : "Nonaktif"}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={authConfig.enabled}
                      disabled={isToggling}
                      onClick={handleToggleEnabled}
                      className={`relative inline-flex h-7 w-13 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-60 ${
                        authConfig.enabled ? "bg-emerald-600" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          authConfig.enabled ? "translate-x-7" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2B. Auto-Lock Idle Timeout Configuration */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    idleTimeoutSeconds > 0
                      ? "bg-gradient-to-b from-blue-500 to-indigo-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#1e3a8a]"
                      : "bg-slate-100 text-slate-500 border border-slate-200"
                  }`}
                >
                  <Timer size={18} />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm sm:text-base font-bold text-slate-900">
                      Timeout Kunci Otomatis (Saat Menganggur)
                    </h4>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        idleTimeoutSeconds > 0
                          ? "bg-blue-50 text-blue-800 border-blue-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                    >
                      {formatIdleTimeoutDuration(idleTimeoutSeconds, false)}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {idleTimeoutSeconds > 0
                      ? `Jika aplikasi tidak digunakan selama ${formatIdleTimeoutDuration(idleTimeoutSeconds, true)}, sesi akan otomatis terkunci dan mewajibkan login kembali.`
                      : "Atur batas waktu menganggur (hitungan detik atau menit) agar aplikasi otomatis terkunci dan meminta login kembali saat ditinggalkan."}
                  </p>
                </div>
              </div>
            </div>

            {idleTimeoutSeconds > 0 && !isLoginRequired && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Pengaturan timeout tersimpan (<span className="font-bold">{formatIdleTimeoutDuration(idleTimeoutSeconds, true)}</span>), dan penguncian otomatis akan langsung berjalan setelah <span className="font-bold">Fitur Login Aplikasi</span> diaktifkan.
                </span>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { secs: 0, label: "Nonaktif" },
                  { secs: 10, label: "10 Detik" },
                  { secs: 15, label: "15 Detik" },
                  { secs: 30, label: "30 Detik" },
                  { secs: 45, label: "45 Detik" },
                  { secs: 60, label: "1 Menit" },
                  { secs: 180, label: "3 Menit" },
                  { secs: 300, label: "5 Menit" },
                  { secs: 600, label: "10 Menit" },
                  { secs: 900, label: "15 Menit" },
                  { secs: 1800, label: "30 Menit" },
                  { secs: 3600, label: "60 Menit" },
                ].map((preset) => {
                  const isSelected = idleTimeoutSeconds === preset.secs;
                  return (
                    <button
                      key={preset.secs}
                      type="button"
                      disabled={isSavingTimeout}
                      onClick={() => void handleSaveTimeoutSeconds(preset.secs)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 ${
                        isSelected
                          ? preset.secs === 0
                            ? "bg-slate-800 text-white border-slate-900 shadow-xs"
                            : "bg-blue-600 text-white border-blue-700 shadow-xs"
                          : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Number(timeoutInput);
                  const maxVal = timeoutUnit === "seconds" ? 86400 : 1440;
                  const unitLabel = timeoutUnit === "seconds" ? "detik" : "menit";
                  if (!Number.isFinite(parsed) || parsed < 1 || parsed > maxVal) {
                    showNotice(
                      "error",
                      `Masukkan angka kustom antara 1 sampai ${maxVal} ${unitLabel}.`
                    );
                    return;
                  }
                  const targetSeconds =
                    timeoutUnit === "seconds" ? Math.round(parsed) : Math.round(parsed) * 60;
                  void handleSaveTimeoutSeconds(targetSeconds);
                }}
                className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1"
              >
                <label
                  htmlFor="idle-timeout-custom-input"
                  className="text-xs font-bold text-slate-700 shrink-0"
                >
                  Durasi Kustom:
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    id="idle-timeout-custom-input"
                    type="number"
                    min={1}
                    max={timeoutUnit === "seconds" ? 86400 : 1440}
                    step={1}
                    disabled={isSavingTimeout}
                    value={timeoutInput}
                    onChange={(e) => setTimeoutInput(e.target.value)}
                    placeholder={timeoutUnit === "seconds" ? "Contoh: 30" : "Contoh: 5"}
                    className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                  <div className="inline-flex rounded-xl border border-slate-300 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      disabled={isSavingTimeout}
                      onClick={() => setTimeoutUnit("seconds")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                        timeoutUnit === "seconds"
                          ? "bg-blue-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Detik
                    </button>
                    <button
                      type="button"
                      disabled={isSavingTimeout}
                      onClick={() => setTimeoutUnit("minutes")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                        timeoutUnit === "minutes"
                          ? "bg-blue-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Menit
                    </button>
                  </div>
                  <span className="text-xs text-slate-500 font-medium">
                    (maks. {timeoutUnit === "seconds" ? "86400 detik" : "1440 menit"})
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={isSavingTimeout}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-bold text-white transition-colors disabled:opacity-50 shrink-0"
                >
                  <Timer size={14} />
                  <span>{isSavingTimeout ? "Menyimpan..." : "Terapkan Durasi"}</span>
                </button>
              </form>
            </div>
          </div>

          {/* 3. Multi-Account & Role Permission Management Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#1e40af]">
                  <Users size={18} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-base sm:text-lg font-bold text-slate-900">
                      Daftar Akun & Hak Akses
                    </h4>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                      {accounts.length} Akun · {activeSuperuserCount} Superuser
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Superuser memiliki akses penuh termasuk Log Aktivitas & pengaturan hak akses akun standar.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 border-b-[3px] border-blue-800 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-all shrink-0"
              >
                <UserPlus size={16} />
                <span>Tambah Akun Login</span>
              </button>
            </div>

            {!isSuperuser && totalSuperuserCount > 0 && (
              <form
                onSubmit={handleVerifySuperuserSubmit}
                className="rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 to-orange-50/60 p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
                    <Crown size={18} />
                  </div>
                  <div className="space-y-0.5">
                    <h5 className="text-xs sm:text-sm font-extrabold text-amber-950">
                      Verifikasi Akun Superuser (Wajib untuk Kelola Superuser &amp; Edit Hak Akses)
                    </h5>
                    <p className="text-[11px] sm:text-xs text-amber-900/90 leading-relaxed">
                      Akun Superuser hanya dapat diedit atau dihapus oleh akun Superuser, dan edit hak akses akun hanya dapat dilakukan oleh akun Superuser. Masuk dengan kredensial akun Superuser untuk membuka akses penuh di bawah ini.
                    </p>
                  </div>
                </div>

                {verifyError && (
                  <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                    <AlertCircle size={14} className="shrink-0 text-rose-600" />
                    <span>{verifyError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4 space-y-1">
                    <label
                      htmlFor="verify-super-username"
                      className="block text-[11px] font-bold text-amber-950"
                    >
                      Username Superuser
                    </label>
                    <input
                      ref={verifyInputRef}
                      id="verify-super-username"
                      type="text"
                      value={verifyUsername}
                      onChange={(e) => setVerifyUsername(e.target.value)}
                      disabled={isVerifyingSuperuser}
                      placeholder="Masukkan username Superuser..."
                      className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                    />
                  </div>
                  <div className="sm:col-span-5 space-y-1">
                    <label
                      htmlFor="verify-super-password"
                      className="block text-[11px] font-bold text-amber-950"
                    >
                      Password Superuser
                    </label>
                    <div className="relative">
                      <input
                        id="verify-super-password"
                        type={showVerifyPass ? "text" : "password"}
                        value={verifyPassword}
                        onChange={(e) => setVerifyPassword(e.target.value)}
                        disabled={isVerifyingSuperuser}
                        placeholder="Masukkan password Superuser..."
                        className="w-full rounded-xl border border-amber-300 bg-white pl-3 pr-9 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowVerifyPass((p) => !p)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-600"
                        aria-label={showVerifyPass ? "Sembunyikan password" : "Lihat password"}
                      >
                        {showVerifyPass ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      disabled={isVerifyingSuperuser}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 border-b-[3px] border-amber-800 px-3.5 py-2 text-xs sm:text-sm font-bold text-white transition-all disabled:opacity-50"
                    >
                      <KeyRound size={14} />
                      <span>{isVerifyingSuperuser ? "Memeriksa..." : "Buka Superuser"}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {activeSuperuserCount === 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
                <Crown size={15} className="text-amber-600 shrink-0" />
                <span>
                  Belum ada akun <span className="font-bold">Superuser</span> aktif. Buat minimal 1 akun Superuser untuk mengelola hak akses & membuka Log Aktivitas.
                </span>
              </div>
            )}

            {usernameLocked && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
                <div className="flex items-center gap-2">
                  <Lock size={14} className="text-amber-600 shrink-0" />
                  <span>
                    Pengaturan ubah username akun yang sudah ada saat ini dikunci oleh Developer.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openLicenseModal("Atur Username Login Aplikasi")}
                  className="font-bold text-amber-800 hover:underline shrink-0 text-left sm:text-right"
                >
                  Buka / Aktivasi
                </button>
              </div>
            )}

            {accounts.length > 3 && (
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari berdasarkan username, nama, peran, atau jabatan..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
            )}

            {accounts.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
                  <Crown size={22} />
                </div>
                <div>
                  <h5 className="text-sm font-bold text-slate-800">
                    Belum Ada Akun Login Terdaftar
                  </h5>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    Tambahkan akun Superuser pertama (akses penuh & Log Aktivitas), lalu tambahkan akun staf/kasir dengan hak akses yang dapat diatur.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white transition-colors"
                >
                  <UserPlus size={15} />
                  <span>Buat Akun Superuser Pertama</span>
                </button>
              </div>
            ) : filteredAccounts.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Tidak ada akun login yang cocok dengan pencarian "{searchQuery}".
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredAccounts.map((acc) => {
                  const isCurrent = currentUser?.id === acc.id;
                  const isSuper = acc.role === "superuser";
                  const superuserLocked = isSuper && !isSuperuser;
                  const isLastActiveSuperuserWhenEnabled =
                    authConfig.enabled &&
                    acc.isActive &&
                    isSuper &&
                    activeSuperuserCount <= 1;
                  const isLastActiveWhenEnabled =
                    authConfig.enabled && acc.isActive && activeAccountCount <= 1;
                  const cannotDelete =
                    isLastActiveWhenEnabled ||
                    isLastActiveSuperuserWhenEnabled ||
                    superuserLocked;

                  return (
                    <div
                      key={acc.id}
                      className={`rounded-2xl border p-4 transition-all flex flex-col justify-between gap-3.5 ${
                        !acc.isActive
                          ? "border-slate-200/80 bg-slate-100/70 opacity-85"
                          : isSuper
                          ? "border-amber-200 bg-amber-50/35 hover:border-amber-300"
                          : "border-slate-200 bg-slate-50/40 hover:border-blue-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-sm uppercase shrink-0 ${
                              !acc.isActive
                                ? "bg-slate-200 text-slate-500 border border-slate-300"
                                : isSuper
                                ? "bg-amber-100 text-amber-800 border border-amber-300"
                                : "bg-blue-100 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {isSuper ? <Crown size={18} /> : acc.username.slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-extrabold text-slate-900 truncate">
                                {acc.username}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isSuper
                                    ? "bg-amber-100 text-amber-900 border-amber-300"
                                    : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                }`}
                              >
                                {isSuper ? <Crown size={10} /> : <Shield size={10} />}
                                {isSuper ? "Superuser (Full Akses)" : "Pengguna Standar"}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  acc.isActive
                                    ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                    : "bg-slate-200 text-slate-600 border border-slate-300"
                                }`}
                              >
                                {acc.isActive ? "Aktif" : "Nonaktif"}
                              </span>
                              {isCurrent && (
                                <span className="px-2 py-0.5 rounded-full bg-blue-100 border border-blue-200 text-blue-800 text-[10px] font-bold">
                                  Sesi Ini
                                </span>
                              )}
                            </div>
                            {(acc.displayName || acc.roleLabel) && (
                              <p className="text-xs font-medium text-slate-600 truncate mt-0.5">
                                {[acc.displayName, acc.roleLabel].filter(Boolean).join(" · ")}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-500 mt-1">
                              {isSuper
                                ? "Akses penuh seluruh fitur + Log Aktivitas + Kelola Hak Akses"
                                : `Hak Akses: ${acc.permissions.length} dari ${ALL_APP_FEATURE_KEYS.length} fitur diizinkan`}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Diperbarui: {formatIndonesianDateTime(acc.updatedAt)}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-200/80">
                        <button
                          type="button"
                          disabled={superuserLocked}
                          onClick={() => openEditModal(acc)}
                          title={
                            superuserLocked
                              ? "Akun Superuser hanya dapat diedit oleh akun Superuser"
                              : isSuper
                              ? "Edit akun Superuser"
                              : isSuperuser
                              ? "Edit profil & hak akses"
                              : "Edit profil akun (hak akses dikunci untuk non-Superuser)"
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-100"
                        >
                          {superuserLocked ? (
                            <Lock size={13} className="text-amber-600" />
                          ) : isSuper ? (
                            <Pencil size={13} />
                          ) : isSuperuser ? (
                            <Sliders size={13} />
                          ) : (
                            <Pencil size={13} />
                          )}
                          <span>
                            {superuserLocked
                              ? "Khusus Superuser"
                              : isSuper
                              ? "Edit Akun"
                              : isSuperuser
                              ? "Edit & Hak Akses"
                              : "Edit Akun"}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={cannotDelete}
                          title={
                            superuserLocked
                              ? "Akun Superuser hanya dapat dihapus oleh akun Superuser"
                              : cannotDelete
                              ? "Nonaktifkan fitur login atau pastikan ada akun Superuser aktif lain sebelum menghapus"
                              : `Hapus akun ${acc.username}`
                          }
                          onClick={() => !cannotDelete && setPendingDelete(acc)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {superuserLocked ? <Lock size={13} /> : <Trash2 size={13} />}
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Account & Permission Modal */}
      {modalState && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={closeAccountModal}
        >
          <div
            className="w-full max-w-3xl max-h-[92vh] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                  {modalState.mode === "add" ? <UserPlus size={18} /> : <Pencil size={17} />}
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {modalState.mode === "add"
                      ? "Tambah Akun Login & Atur Hak Akses"
                      : "Edit Akun & Hak Akses"}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Pilih peran Superuser (akses penuh + Log Aktivitas) atau Pengguna Standar dengan izin kustom.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAccountModal}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                aria-label="Tutup form akun"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleAccountSubmit}
              className="flex-1 overflow-y-auto p-5 space-y-4"
            >
              {modalError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Role Selector */}
              {(() => {
                const canAssignSuperuser =
                  isSuperuser ||
                  (modalState.mode === "add" && totalSuperuserCount === 0);
                return (
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-800">
                      Tipe / Peran Akun <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={isSubmittingAccount || !canAssignSuperuser}
                        onClick={() => {
                          if (!canAssignSuperuser) return;
                          setFormRole("superuser");
                          setFormPermissions([...ALL_APP_FEATURE_KEYS]);
                        }}
                        title={
                          !canAssignSuperuser
                            ? "Hanya akun Superuser yang dapat menambahkan atau menetapkan peran Superuser"
                            : undefined
                        }
                        className={`p-3.5 rounded-xl border text-left transition-all disabled:opacity-55 disabled:cursor-not-allowed ${
                          formRole === "superuser"
                            ? "border-amber-400 bg-amber-50 ring-2 ring-amber-400/30"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-slate-900">
                          <span className="flex items-center gap-2">
                            <Crown
                              size={15}
                              className={
                                formRole === "superuser" ? "text-amber-600" : "text-slate-400"
                              }
                            />
                            <span>Superuser (Full Akses)</span>
                          </span>
                          {!canAssignSuperuser && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                              <Lock size={10} />
                              Khusus Superuser
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                          {canAssignSuperuser
                            ? "Akses penuh seluruh fitur, atur hak akses akun lain, dan akses eksklusif ke Log Aktivitas."
                            : "Hanya akun Superuser yang terverifikasi yang dapat menambahkan atau menetapkan peran Superuser."}
                        </p>
                      </button>

                  <button
                    type="button"
                    disabled={isSubmittingAccount}
                    onClick={() => setFormRole("user")}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      formRole === "user"
                        ? "border-blue-500 bg-blue-50 ring-2 ring-blue-500/25"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                      <Shield
                        size={15}
                        className={
                          formRole === "user" ? "text-blue-600" : "text-slate-400"
                        }
                      />
                      <span>Pengguna Standar (Hak Akses Terbatas)</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      Izin modul & sub-fitur dapat dipilih secara spesifik dan tidak dapat melihat Log Aktivitas.
                    </p>
                  </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="modal-acc-username"
                      className="block text-xs font-bold text-slate-800"
                    >
                      Username <span className="text-rose-500">*</span>
                    </label>
                    {modalState.mode === "edit" && usernameLocked && (
                      <Lock size={11} className="text-amber-600" />
                    )}
                  </div>
                  <input
                    id="modal-acc-username"
                    type="text"
                    autoFocus={!(modalState.mode === "edit" && usernameLocked)}
                    disabled={
                      isSubmittingAccount || (modalState.mode === "edit" && usernameLocked)
                    }
                    maxLength={80}
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder="Contoh: owner / kasir1"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:bg-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="modal-acc-displayname"
                    className="block text-xs font-bold text-slate-800"
                  >
                    Nama Tampilan (Opsional)
                  </label>
                  <input
                    id="modal-acc-displayname"
                    type="text"
                    disabled={isSubmittingAccount}
                    maxLength={100}
                    value={formDisplayName}
                    onChange={(e) => setFormDisplayName(e.target.value)}
                    placeholder="Misal: Budi Santoso"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="modal-acc-rolelabel"
                    className="block text-xs font-bold text-slate-800"
                  >
                    Label Jabatan (Opsional)
                  </label>
                  <input
                    id="modal-acc-rolelabel"
                    type="text"
                    disabled={isSubmittingAccount}
                    maxLength={60}
                    value={formRoleLabel}
                    onChange={(e) => setFormRoleLabel(e.target.value)}
                    placeholder="Misal: Owner / Kasir"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="modal-acc-password"
                    className="block text-xs font-bold text-slate-800"
                  >
                    {modalState.mode === "add"
                      ? "Password *"
                      : "Password Baru (Kosongkan jika tidak diubah)"}
                  </label>
                  <div className="relative">
                    <input
                      id="modal-acc-password"
                      type={showPass1 ? "text" : "password"}
                      autoComplete="new-password"
                      disabled={isSubmittingAccount}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder={
                        modalState.mode === "add"
                          ? "Minimal 4 karakter..."
                          : "Kosongkan jika tetap pakai lama..."
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass1((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                      aria-label={showPass1 ? "Sembunyikan password" : "Lihat password"}
                    >
                      {showPass1 ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {(modalState.mode === "add" || formPassword.length > 0) && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="modal-acc-password-confirm"
                      className="block text-xs font-bold text-slate-800"
                    >
                      Konfirmasi Password <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="modal-acc-password-confirm"
                        type={showPass2 ? "text" : "password"}
                        autoComplete="new-password"
                        disabled={isSubmittingAccount}
                        value={formConfirmPassword}
                        onChange={(e) => setFormConfirmPassword(e.target.value)}
                        placeholder="Ulangi password..."
                        className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass2((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                        aria-label={
                          showPass2
                            ? "Sembunyikan konfirmasi password"
                            : "Lihat konfirmasi password"
                        }
                      >
                        {showPass2 ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Per-account Permission Matrix (shown for standard users) */}
              {formRole === "user" && (
                <div
                  className={`rounded-2xl border p-4 space-y-3 ${
                    isSuperuser
                      ? "border-blue-200 bg-blue-50/40"
                      : "border-amber-200 bg-amber-50/40"
                  }`}
                >
                  {!isSuperuser && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-100/70 px-3.5 py-2.5 text-xs text-amber-950">
                      <Lock size={15} className="text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Edit Hak Akses Terkunci: </span>
                        <span>
                          Edit hak akses hanya dapat dilakukan oleh akun Superuser. Masuk atau verifikasi akun Superuser terlebih dahulu untuk mengubah daftar hak akses.
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                        {isSuperuser ? (
                          <Sliders size={14} className="text-blue-600" />
                        ) : (
                          <Lock size={14} className="text-amber-600" />
                        )}
                        <span>
                          {isSuperuser ? "Atur Hak Akses Fitur" : "Hak Akses Fitur (Hanya Baca)"} (
                          {formPermissions.length} / {ALL_APP_FEATURE_KEYS.length} diizinkan)
                        </span>
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        {isSuperuser
                          ? "Centang modul dan aksi yang boleh digunakan oleh akun ini."
                          : "Pengaturan izin fitur tidak dapat diubah tanpa verifikasi Superuser."}
                      </p>
                    </div>
                    {isSuperuser && (
                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setFormPermissions([...ALL_APP_FEATURE_KEYS])}
                          className="text-blue-700 hover:underline"
                        >
                          Izinkan Semua
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => setFormPermissions([])}
                          className="text-slate-500 hover:underline"
                        >
                          Kosongkan
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Presets */}
                  {isSuperuser && (
                    <div className="flex flex-wrap gap-1.5">
                      {ACCOUNT_PERMISSION_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.description}
                          onClick={() => setFormPermissions([...preset.permissions])}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-[11px] font-bold text-slate-700 transition-colors"
                        >
                          Preset: {preset.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={permSearch}
                      onChange={(e) => setPermSearch(e.target.value)}
                      placeholder="Cari nama fitur hak akses (misal: Edit Faktur, Hapus, Bayar, Export)..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>

                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {FEATURE_CATEGORY_ORDER.map((category) => {
                      const q = permSearch.trim().toLowerCase();
                      const catFeatures = APP_FEATURE_CATALOG.filter(
                        (f) =>
                          f.category === category &&
                          (!q ||
                            f.label.toLowerCase().includes(q) ||
                            f.description.toLowerCase().includes(q) ||
                            f.category.toLowerCase().includes(q))
                      );
                      if (catFeatures.length === 0) return null;

                      const allCatKeys = APP_FEATURE_CATALOG.filter(
                        (f) => f.category === category
                      ).map((f) => f.key);
                      const allowedInCat = allCatKeys.filter((k) =>
                        formPermissions.includes(k)
                      ).length;
                      const allAllowed = allowedInCat === allCatKeys.length;

                      return (
                        <div
                          key={category}
                          className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 px-1">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">
                              {category} ({allowedInCat}/{allCatKeys.length})
                            </span>
                            {isSuperuser && (
                              <button
                                type="button"
                                onClick={() => togglePermissionCategory(category)}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                              >
                                {allAllowed ? "Cabut Kategori" : "Izinkan Kategori"}
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {catFeatures.map((feat) => {
                              const allowed = formPermissions.includes(feat.key);
                              return (
                                <label
                                  key={feat.key}
                                  className={`flex items-start gap-2 p-2 rounded-xl border transition-colors ${
                                    isSuperuser ? "cursor-pointer" : "cursor-not-allowed opacity-80"
                                  } ${
                                    allowed
                                      ? "bg-emerald-50/70 border-emerald-200 text-slate-900"
                                      : "bg-slate-50/50 border-slate-200 text-slate-500"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={allowed}
                                    disabled={!isSuperuser}
                                    onChange={() => togglePermissionKey(feat.key)}
                                    className="mt-0.5 rounded accent-emerald-600 disabled:cursor-not-allowed"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1 flex-wrap">
                                      <span className="text-[11px] font-bold leading-tight">
                                        {feat.label}
                                      </span>
                                      {feat.isModuleRoot && (
                                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[9px] font-extrabold uppercase">
                                          Induk
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                                      {feat.description}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-bold text-slate-800">
                    Status Akun Aktif
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Hanya akun aktif yang dapat digunakan untuk masuk saat gerbang login aktif.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={formIsActive}
                  disabled={isSubmittingAccount}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSubmittingAccount}
                  onClick={closeAccountModal}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAccount}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-bold text-white shadow-sm disabled:opacity-50"
                >
                  <KeyRound size={15} />
                  <span>
                    {isSubmittingAccount
                      ? "Menyimpan..."
                      : modalState.mode === "add"
                      ? "Simpan Akun Baru"
                      : "Simpan Perubahan"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isDeleting && setPendingDelete(null)}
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
                  Hapus Akun Login?
                </h4>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Tutup dialog"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Anda yakin ingin menghapus akun{" "}
              <span className="font-bold text-slate-900">"{pendingDelete.username}"</span>?
              Tindakan ini tidak dapat dibatalkan dan akun tidak lagi bisa dipakai untuk masuk.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-bold text-white transition-all disabled:opacity-50"
              >
                {isDeleting ? "Menghapus..." : "Ya, Hapus Akun"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
