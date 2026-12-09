import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { reportErrorLog } from "../utils/errorLogger";

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  declare props: { children: React.ReactNode };
  declare state: ErrorBoundaryState;
  declare setState: (state: Partial<ErrorBoundaryState>) => void;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : "Terjadi kesalahan tak terduga saat memuat halaman.";
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error("Application ErrorBoundary caught error:", error, info);
    const errObj = error instanceof Error ? error : null;
    void reportErrorLog({
      source: "REACT_BOUNDARY",
      severity: "CRITICAL",
      errorName: errObj?.name || "ReactRenderError",
      message: errObj?.message || String(error || "React ErrorBoundary crash"),
      stackTrace: errObj?.stack || "",
      componentStack: info?.componentStack || "",
      extra: {
        errorString: String(error),
      },
    });
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans">
          <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 shadow-lg p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <AlertTriangle size={24} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold text-slate-900">
                Terjadi Gangguan Aplikasi
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Aplikasi mengalami kesalahan saat memproses tampilan. Data Anda tetap aman tersimpan.
              </p>
              {this.state.errorMessage && (
                <p className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-rose-700 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white shadow-sm transition-colors"
              >
                <RotateCcw size={14} />
                <span>Muat Ulang Tampilan</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 transition-colors"
              >
                <span>Muat Ulang Penuh</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
