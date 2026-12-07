import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { logActivity } from '../utils/activityLogger';
import { Download } from 'lucide-react';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const handleInstallClick = async () => {
    const accepted = await install();
    void logActivity({
      category: 'SETTINGS',
      action: 'PWA_INSTALL_PROMPT',
      title: accepted
        ? 'Instalasi Aplikasi PWA Diterima'
        : 'Prompt Instalasi Aplikasi PWA Ditutup',
      description: accepted
        ? 'Pengguna menyetujui pemasangan aplikasi AF Faktur ke perangkat (PWA).'
        : 'Pengguna menutup dialog pemasangan aplikasi AF Faktur (PWA).',
    });
  };

  // If already running as an installed PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        onClick={() => void handleInstallClick()}
        className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 transition w-full justify-center md:w-auto"
      >
        <Download size={18} />
        Install App
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => {
            setShowIOSGuide(true);
            void logActivity({
              category: 'SETTINGS',
              action: 'PWA_IOS_GUIDE_OPENED',
              title: 'Buka Panduan Install iOS (PWA)',
              description: 'Pengguna membuka panduan pemasangan aplikasi ke layar utama iPhone/iPad.',
            });
          }}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 transition w-full justify-center md:w-auto"
        >
          <Download size={18} />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-gray-900">Install di iPhone / iPad</h3>
              <p className="mt-3 text-sm text-gray-600 leading-relaxed">
                1. Ketuk ikon <strong>Share (Bagikan)</strong> di menu bawah Safari.<br /><br />
                2. Geser ke bawah dan ketuk <strong>Add to Home Screen (Tambah ke Layar Utama)</strong>.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-lg bg-gray-100 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-200 transition"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
