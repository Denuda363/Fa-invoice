import React, { useEffect, useRef, useState } from "react";
import { KeyRound, Lock, Eye, EyeOff, LogIn, AlertCircle, Timer, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLicense } from "../context/LicenseContext";
import { CompanyLogo } from "./CompanyLogo";

interface AppLoginScreenProps {
  companyName: string;
  companyTagline: string;
  companyIcon?: string;
}

export function AppLoginScreen({
  companyName,
  companyTagline,
  companyIcon,
}: AppLoginScreenProps) {
  const { login, idleLockNotice, clearIdleLockNotice } = useAuth();
  const { openDeveloperGate } = useLicense();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const tapCountRef = useRef(0);
  const lastTapRef = useRef(0);
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const handleHiddenTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current > 2000) {
      tapCountRef.current = 0;
    }
    lastTapRef.current = now;
    tapCountRef.current += 1;
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      openDeveloperGate();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0 || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await login(username, password);
      if (!res.ok) {
        setError(res.error || "Login gagal. Periksa kembali username dan password.");
        if (res.cooldownSeconds) {
          setCooldown(res.cooldownSeconds);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-blue-50/40 to-slate-200 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-200/90 bg-white shadow-2xl overflow-hidden">
        {/* Brand Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 px-6 py-6 text-white">
          <div className="flex items-center gap-3.5">
            <CompanyLogo
              iconUrl={companyIcon}
              companyName={companyName}
              className="w-12 h-12 rounded-2xl shrink-0 bg-white/10"
              alt={companyName}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-extrabold tracking-tight truncate">
                  {companyName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/40 text-blue-200 text-[10px] font-bold">
                  <Lock size={10} />
                  Login Aplikasi
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 truncate">{companyTagline}</p>
            </div>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-slate-700">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
              <KeyRound size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Masuk ke Aplikasi</h2>
              <p className="text-xs text-slate-500">
                Masukkan username dan password yang telah diatur.
              </p>
            </div>
          </div>

          {idleLockNotice && (
            <div className="flex items-start justify-between gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
              <div className="flex items-start gap-2">
                <Timer size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <span>{idleLockNotice}</span>
              </div>
              <button
                type="button"
                onClick={clearIdleLockNotice}
                className="p-0.5 rounded text-amber-700 hover:bg-amber-200/50 shrink-0"
                aria-label="Tutup pesan timeout"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <span>
                {error}
                {cooldown > 0 ? ` (${cooldown}d)` : ""}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="app-login-username"
              className="block text-xs font-bold text-slate-700"
            >
              Username
            </label>
            <input
              id="app-login-username"
              type="text"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isSubmitting || cooldown > 0}
              placeholder="Masukkan username..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 disabled:bg-slate-100"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="app-login-password"
              className="block text-xs font-bold text-slate-700"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="app-login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting || cooldown > 0}
                placeholder="Masukkan password..."
                className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || cooldown > 0}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 border-b-[3px] border-blue-800 px-4 py-3 text-sm font-bold text-white shadow-md transition-all disabled:opacity-50"
          >
            <LogIn size={16} />
            <span>
              {isSubmitting
                ? "Memverifikasi..."
                : cooldown > 0
                ? `Tunggu ${cooldown} Detik`
                : "Masuk Aplikasi"}
            </span>
          </button>
        </form>

        {/* Discreet footer with hidden 5-tap trigger */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-[11px] text-slate-400 select-none">
          <span onClick={handleHiddenTap} className="cursor-default">
            © {currentYear} Denuda · Keamanan Aplikasi
          </span>
          <span onClick={handleHiddenTap} className="cursor-default font-medium">
            AF Faktur v2.5 Pro
          </span>
        </div>
      </div>
    </div>
  );
}
