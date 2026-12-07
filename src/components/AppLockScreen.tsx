import React, { useRef } from "react";
import { Lock, ShieldAlert } from "lucide-react";
import { useLicense } from "../context/LicenseContext";
import { ActivationOfferPanel } from "./ActivationOfferPanel";
import { CompanyLogo } from "./CompanyLogo";

interface AppLockScreenProps {
  companyName: string;
  companyIcon?: string;
}

export function AppLockScreen({ companyName, companyIcon }: AppLockScreenProps) {
  const { config, isExpired, openDeveloperGate } = useLicense();
  const tapCountRef = useRef(0);
  const lastTapRef = useRef(0);
  const currentYear = new Date().getFullYear();

  // Hidden 5-tap trigger so Developer can always unlock/manage from the lock screen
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

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl rounded-3xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        {/* Top Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-6 py-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <CompanyLogo
              iconUrl={companyIcon}
              companyName={companyName}
              className="w-12 h-12 rounded-2xl shrink-0 bg-white/10"
              alt={companyName}
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">
                  {companyName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[11px] font-bold">
                  <Lock size={11} />
                  {isExpired ? "Masa Aktif Berakhir" : "Aplikasi Terkunci"}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed max-w-2xl">
                {config.lockMessage}
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-7">
          <ActivationOfferPanel />
        </div>

        {/* Discreet footer with hidden 5-tap trigger */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-[11px] text-slate-400 select-none">
          <span onClick={handleHiddenTap} className="cursor-default">
            © {currentYear} Denuda · Sistem Lisensi Resmi
          </span>
          <span onClick={handleHiddenTap} className="cursor-default font-medium">
            AF Faktur v2.5 Pro
          </span>
        </div>
      </div>
    </div>
  );
}

interface FeatureLockedViewProps {
  featureName: string;
  reason?: "license" | "permission";
}

export function FeatureLockedView({
  featureName,
  reason = "license",
}: FeatureLockedViewProps) {
  const { config } = useLicense();

  if (reason === "permission") {
    return (
      <div className="w-full max-w-3xl mx-auto rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-5 py-4 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldAlert size={20} />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
              Akses "{featureName}" Dibatasi untuk Akun Anda
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Izin akun Anda saat ini tidak mencakup modul atau fitur ini.
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-6 text-xs sm:text-sm text-slate-600 leading-relaxed">
          Hubungi pemilik atau akun <span className="font-bold text-slate-900">Superuser</span> apabila Anda membutuhkan hak akses untuk membuka fitur{" "}
          <span className="font-semibold text-slate-900">{featureName}</span>.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto rounded-2xl border border-amber-200 bg-white shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-4 text-white flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
          <ShieldAlert size={20} />
        </div>
        <div>
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
            Fitur "{featureName}" Sedang Dinonaktifkan
          </h2>
          <p className="text-xs text-amber-50 mt-0.5">{config.lockMessage}</p>
        </div>
      </div>

      <div className="p-5 sm:p-6">
        <ActivationOfferPanel compact />
      </div>
    </div>
  );
}
