import React from "react";
import { Clock, Infinity as InfinityIcon, KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import { useLicense } from "../context/LicenseContext";
import { ActivationOfferPanel } from "./ActivationOfferPanel";
import { formatIndonesianDateTime } from "../utils/licensePricing";

export function LicenseSidebarWidget({ minimized = false }: { minimized?: boolean }) {
  const { validityInfo, config, openLicenseModal } = useLicense();

  const toneClasses =
    config.lockMode !== "none" || validityInfo.tone === "rose"
      ? "bg-rose-500/15 border-rose-400/40 text-rose-700 dark:text-rose-200"
      : validityInfo.tone === "amber"
      ? "bg-amber-500/15 border-amber-400/40 text-amber-800"
      : "bg-emerald-500/12 border-emerald-400/35 text-emerald-700";

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => openLicenseModal()}
        title={`Masa Aktif: ${validityInfo.statusLabel} — Klik untuk detail & aktivasi`}
        className={`w-full flex items-center justify-center p-2 rounded-xl border transition-all hover:opacity-90 ${toneClasses}`}
      >
        {validityInfo.isLifetime ? <InfinityIcon size={16} /> : <Clock size={16} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openLicenseModal()}
      className={`w-full text-left px-2.5 py-2 rounded-xl border transition-all hover:brightness-95 ${toneClasses}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider">
          {config.lockMode !== "none" ? (
            <Lock size={11} />
          ) : validityInfo.isLifetime ? (
            <InfinityIcon size={11} />
          ) : (
            <Clock size={11} />
          )}
          <span>Masa Aktif</span>
        </span>
        <span className="text-[10px] font-bold underline decoration-dotted">Aktivasi</span>
      </div>
      <div className="text-[11px] font-extrabold truncate mt-0.5">
        {validityInfo.statusLabel}
      </div>
      {!validityInfo.isLifetime && (
        <div className="text-[9px] opacity-80 truncate">{validityInfo.expiryFormatted}</div>
      )}
    </button>
  );
}

export function LicenseHeaderPill() {
  const { validityInfo, config, openLicenseModal } = useLicense();

  const badgeStyle =
    config.lockMode !== "none" || validityInfo.tone === "rose"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : validityInfo.tone === "amber"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : "bg-emerald-50 text-emerald-700 border-emerald-200";

  return (
    <button
      type="button"
      onClick={() => openLicenseModal()}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all hover:shadow-xs whitespace-nowrap ${badgeStyle}`}
      title="Lihat Masa Aktif Aplikasi & Aktivasi Kode"
    >
      {config.lockMode !== "none" ? (
        <Lock size={13} />
      ) : validityInfo.isLifetime ? (
        <InfinityIcon size={13} />
      ) : (
        <Clock size={13} />
      )}
      <span className="hidden sm:inline">{validityInfo.statusLabel}</span>
      <span className="sm:hidden">{validityInfo.compactBadgeLabel}</span>
    </button>
  );
}

export function UserLicenseModal() {
  const {
    isLicenseModalOpen,
    licenseModalReason,
    closeLicenseModal,
    config,
    validityInfo,
    lockedFeatureLabels,
  } = useLicense();

  if (!isLicenseModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-80 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={closeLicenseModal}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Masa Aktif & Lisensi Aplikasi
              </h3>
              <p className="text-xs text-slate-500">
                Informasi masa berlaku lisensi, aktivasi kode, paket promo & kontak Developer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeLicenseModal}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
            aria-label="Tutup dialog lisensi"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {licenseModalReason && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2">
              <KeyRound size={15} className="text-amber-600 shrink-0" />
              <span>{licenseModalReason}</span>
            </div>
          )}

          {/* Detailed License Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[10px] font-bold uppercase text-slate-400">
                Status Fitur
              </span>
              <span className="font-bold text-slate-900">
                {config.lockMode === "none" && !validityInfo.isExpired
                  ? "Semua Fitur Aktif"
                  : config.lockMode === "partial"
                  ? `${lockedFeatureLabels.length} Fitur Terkunci`
                  : "Aplikasi Terkunci"}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[10px] font-bold uppercase text-slate-400">
                Tanggal Aktivasi
              </span>
              <span className="font-bold text-slate-900">
                {formatIndonesianDateTime(config.licenseStatus.activatedAt)}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[10px] font-bold uppercase text-slate-400">
                Berlaku Hingga
              </span>
              <span className="font-bold text-slate-900">{validityInfo.expiryFormatted}</span>
            </div>
          </div>

          <ActivationOfferPanel compact onActivated={closeLicenseModal} />
        </div>
      </div>
    </div>
  );
}
