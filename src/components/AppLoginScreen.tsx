import React, { useEffect, useRef, useState } from "react";
import {
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  ShieldAlert,
  AlertTriangle,
  Timer,
  User,
  UserX,
  Loader2,
  X,
  ShieldCheck,
  CheckCircle2,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useAuth, type LoginAttemptResult } from "../context/AuthContext";
import { useLicense } from "../context/LicenseContext";
import { CompanyLogo } from "./CompanyLogo";

interface AppLoginScreenProps {
  companyName: string;
  companyTagline: string;
  companyIcon?: string;
}

interface ActiveErrorBanner {
  id: number;
  title: string;
  message: string;
  hint: string;
  reason: NonNullable<LoginAttemptResult["reason"]>;
  attemptNumber?: number;
  maxAttempts?: number;
  remainingAttempts?: number;
}

const DIAL_RADIUS = 54;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

export function AppLoginScreen({
  companyName,
  companyTagline,
  companyIcon,
}: AppLoginScreenProps) {
  const { login } = useAuth();
  const { openDeveloperGate } = useLicense();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<"username" | "password" | null>(null);
  const [errorBanner, setErrorBanner] = useState<ActiveErrorBanner | null>(null);
  const [errorPulse, setErrorPulse] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [cooldownTotal, setCooldownTotal] = useState(30);
  const [justUnlocked, setJustUnlocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);
  const [attemptTracker, setAttemptTracker] = useState<{
    attemptNumber: number;
    maxAttempts: number;
    remainingAttempts: number;
  } | null>(null);

  const tapCountRef = useRef(0);
  const lastTapRef = useRef(0);
  const prevCooldownRef = useRef(0);
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    if (prevCooldownRef.current > 0 && cooldown === 0) {
      setJustUnlocked(true);
      const clearReady = window.setTimeout(() => setJustUnlocked(false), 4500);
      prevCooldownRef.current = 0;
      return () => window.clearTimeout(clearReady);
    }
    prevCooldownRef.current = cooldown;

    if (cooldown <= 0) {
      setAttemptTracker((prev) =>
        prev && prev.remainingAttempts === 0 ? null : prev
      );
      setErrorBanner((prev) =>
        prev && prev.reason === "rate_limit" ? null : prev
      );
      return;
    }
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

  const handleKeyState = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setIsCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0 || isSubmitting) return;
    setJustUnlocked(false);
    setIsSubmitting(true);
    try {
      const res = await login(username, password);
      if (!res.ok) {
        const nextPulse = errorPulse + 1;
        setErrorPulse(nextPulse);

        const reason = res.reason || "credentials";
        const attemptNum = res.attemptNumber;
        const maxAtt = res.maxAttempts ?? 5;
        const remAtt =
          typeof res.remainingAttempts === "number"
            ? res.remainingAttempts
            : typeof attemptNum === "number"
            ? Math.max(0, maxAtt - attemptNum)
            : undefined;

        if (typeof attemptNum === "number") {
          setAttemptTracker({
            attemptNumber: attemptNum,
            maxAttempts: maxAtt,
            remainingAttempts: remAtt ?? Math.max(0, maxAtt - attemptNum),
          });
        }

        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setCooldown(res.cooldownSeconds);
          setCooldownTotal(res.cooldownSeconds);
        }

        let title = "Gagal Masuk ke Aplikasi";
        let hint = "Periksa kembali username dan kata sandi Anda lalu coba lagi.";

        if (reason === "validation") {
          title = "Data Login Belum Lengkap";
          hint = !username.trim()
            ? "Silakan ketik username terlebih dahulu."
            : "Silakan masukkan password Anda.";
        } else if (reason === "rate_limit") {
          title = `Batas Percobaan Tercapai (${attemptNum ?? maxAtt}/${maxAtt})`;
          hint =
            "Demi melindungi akun Anda, akses masuk ditunda sementara hingga hitung mundur selesai.";
        } else if (reason === "inactive") {
          title = "Akun Sedang Dinonaktifkan";
          hint =
            "Akun ini tidak aktif saat ini. Hubungi Superuser untuk mengaktifkan akses kembali.";
        } else if (typeof attemptNum === "number") {
          title = `Percobaan Login ke-${attemptNum} dari ${maxAtt} Gagal`;
          hint =
            (remAtt ?? 0) <= 2
              ? `Hati-hati: tersisa ${remAtt} kesempatan lagi sebelum akses dikunci sementara selama 30 detik.`
              : `Username atau password tidak cocok. Tersisa ${remAtt} kesempatan lagi.`;
        }

        setErrorBanner({
          id: nextPulse,
          title,
          message: res.error || "Username atau password tidak sesuai.",
          hint,
          reason,
          attemptNumber: attemptNum,
          maxAttempts: maxAtt,
          remainingAttempts: remAtt,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasCredentialError =
    errorBanner?.reason === "credentials" || errorBanner?.reason === "rate_limit";
  const isValidationMissingUser =
    errorBanner?.reason === "validation" && !username.trim();
  const isValidationMissingPass =
    errorBanner?.reason === "validation" && !password;

  const isLockedCooldown = cooldown > 0;
  const remainingRatio =
    cooldownTotal > 0 ? Math.max(0, Math.min(1, cooldown / cooldownTotal)) : 0;
  const elapsedRatio = 1 - remainingRatio;
  const elapsedPercent = Math.round(elapsedRatio * 100);
  const dialDashOffset = DIAL_CIRCUMFERENCE * (1 - remainingRatio);
  const isFinalSeconds = cooldown > 0 && cooldown <= 5;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-slate-100 via-blue-50/60 to-slate-200 flex flex-col items-center justify-center p-4 sm:p-6">
        {/* Subtle Animated Ambient Field */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
          <motion.div
            animate={{
              x: [0, 36, -18, 0],
              y: [0, -28, 22, 0],
              scale: [1, 1.08, 0.96, 1],
            }}
            transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
            className={`absolute -top-28 -left-24 w-[28rem] h-[28rem] rounded-full blur-3xl transition-colors duration-700 ${
              isLockedCooldown ? "bg-indigo-400/25" : "bg-blue-400/20"
            }`}
          />
          <motion.div
            animate={{
              x: [0, -32, 24, 0],
              y: [0, 26, -24, 0],
              scale: [1, 0.94, 1.07, 1],
            }}
            transition={{ duration: 20, repeat: Infinity, ease: "easeInOut" }}
            className={`absolute -bottom-32 -right-24 w-[30rem] h-[30rem] rounded-full blur-3xl transition-colors duration-700 ${
              isLockedCooldown ? "bg-sky-400/25" : "bg-indigo-400/20"
            }`}
          />
          <motion.div
            animate={{
              opacity: [0.22, 0.4, 0.22],
              scale: [0.98, 1.04, 0.98],
            }}
            transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
            className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[36rem] h-[18rem] rounded-full bg-sky-300/15 blur-3xl"
          />
          <svg
            className="absolute inset-0 h-full w-full opacity-[0.04]"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <pattern
                id="login-grid-pattern"
                width="36"
                height="36"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 36 0 L 0 0 0 36"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#login-grid-pattern)" />
          </svg>
        </div>

        {/* Main Login Card with Entrance + Error Shake Physics */}
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.975 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
          }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-md"
        >
          <motion.div
            key={errorPulse}
            animate={
              errorPulse > 0 && !isLockedCooldown
                ? { x: [0, -8, 8, -6, 6, -3, 3, 0] }
                : errorPulse > 0 && isLockedCooldown
                ? { scale: [1, 0.985, 1.008, 1] }
                : { x: 0 }
            }
            transition={{ duration: 0.38, ease: "easeOut" }}
            className="w-full rounded-3xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-2xl shadow-slate-900/10 overflow-hidden"
          >
            {/* Brand Header with Gentle Light Sweep */}
            <div className="relative overflow-hidden bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 px-6 py-6 text-white">
              <motion.div
                aria-hidden="true"
                initial={{ x: "-120%", opacity: 0 }}
                animate={{ x: ["-120%", "220%"], opacity: [0, 0.22, 0] }}
                transition={{
                  duration: 4.5,
                  repeat: Infinity,
                  repeatDelay: 5,
                  ease: "easeInOut",
                }}
                className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white to-transparent"
              />

              <div className="relative flex items-center gap-3.5">
                <motion.div
                  whileHover={{ scale: 1.05, rotate: -2 }}
                  transition={{ type: "spring", stiffness: 350, damping: 20 }}
                >
                  <CompanyLogo
                    iconUrl={companyIcon}
                    companyName={companyName}
                    className="w-12 h-12 rounded-2xl shrink-0 bg-white/10 ring-1 ring-white/20"
                    alt={companyName}
                  />
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-blue-200/90 mb-0.5">
                    <Lock size={11} className="shrink-0" />
                    <span>Akses Terproteksi</span>
                    <span aria-hidden="true">·</span>
                    <span>{isLockedCooldown ? "Jeda Keamanan" : "Login Aplikasi"}</span>
                  </div>
                  <h1 className="text-lg font-extrabold tracking-tight truncate">
                    {companyName}
                  </h1>
                  <p className="text-xs text-slate-300 mt-0.5 truncate">
                    {companyTagline}
                  </p>
                </div>
              </div>
            </div>

            {/* Smooth Transition Between Calm Lockout Stage & Login Form */}
            <AnimatePresence mode="wait">
              {isLockedCooldown ? (
                <motion.div
                  key="cooldown-stage"
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98 }}
                  transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                  role="status"
                  aria-live="polite"
                  className="p-6 sm:p-7 bg-gradient-to-b from-slate-50/90 via-blue-50/35 to-white space-y-5"
                >
                  {/* Serene Breathing Orbital Countdown Ring */}
                  <div className="flex flex-col items-center text-center">
                    <div className="relative w-40 h-40 flex items-center justify-center">
                      {/* Soft calming breathing aura */}
                      <motion.div
                        aria-hidden="true"
                        animate={{
                          scale: [0.92, 1.08, 0.92],
                          opacity: [0.3, 0.58, 0.3],
                        }}
                        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                        className={`absolute inset-3 rounded-full blur-xl transition-colors duration-500 ${
                          isFinalSeconds ? "bg-emerald-400/35" : "bg-blue-400/30"
                        }`}
                      />

                      {/* Rotating dashed orbital compass ring */}
                      <motion.svg
                        aria-hidden="true"
                        viewBox="0 0 144 144"
                        animate={{ rotate: 360 }}
                        transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
                        className="absolute inset-0 w-full h-full text-slate-300/80"
                      >
                        <circle
                          cx="72"
                          cy="72"
                          r="66"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.25"
                          strokeDasharray="3 6"
                        />
                      </motion.svg>

                      {/* Main Radial Progress SVG */}
                      <svg
                        viewBox="0 0 128 128"
                        className="w-32 h-32 -rotate-90 drop-shadow-sm"
                      >
                        <defs>
                          <linearGradient
                            id="cooldown-ring-grad"
                            x1="0%"
                            y1="0%"
                            x2="100%"
                            y2="100%"
                          >
                            <stop
                              offset="0%"
                              stopColor={isFinalSeconds ? "#10b981" : "#3b82f6"}
                            />
                            <stop
                              offset="100%"
                              stopColor={isFinalSeconds ? "#06b6d4" : "#6366f1"}
                            />
                          </linearGradient>
                        </defs>
                        <circle
                          cx="64"
                          cy="64"
                          r={DIAL_RADIUS}
                          fill="rgba(255,255,255,0.85)"
                          stroke="#e2e8f0"
                          strokeWidth="8"
                        />
                        <motion.circle
                          cx="64"
                          cy="64"
                          r={DIAL_RADIUS}
                          fill="none"
                          stroke="url(#cooldown-ring-grad)"
                          strokeWidth="8"
                          strokeLinecap="round"
                          strokeDasharray={DIAL_CIRCUMFERENCE}
                          animate={{ strokeDashoffset: dialDashOffset }}
                          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                        />
                      </svg>

                      {/* Center Rolling Seconds Display */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <motion.div
                          animate={{ y: [0, -1.5, 0] }}
                          transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
                          className={`mb-0.5 ${
                            isFinalSeconds ? "text-emerald-600" : "text-blue-600"
                          }`}
                        >
                          {isFinalSeconds ? (
                            <ShieldCheck size={16} />
                          ) : (
                            <Timer size={16} />
                          )}
                        </motion.div>

                        <div className="h-9 overflow-hidden flex items-center justify-center">
                          <AnimatePresence mode="popLayout" initial={false}>
                            <motion.span
                              key={cooldown}
                              initial={{ y: 14, opacity: 0, scale: 0.9 }}
                              animate={{ y: 0, opacity: 1, scale: 1 }}
                              exit={{ y: -14, opacity: 0, scale: 0.9 }}
                              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                              className={`text-3xl font-black tracking-tight tabular-nums leading-none ${
                                isFinalSeconds ? "text-emerald-700" : "text-slate-900"
                              }`}
                            >
                              {String(cooldown).padStart(2, "0")}
                            </motion.span>
                          </AnimatePresence>
                        </div>

                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">
                          Detik Tersisa
                        </span>
                      </div>
                    </div>

                    {/* Calm Status Copy */}
                    <div className="mt-4 space-y-1.5 max-w-xs">
                      <h2 className="text-base font-extrabold text-slate-900">
                        {isFinalSeconds
                          ? "Hampir Siap — Membuka Akses..."
                          : "Jeda Perlindungan Akun"}
                      </h2>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {isFinalSeconds
                          ? "Formulir login akan terbuka secara otomatis dalam beberapa detik lagi."
                          : `Terjadi ${attemptTracker?.maxAttempts ?? 5}x percobaan login gagal beruntun. Istirahatkan sejenak sementara sistem memulihkan gerbang masuk.`}
                      </p>
                    </div>
                  </div>

                  {/* Smooth Gliding Shimmer Progress Track */}
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 tabular-nums">
                      <span>Pemulihan Akses Otomatis</span>
                      <span
                        className={
                          isFinalSeconds ? "text-emerald-600" : "text-blue-600"
                        }
                      >
                        {elapsedPercent}% selesai
                      </span>
                    </div>
                    <div className="relative h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <motion.div
                        initial={{ scaleX: elapsedRatio }}
                        animate={{ scaleX: elapsedRatio }}
                        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                        style={{ transformOrigin: "left center" }}
                        className={`h-full w-full rounded-full bg-gradient-to-r ${
                          isFinalSeconds
                            ? "from-emerald-500 to-teal-400"
                            : "from-blue-600 via-indigo-500 to-sky-400"
                        }`}
                      />
                      <motion.div
                        aria-hidden="true"
                        animate={{ x: ["-60%", "180%"] }}
                        transition={{
                          duration: 2.2,
                          repeat: Infinity,
                          ease: "easeInOut",
                        }}
                        className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent"
                      />
                    </div>
                    <p className="text-[11px] text-slate-400 text-center pt-0.5">
                      Pastikan username & kata sandi Anda sudah benar sebelum mencoba kembali.
                    </p>
                  </div>
                </motion.div>
              ) : (
                <motion.form
                  key="login-form-stage"
                  onSubmit={handleSubmit}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="p-6 space-y-4"
                >
                  <div className="flex items-center gap-3 text-slate-700">
                    <motion.div
                      animate={
                        errorBanner
                          ? { rotate: [0, -10, 10, -5, 0] }
                          : { y: [0, -2, 0] }
                      }
                      transition={
                        errorBanner
                          ? { duration: 0.4 }
                          : { duration: 3.4, repeat: Infinity, ease: "easeInOut" }
                      }
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                        errorBanner
                          ? "bg-rose-50 border-rose-200 text-rose-600"
                          : justUnlocked
                          ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                          : "bg-blue-50 border-blue-100 text-blue-600"
                      }`}
                    >
                      {justUnlocked ? <CheckCircle2 size={18} /> : <KeyRound size={18} />}
                    </motion.div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900">
                        Masuk ke Aplikasi
                      </h2>
                      <p className="text-xs text-slate-500">
                        Masukkan username dan password akun Anda untuk melanjutkan.
                      </p>
                    </div>
                  </div>

                  {/* Calm Unlock Notification when Cooldown Finishes */}
                  <AnimatePresence>
                    {justUnlocked && !errorBanner && (
                      <motion.div
                        initial={{ opacity: 0, y: -8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.97 }}
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 font-semibold"
                      >
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                        <span>
                          Akses login telah dibuka kembali. Silakan masukkan kredensial Anda.
                        </span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Lively Animated Error & Attempt Notification */}
                  <AnimatePresence mode="wait">
                    {errorBanner && (
                      <motion.div
                        key={errorBanner.id}
                        initial={{ opacity: 0, y: -10, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -8, scale: 0.97 }}
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        role="alert"
                        aria-live="assertive"
                        className={`rounded-2xl border p-3.5 shadow-sm transition-colors ${
                          errorBanner.reason === "validation"
                            ? "bg-gradient-to-br from-amber-50 to-orange-50/70 border-amber-300 text-amber-950"
                            : errorBanner.reason === "inactive"
                            ? "bg-gradient-to-br from-slate-100 to-rose-50 border-rose-200 text-slate-900"
                            : (errorBanner.attemptNumber ?? 1) >= 3
                            ? "bg-gradient-to-br from-rose-50 to-orange-50/80 border-rose-300 text-rose-950"
                            : "bg-gradient-to-br from-rose-50 to-rose-100/40 border-rose-200 text-rose-900"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <motion.div
                            initial={{ rotate: -14, scale: 0.8 }}
                            animate={{ rotate: [0, -10, 10, -4, 0], scale: 1 }}
                            transition={{ duration: 0.4 }}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                              errorBanner.reason === "validation"
                                ? "bg-amber-200/70 text-amber-800"
                                : "bg-rose-200/70 text-rose-700"
                            }`}
                          >
                            {errorBanner.reason === "validation" ? (
                              <AlertTriangle size={16} />
                            ) : errorBanner.reason === "inactive" ? (
                              <UserX size={16} />
                            ) : (
                              <ShieldAlert size={16} />
                            )}
                          </motion.div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-extrabold leading-snug">
                                {errorBanner.title}
                              </p>
                              <button
                                type="button"
                                onClick={() => setErrorBanner(null)}
                                aria-label="Tutup notifikasi error"
                                className="p-0.5 rounded-md opacity-60 hover:opacity-100 hover:bg-black/5 transition-opacity shrink-0"
                              >
                                <X size={14} />
                              </button>
                            </div>
                            <p className="text-xs font-medium opacity-90 leading-relaxed">
                              {errorBanner.message}
                            </p>
                            <p className="text-[11px] opacity-80 leading-relaxed">
                              {errorBanner.hint}
                            </p>

                            {/* Attempt Meter (1..5) */}
                            {typeof errorBanner.attemptNumber === "number" &&
                              typeof errorBanner.maxAttempts === "number" && (
                                <div className="pt-1.5 space-y-1.5">
                                  <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                                    <span>
                                      Percobaan ke-{errorBanner.attemptNumber} dari{" "}
                                      {errorBanner.maxAttempts}
                                    </span>
                                    <span>
                                      Sisa {errorBanner.remainingAttempts ?? 0}{" "}
                                      kesempatan
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-5 gap-1.5">
                                    {Array.from({ length: errorBanner.maxAttempts }).map(
                                      (_, idx) => {
                                        const active =
                                          idx < (errorBanner.attemptNumber ?? 0);
                                        const barTone =
                                          idx >= 3
                                            ? "bg-rose-600"
                                            : idx >= 2
                                            ? "bg-orange-500"
                                            : "bg-amber-500";
                                        return (
                                          <motion.div
                                            key={idx}
                                            initial={false}
                                            animate={{
                                              scaleY: active ? [1, 1.35, 1] : 1,
                                            }}
                                            transition={{ duration: 0.25 }}
                                            className={`h-1.5 rounded-full transition-colors ${
                                              active ? barTone : "bg-rose-200/70"
                                            }`}
                                          />
                                        );
                                      }
                                    )}
                                  </div>
                                </div>
                              )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Quiet persistent attempt summary if banner dismissed */}
                  {!errorBanner && attemptTracker && (
                    <div className="flex items-center justify-between text-[11px] font-semibold text-amber-700 px-1 tabular-nums">
                      <span>
                        Riwayat gagal: Percobaan ke-{attemptTracker.attemptNumber} dari{" "}
                        {attemptTracker.maxAttempts}
                      </span>
                      <span>Sisa {attemptTracker.remainingAttempts} kesempatan</span>
                    </div>
                  )}

                  {/* Username Input */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="app-login-username"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Username
                    </label>
                    <div className="relative">
                      <User
                        size={16}
                        className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors duration-150 ${
                          isValidationMissingUser || hasCredentialError
                            ? "text-rose-500"
                            : focusedField === "username"
                            ? "text-blue-600"
                            : "text-slate-400"
                        }`}
                      />
                      <input
                        id="app-login-username"
                        type="text"
                        autoComplete="username"
                        autoFocus
                        value={username}
                        onFocus={() => setFocusedField("username")}
                        onBlur={() =>
                          setFocusedField((f) => (f === "username" ? null : f))
                        }
                        onChange={(e) => {
                          setUsername(e.target.value);
                          if (errorBanner) {
                            setErrorBanner(null);
                          }
                        }}
                        disabled={isSubmitting}
                        placeholder="Masukkan username..."
                        className={`w-full rounded-xl border bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:outline-none focus:ring-2 disabled:bg-slate-100 ${
                          isValidationMissingUser || hasCredentialError
                            ? "border-rose-300 focus:border-rose-500 focus:ring-rose-500/20"
                            : "border-slate-300 focus:border-blue-500 focus:ring-blue-500/30"
                        }`}
                      />
                    </div>
                  </div>

                  {/* Password Input */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="app-login-password"
                        className="block text-xs font-bold text-slate-700"
                      >
                        Password
                      </label>
                      {isCapsLockOn && (
                        <span className="text-[11px] font-semibold text-amber-600">
                          Caps Lock aktif
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <Lock
                        size={16}
                        className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors duration-150 ${
                          isValidationMissingPass || hasCredentialError
                            ? "text-rose-500"
                            : focusedField === "password"
                            ? "text-blue-600"
                            : "text-slate-400"
                        }`}
                      />
                      <input
                        id="app-login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onKeyUp={handleKeyState}
                        onKeyDown={handleKeyState}
                        onFocus={() => setFocusedField("password")}
                        onBlur={() => {
                          setFocusedField((f) => (f === "password" ? null : f));
                          setIsCapsLockOn(false);
                        }}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errorBanner) {
                            setErrorBanner(null);
                          }
                        }}
                        disabled={isSubmitting}
                        placeholder="Masukkan password..."
                        className={`w-full rounded-xl border bg-white pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:outline-none focus:ring-2 disabled:bg-slate-100 ${
                          isValidationMissingPass || hasCredentialError
                            ? "border-rose-300 focus:border-rose-500 focus:ring-rose-500/20"
                            : "border-slate-300 focus:border-blue-500 focus:ring-blue-500/30"
                        }`}
                      />
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                        aria-label={
                          showPassword ? "Sembunyikan password" : "Lihat password"
                        }
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </motion.button>
                    </div>
                  </div>

                  {/* Interactive Submit Button */}
                  <div className="pt-1">
                    <motion.button
                      type="submit"
                      disabled={isSubmitting}
                      whileHover={!isSubmitting ? { y: -1, scale: 1.005 } : undefined}
                      whileTap={!isSubmitting ? { y: 1, scale: 0.99 } : undefined}
                      transition={{ duration: 0.14 }}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 border-b-[3px] border-blue-800 px-4 py-3 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition-colors disabled:opacity-55 disabled:cursor-not-allowed tabular-nums"
                    >
                      {isSubmitting ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <LogIn size={16} />
                      )}
                      <span>
                        {isSubmitting
                          ? "Memverifikasi Kredensial..."
                          : "Masuk Aplikasi"}
                      </span>
                    </motion.button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            {/* Discreet footer with hidden 5-tap trigger */}
            <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/90 flex items-center justify-between text-[11px] text-slate-400 select-none">
              <span onClick={handleHiddenTap} className="cursor-default">
                © {currentYear} Denuda · Keamanan Aplikasi
              </span>
              <span onClick={handleHiddenTap} className="cursor-default font-medium">
                AF Faktur v2.5 Pro
              </span>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
