import React, { useEffect, useRef, useState } from "react";
import { Lock, Eye, EyeOff, ShieldAlert, X, Delete, KeyRound } from "lucide-react";
import { useLicense } from "../context/LicenseContext";

export function DeveloperPinModal() {
  const { isPinModalOpen, closePinModal, verifyAndUnlockDeveloper } = useLicense();
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isPinModalOpen) {
      setPin("");
      setShowPin(false);
      setError(null);
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [isPinModalOpen]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  if (!isPinModalOpen) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isVerifying || cooldown > 0) return;
    setError(null);
    setIsVerifying(true);
    try {
      const res = await verifyAndUnlockDeveloper(pin);
      if (!res.ok) {
        setError(res.error || "PIN tidak valid.");
        if (res.cooldownSeconds) {
          setCooldown(res.cooldownSeconds);
        }
        setPin("");
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const appendDigit = (d: string) => {
    if (isVerifying || cooldown > 0) return;
    setError(null);
    setPin((prev) => (prev.length < 16 ? prev + d : prev));
  };

  const handleBackspace = () => {
    if (isVerifying || cooldown > 0) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div
      className="fixed inset-0 z-100 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={closePinModal}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 flex items-center justify-center">
              <KeyRound size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white tracking-tight">
                Otentikasi Developer
              </h3>
              <p className="text-[11px] text-slate-400">
                Masukkan PIN akses internal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePinModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Tutup dialog PIN"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="dev-pin-input"
              className="block text-xs font-semibold text-slate-300"
            >
              PIN Keamanan
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Lock size={15} />
              </div>
              <input
                ref={inputRef}
                id="dev-pin-input"
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={pin}
                disabled={isVerifying || cooldown > 0}
                onChange={(e) => {
                  setError(null);
                  setPin(e.target.value);
                }}
                placeholder="••••••"
                className="w-full pl-10 pr-10 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-center text-lg font-bold tracking-[0.35em] placeholder:tracking-[0.25em] placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-200"
                tabIndex={-1}
                aria-label={showPin ? "Sembunyikan PIN" : "Tampilkan PIN"}
              >
                {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-500/40 px-3 py-2.5 text-xs text-rose-200">
              <ShieldAlert size={15} className="text-rose-400 shrink-0 mt-0.5" />
              <span>
                {cooldown > 0
                  ? `Akses ditunda demi keamanan. Coba kembali dalam ${cooldown} detik.`
                  : error}
              </span>
            </div>
          )}

          {/* Compact tactile keypad for mobile/touch convenience */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={isVerifying || cooldown > 0}
                onClick={() => appendDigit(digit)}
                className="py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 active:scale-95 border border-slate-700/70 text-sm font-bold text-slate-100 transition-all disabled:opacity-50"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              disabled={isVerifying || cooldown > 0}
              onClick={() => {
                setError(null);
                setPin("");
              }}
              className="py-2.5 rounded-xl bg-slate-800/50 hover:bg-slate-700 border border-slate-700/70 text-xs font-semibold text-slate-300 transition-all disabled:opacity-50"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={isVerifying || cooldown > 0}
              onClick={() => appendDigit("0")}
              className="py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 active:scale-95 border border-slate-700/70 text-sm font-bold text-slate-100 transition-all disabled:opacity-50"
            >
              0
            </button>
            <button
              type="button"
              disabled={isVerifying || cooldown > 0}
              onClick={handleBackspace}
              className="py-2.5 rounded-xl bg-slate-800/50 hover:bg-slate-700 border border-slate-700/70 text-slate-300 flex items-center justify-center transition-all disabled:opacity-50"
              aria-label="Hapus satu digit"
            >
              <Delete size={16} />
            </button>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={closePinModal}
              className="flex-1 py-2.5 rounded-xl border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs font-semibold text-slate-300 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!pin.trim() || isVerifying || cooldown > 0}
              className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
            >
              {isVerifying ? "Memverifikasi..." : "Buka Mode Developer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
