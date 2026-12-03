import React, { useEffect, useState } from "react";
import {
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldOff,
  Eye,
  EyeOff,
  Save,
  LogOut,
  CheckCircle2,
  AlertCircle,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLicense } from "../context/LicenseContext";

export function LoginSettingsPanel() {
  const {
    authConfig,
    hasPasswordConfigured,
    isLoginRequired,
    saveAuthSettings,
    logout,
  } = useAuth();
  const { isFeatureLocked, openLicenseModal } = useLicense();

  const toggleLocked = isFeatureLocked("SETTINGS_LOGIN_TOGGLE");
  const usernameLocked = isFeatureLocked("SETTINGS_LOGIN_USERNAME");

  const [enabled, setEnabled] = useState(authConfig.enabled);
  const [username, setUsername] = useState(authConfig.username);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass1, setShowPass1] = useState(false);
  const [showPass2, setShowPass2] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setEnabled(authConfig.enabled);
    setUsername(authConfig.username);
  }, [authConfig.enabled, authConfig.username]);

  const showNotice = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const handleToggleEnabled = () => {
    if (toggleLocked) return;
    setFeedback(null);
    setEnabled((prev) => !prev);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const effectiveEnabled = toggleLocked ? authConfig.enabled : enabled;
    const effectiveUsername = usernameLocked ? authConfig.username : username.trim();
    const trimmedPass = newPassword.trim();

    if (trimmedPass.length > 0) {
      if (trimmedPass.length < 4) {
        showNotice("error", "Password login minimal 4 karakter.");
        return;
      }
      if (trimmedPass !== confirmPassword.trim()) {
        showNotice("error", "Konfirmasi password tidak cocok.");
        return;
      }
    }

    if (effectiveEnabled) {
      if (!effectiveUsername) {
        showNotice("error", "Username login wajib diisi sebelum mengaktifkan login aplikasi.");
        return;
      }
      if (!hasPasswordConfigured && trimmedPass.length === 0) {
        showNotice("error", "Atur password login terlebih dahulu sebelum mengaktifkan fitur login.");
        return;
      }
    }

    setIsSaving(true);
    try {
      await saveAuthSettings({
        enabled: effectiveEnabled,
        username: effectiveUsername,
        newPassword: trimmedPass || undefined,
      });
      setNewPassword("");
      setConfirmPassword("");
      showNotice(
        "success",
        effectiveEnabled
          ? "Pengaturan login aplikasi disimpan dan saat ini AKTIF."
          : "Pengaturan login aplikasi disimpan (status: NONAKTIF)."
      );
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal menyimpan pengaturan login."
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Status Overview Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm ${
              authConfig.enabled
                ? "bg-gradient-to-b from-emerald-500 to-emerald-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#065f46]"
                : "bg-gradient-to-b from-slate-500 to-slate-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#334155]"
            }`}
          >
            {authConfig.enabled ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Keamanan Login Aplikasi
              </h3>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  authConfig.enabled
                    ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                    : "bg-slate-100 text-slate-700 border border-slate-200"
                }`}
              >
                {authConfig.enabled ? "Aktif" : "Nonaktif (Default)"}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {authConfig.enabled
                ? `Login wajib menggunakan username "${authConfig.username}" setiap kali membuka aplikasi.`
                : "Saat ini aplikasi dapat diakses langsung tanpa halaman login. Aktifkan jika diperlukan."}
            </p>
          </div>
        </div>

        {isLoginRequired && (
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 transition-colors shrink-0"
          >
            <LogOut size={15} />
            <span>Kunci / Keluar Sesi</span>
          </button>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle size={18} className="text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Configuration Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-6"
      >
        {/* 1. Enable / Disable Login Toggle */}
        <div
          className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
            toggleLocked
              ? "border-amber-200 bg-amber-50/70"
              : enabled
              ? "border-emerald-200 bg-emerald-50/40"
              : "border-slate-200 bg-slate-50/60"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  Aktifkan Fitur Login Aplikasi
                </span>
                {toggleLocked && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 text-[10px] font-bold">
                    <Lock size={10} />
                    Dikunci Developer
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {toggleLocked
                  ? "Pengaturan aktif/nonaktifkan fitur login dikunci sementara oleh Developer."
                  : "Jika diaktifkan, pengguna harus memasukkan username dan password sebelum membuka aplikasi."}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {toggleLocked ? (
                <button
                  type="button"
                  onClick={() => openLicenseModal("Aktif / Nonaktifkan Fitur Login Aplikasi")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Lock size={13} />
                  <span>Buka / Aktivasi</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={handleToggleEnabled}
                  className={`relative inline-flex h-7 w-13 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
                    enabled ? "bg-emerald-600" : "bg-slate-300"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      enabled ? "translate-x-7" : "translate-x-1"
                    }`}
                  />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Username & Password Inputs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Username */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="settings-login-username"
                className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-800"
              >
                <User size={15} className="text-blue-600" />
                <span>Username Login</span>
              </label>
              {usernameLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-bold">
                  <Lock size={10} />
                  Dikunci Developer
                </span>
              )}
            </div>

            <input
              id="settings-login-username"
              type="text"
              value={usernameLocked ? authConfig.username : username}
              onChange={(e) => {
                if (!usernameLocked) setUsername(e.target.value);
              }}
              disabled={usernameLocked || isSaving}
              maxLength={80}
              placeholder="Contoh: admin"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 ${
                usernameLocked
                  ? "border-amber-200 bg-amber-50/70 text-amber-950 cursor-not-allowed"
                  : "border-slate-300 bg-white text-slate-900 focus:ring-blue-500/30 focus:border-blue-500"
              }`}
            />

            {usernameLocked ? (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <p className="text-[11px] text-amber-800">
                  Pengaturan ubah username dikunci oleh Developer.
                </p>
                <button
                  type="button"
                  onClick={() => openLicenseModal("Atur Username Login Aplikasi")}
                  className="text-[11px] font-bold text-amber-700 hover:underline shrink-0"
                >
                  Buka / Aktivasi
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Gunakan username tanpa spasi berlebih agar mudah diingat saat login.
              </p>
            )}
          </div>

          {/* Password */}
          <div className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="settings-login-password"
                className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-800"
              >
                <KeyRound size={15} className="text-blue-600" />
                <span>{hasPasswordConfigured ? "Password Baru (Opsional)" : "Password Login"}</span>
              </label>
              <div className="relative">
                <input
                  id="settings-login-password"
                  type={showPass1 ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={isSaving}
                  placeholder={
                    hasPasswordConfigured
                      ? "Kosongkan jika tidak mengubah password..."
                      : "Minimal 4 karakter..."
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass1((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                  aria-label={showPass1 ? "Sembunyikan password" : "Lihat password"}
                >
                  {showPass1 ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                {hasPasswordConfigured
                  ? "Password saat ini tersimpan aman dalam bentuk hash terenkripsi."
                  : "Belum ada password tersimpan. Isi minimal 4 karakter."}
              </p>
            </div>

            {(newPassword.length > 0 || !hasPasswordConfigured) && (
              <div className="space-y-2">
                <label
                  htmlFor="settings-login-password-confirm"
                  className="block text-xs sm:text-sm font-bold text-slate-800"
                >
                  Konfirmasi Password
                </label>
                <div className="relative">
                  <input
                    id="settings-login-password-confirm"
                    type={showPass2 ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={isSaving}
                    placeholder="Ulangi password login..."
                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass2((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    aria-label={showPass2 ? "Sembunyikan konfirmasi password" : "Lihat konfirmasi password"}
                  >
                    {showPass2 ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Save Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            Perubahan pengaturan login langsung tersinkronisasi untuk perangkat yang terhubung.
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 border-b-[3px] border-blue-800 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all disabled:opacity-50"
          >
            <Save size={16} />
            <span>{isSaving ? "Menyimpan..." : "Simpan Pengaturan Login"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
