import React from "react";
import { ShieldAlert, X, Crown } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function PermissionDeniedModal() {
  const { permissionDeniedFeature, closePermissionDeniedModal, currentUser } =
    useAuth();

  if (!permissionDeniedFeature) return null;

  return (
    <div
      className="fixed inset-0 z-80 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={closePermissionDeniedModal}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold">
                Hak Akses Dibatasi
              </h3>
              <p className="text-[11px] text-slate-300">
                Pengaturan Izin Akun
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePermissionDeniedModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Tutup dialog"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-950 leading-relaxed">
            Akun{" "}
            <span className="font-bold">
              {currentUser?.username || "Anda"}
            </span>{" "}
            saat ini tidak memiliki hak akses untuk menggunakan fitur{" "}
            <span className="font-bold">"{permissionDeniedFeature}"</span>.
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <Crown size={16} className="text-amber-500 shrink-0 mt-0.5" />
            <span>
              Hubungi akun <span className="font-bold text-slate-800">Superuser</span> untuk membuka hak akses fitur ini pada menu Pengaturan &gt; Login.
            </span>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={closePermissionDeniedModal}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs sm:text-sm font-bold text-white transition-colors"
            >
              Mengerti
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
