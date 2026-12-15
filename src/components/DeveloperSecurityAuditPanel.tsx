import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  Database,
  Download,
  FileWarning,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  Lock,
  Package,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import type {
  SecurityAuditFinding,
  SecurityAuditQuickAction,
  SecurityAuditReport,
  SecurityDomain,
  SecurityFindingStatus,
  SecuritySeverity,
} from "../types";
import { apiFetch } from "../utils/authSessionBridge";
import { useAuth } from "../context/AuthContext";
import { useDatabase } from "../context/DatabaseContext";
import { useLicense } from "../context/LicenseContext";
import { formatIndonesianDateTime } from "../utils/licensePricing";
import { downloadBlobAndMeasure } from "../utils/activityLogger";

const DOMAIN_META: Record<
  SecurityDomain,
  { label: string; icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  AUTH: { label: "Otentikasi & Akses", icon: KeyRound },
  DATABASE: { label: "Database & Aturan", icon: Database },
  API_TRANSPORT: { label: "API Proxy & Transmisi", icon: Globe },
  CLIENT_INPUT: { label: "Browser, Input & File", icon: Code2 },
  HEADERS_INFRA: { label: "Header HTTP & Server", icon: Server },
  DEPENDENCIES: { label: "Paket & Dependensi", icon: Package },
};

const SEVERITY_STYLE: Record<
  SecuritySeverity,
  { label: string; badgeCls: string; borderCls: string }
> = {
  CRITICAL: {
    label: "KRITIS",
    badgeCls: "bg-rose-500/20 text-rose-200 border-rose-500/50",
    borderCls: "border-l-rose-500",
  },
  HIGH: {
    label: "TINGGI",
    badgeCls: "bg-orange-500/20 text-orange-200 border-orange-500/50",
    borderCls: "border-l-orange-500",
  },
  MEDIUM: {
    label: "SEDANG",
    badgeCls: "bg-amber-500/20 text-amber-200 border-amber-500/45",
    borderCls: "border-l-amber-400",
  },
  LOW: {
    label: "RENDAH",
    badgeCls: "bg-sky-500/20 text-sky-200 border-sky-500/40",
    borderCls: "border-l-sky-400",
  },
  INFO: {
    label: "AMAN / INFO",
    badgeCls: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
    borderCls: "border-l-emerald-500",
  },
};

const STATUS_META: Record<
  SecurityFindingStatus,
  { label: string; cls: string; icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  VULNERABLE: {
    label: "Celah Terdeteksi",
    cls: "bg-rose-500/15 text-rose-200 border-rose-500/40",
    icon: ShieldAlert,
  },
  WARNING: {
    label: "Perlu Perhatian",
    cls: "bg-amber-500/15 text-amber-200 border-amber-500/40",
    icon: AlertTriangle,
  },
  SECURE: {
    label: "Terlindungi",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
    icon: ShieldCheck,
  },
};

function runClientRuntimeSecurityChecks(): SecurityAuditFinding[] {
  const results: SecurityAuditFinding[] = [];
  const isHttps =
    typeof window !== "undefined" &&
    (window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1");
  const secureCtx = typeof window !== "undefined" ? Boolean(window.isSecureContext) : false;
  const hasWebCrypto =
    typeof window !== "undefined" &&
    Boolean(window.crypto && typeof window.crypto.subtle?.deriveBits === "function");

  if (!isHttps || !secureCtx || !hasWebCrypto) {
    results.push({
      id: "client-https-webcrypto",
      title: "Koneksi Browser Belum Menggunakan Konteks Aman (HTTPS / WebCrypto)",
      domain: "API_TRANSPORT",
      domainLabel: "API Proxy & Transmisi",
      severity: "HIGH",
      status: "VULNERABLE",
      location: "Browser Runtime (window.isSecureContext)",
      summary:
        "Aplikasi tidak berjalan pada protokol HTTPS / konteks aman sehingga lalu lintas jaringan berisiko disadap dan API kriptografi browser dibatasi.",
      detailAnalysis:
        "Koneksi HTTP non-terenkripsi memungkinkan penyadapan kata sandi, token Bearer, dan payload data faktur pada jaringan Wi-Fi atau ISP yang sama. Selain itu, WebCrypto (`crypto.subtle`) mewajibkan Secure Context pada peramban modern.",
      riskImpact:
        "Kebocoran kredensial login, penyadapan sesi pengguna, serta kegagalan fungsi hashing sisi klien.",
      evidence: `protocol=${typeof window !== "undefined" ? window.location.protocol : "-"}, isSecureContext=${secureCtx}, webCrypto=${hasWebCrypto}`,
      remediationSteps: [
        "Wajib layani aplikasi di balik HTTPS dengan sertifikat TLS valid (Let's Encrypt / Cloudflare / Cloud Run TLS).",
        "Aktifkan pengalihan otomatis HTTP -> HTTPS pada reverse proxy atau load balancer produksi.",
      ],
    });
  } else {
    results.push({
      id: "client-https-webcrypto",
      title: "Koneksi HTTPS Aman & WebCrypto PBKDF2 Aktif di Peramban",
      domain: "API_TRANSPORT",
      domainLabel: "API Proxy & Transmisi",
      severity: "INFO",
      status: "SECURE",
      location: "Browser Runtime (window.isSecureContext)",
      summary: "Peramban menjalankan aplikasi dalam konteks terenkripsi dengan WebCrypto API siap pakai.",
      detailAnalysis:
        "Seluruh komunikasi antara browser dan backend terenkripsi menggunakan TLS/HTTPS sehingga mencegah penyadapan lalu lintas mentah di jaringan lokal.",
      riskImpact: "Terlindungi pada lapisan transport peramban.",
      evidence: `protocol=${window.location.protocol}, isSecureContext=true, webCrypto=available`,
      remediationSteps: ["Pastikan sertifikat SSL/TLS domain produksi selalu diperpanjang otomatis."],
    });
  }

  // Inspect live localStorage footprint
  try {
    const keys: string[] = [];
    let totalBytes = 0;
    const sensitiveMatches: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      keys.push(k);
      const val = window.localStorage.getItem(k) || "";
      totalBytes += k.length + val.length;
      if (
        /passwordHash|passwordSalt|service_role|Bearer\s+[A-Za-z0-9\-._]+/i.test(val)
      ) {
        sensitiveMatches.push(k);
      }
    }

    if (sensitiveMatches.length > 0) {
      results.push({
        id: "client-localstorage-audit",
        title: "Terdeteksi Pola Kredensial / Hash di Penyimpanan Lokal Peramban",
        domain: "CLIENT_INPUT",
        domainLabel: "Browser, Input & File",
        severity: "MEDIUM",
        status: "WARNING",
        location: "Browser window.localStorage",
        summary: `Ditemukan ${sensitiveMatches.length} kunci localStorage (${sensitiveMatches.join(", ")}) yang memuat fragmen sensitif.`,
        detailAnalysis:
          "Data di localStorage dapat dibaca kapan saja oleh ekstensi peramban atau melalui DevTools komputer bersama meskipun tab telah ditutup.",
        riskImpact: "Paparan metadata sensitif pada perangkat bersama.",
        evidence: `keysWithSensitivePattern=[${sensitiveMatches.join(", ")}], totalKeys=${keys.length}`,
        remediationSteps: [
          "Simpan token atau kredensial sesi hanya di memori runtime atau cookie HttpOnly.",
          "Bersihkan cache lama browser melalui DevTools Application -> Clear Site Data.",
        ],
      });
    } else {
      results.push({
        id: "client-localstorage-audit",
        title: "Audit Penyimpanan Lokal Peramban Bersih dari Kredensial Mentah",
        domain: "CLIENT_INPUT",
        domainLabel: "Browser, Input & File",
        severity: "INFO",
        status: "SECURE",
        location: "Browser window.localStorage",
        summary: `Terinspeksi ${keys.length} entri localStorage (~${(totalBytes / 1024).toFixed(1)} KB); tidak ada password atau token Bearer tersimpan.`,
        detailAnalysis:
          "localStorage hanya menyimpan preferensi antarmuka non-rahasia, catatan status lisensi lokal, dan jejak cache ringan, sementara token Bearer hanya hidup di memori JS.",
        riskImpact: "Rendah — tidak ada rahasia akses jangka panjang yang tersisa di storage peramban.",
        evidence: `totalKeys=${keys.length}, approxSize=${totalBytes} bytes, leakedTokens=0`,
        remediationSteps: [
          "Tetap jaga aturan agar token otentikasi maupun kata sandi tidak pernah ditulis ke localStorage.",
        ],
      });
    }
  } catch {
    // ignore storage access blocks
  }

  return results;
}

function recalculateReportSummary(
  baseReport: SecurityAuditReport,
  mergedFindings: SecurityAuditFinding[]
): SecurityAuditReport {
  const statusRank: Record<SecurityFindingStatus, number> = {
    VULNERABLE: 0,
    WARNING: 1,
    SECURE: 2,
  };
  const sevRank: Record<SecuritySeverity, number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
    INFO: 4,
  };
  const sorted = [...mergedFindings].sort((a, b) => {
    const sr = statusRank[a.status] - statusRank[b.status];
    if (sr !== 0) return sr;
    return sevRank[a.severity] - sevRank[b.severity];
  });

  let penalty = 0;
  let vulnerable = 0;
  let warning = 0;
  let secure = 0;
  let critical = 0;
  let high = 0;
  let medium = 0;
  let low = 0;

  for (const f of sorted) {
    if (f.status === "VULNERABLE") vulnerable += 1;
    else if (f.status === "WARNING") warning += 1;
    else secure += 1;

    if (f.status !== "SECURE") {
      const mul = f.status === "WARNING" ? 0.6 : 1;
      if (f.severity === "CRITICAL") {
        critical += 1;
        penalty += Math.round(24 * mul);
      } else if (f.severity === "HIGH") {
        high += 1;
        penalty += Math.round(15 * mul);
      } else if (f.severity === "MEDIUM") {
        medium += 1;
        penalty += Math.round(8 * mul);
      } else if (f.severity === "LOW") {
        low += 1;
        penalty += Math.round(4 * mul);
      }
    }
  }

  const overallScore = Math.max(8, Math.min(100, Math.round(100 - penalty)));
  const grade: SecurityAuditReport["grade"] =
    overallScore >= 90
      ? "A"
      : overallScore >= 75
      ? "B"
      : overallScore >= 60
      ? "C"
      : overallScore >= 40
      ? "D"
      : "F";

  return {
    ...baseReport,
    overallScore,
    grade,
    counts: {
      total: sorted.length,
      vulnerable,
      warning,
      secure,
      critical,
      high,
      medium,
      low,
    },
    findings: sorted,
  };
}

function buildMarkdownAuditReport(report: SecurityAuditReport): string {
  const lines: string[] = [
    `# Laporan Audit Keamanan Menyeluruh — AF Faktur`,
    `- **Waktu Pemindaian**: ${report.scannedAt}`,
    `- **Skor Keamanan**: ${report.overallScore}/100 (Grade ${report.grade})`,
    `- **Database Aktif**: ${report.activeProvider.toUpperCase()}`,
    `- **Ringkasan Temuan**: ${report.counts.vulnerable} Celah Terdeteksi · ${report.counts.warning} Peringatan · ${report.counts.secure} Terlindungi`,
    `- **Rincian Risiko Aktif**: ${report.counts.critical} Kritis · ${report.counts.high} Tinggi · ${report.counts.medium} Sedang · ${report.counts.low} Rendah`,
    ``,
    `## Lingkungan Server`,
    `- **Environment**: ${report.environment.nodeEnv}`,
    `- **SESSION_SECRET Persisten**: ${report.environment.sessionSecretConfigured ? "Ya" : "Tidak (acak per boot)"}`,
    `- **Trust Proxy**: ${report.environment.trustProxyEnabled ? "Aktif" : "Nonaktif"}`,
    `- **Backend Supabase Service-Role**: ${report.environment.supabaseConfigured ? "Terkonfigurasi" : "Belum"}`,
    `- **Proyek Firebase**: ${report.environment.firebaseProjectId || "-"}`,
    ``,
    `---`,
    `## Rincian Temuan & Solusi Perbaikan`,
    ``,
  ];

  report.findings.forEach((f, idx) => {
    lines.push(
      `### ${idx + 1}. [${f.severity} | ${STATUS_META[f.status].label}] ${f.title}`,
      `- **Domain**: ${f.domainLabel}`,
      `- **Lokasi**: \`${f.location}\``,
      `- **Ringkasan**: ${f.summary}`,
      `- **Analisis Mendalam**: ${f.detailAnalysis}`,
      `- **Dampak Risiko**: ${f.riskImpact}`,
      `- **Bukti Kondisi**: \`${f.evidence}\``,
      ``,
      `**Langkah Solusi Tepat:**`,
      ...f.remediationSteps.map((s, sIdx) => `${sIdx + 1}. ${s}`),
      f.snippetCode
        ? `\n**${f.snippetLabel || "Contoh Konfigurasi"}:**\n\`\`\`\n${f.snippetCode}\n\`\`\``
        : "",
      ``
    );
  });

  return lines.filter((l) => l !== undefined).join("\n");
}

interface DeveloperSecurityAuditPanelProps {
  onNotify: (type: "success" | "error", text: string) => void;
  onQuickAction: (action: SecurityAuditQuickAction) => void;
  onIssueCountChange?: (issueCount: number) => void;
}

export function DeveloperSecurityAuditPanel({
  onNotify,
  onQuickAction,
  onIssueCountChange,
}: DeveloperSecurityAuditPanelProps) {
  const { activeProvider } = useDatabase();
  const { authConfig, idleTimeoutSeconds } = useAuth();
  const { config: licenseConfig } = useLicense();

  const [report, setReport] = useState<SecurityAuditReport | null>(null);
  const [isScanning, setIsScanning] = useState(true);
  const [serverOfflineNotice, setServerOfflineNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<SecurityFindingStatus | "ALL">("ALL");
  const [severityFilter, setSeverityFilter] = useState<SecuritySeverity | "ALL">("ALL");
  const [domainFilter, setDomainFilter] = useState<SecurityDomain | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const buildFallbackReport = useCallback((): SecurityAuditReport => {
    const activeAccounts = authConfig.accounts.filter((a) => a.isActive);
    const fallbackFindings: SecurityAuditFinding[] = [];

    if (!authConfig.enabled || activeAccounts.length === 0) {
      fallbackFindings.push({
        id: "auth-app-login",
        title: "Sistem Login Aplikasi Belum Diaktifkan",
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "CRITICAL",
        status: "VULNERABLE",
        location: "Pengaturan -> Keamanan & Akun",
        summary: "Aplikasi terbuka tanpa login sehingga data dapat diakses langsung.",
        detailAnalysis:
          "Server audit sedang tidak terjangkau; pemeriksaan cepat klien mendeteksi login aplikasi belum diaktifkan.",
        riskImpact: "Kebocoran data faktur dan konsumen.",
        evidence: `enabled=${authConfig.enabled}, activeAccounts=${activeAccounts.length}`,
        remediationSteps: [
          "Aktifkan wajib login dan buat akun Superuser di Pengaturan -> Keamanan & Akun.",
        ],
        quickAction: "app-security",
        quickActionLabel: "Buka Pengaturan Keamanan",
      });
    }

    if (!licenseConfig.customPinHash) {
      fallbackFindings.push({
        id: "auth-dev-pin-default",
        title: "PIN Mode Developer Masih Menggunakan PIN Bawaan Sistem",
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "CRITICAL",
        status: "VULNERABLE",
        location: "Konsol Developer -> Kontak & Keamanan",
        summary: "PIN kustom belum disetel.",
        detailAnalysis:
          "PIN default masih berlaku untuk membuka Konsol Developer. Segera ganti dengan PIN pribadi yang kuat.",
        riskImpact: "Akses tidak sah ke Konsol Developer.",
        evidence: "customPinHash=null",
        remediationSteps: ["Ganti PIN Developer pada tab Kontak & Keamanan."],
        quickAction: "dev-pin",
        quickActionLabel: "Ubah PIN Developer Sekarang",
      });
    }

    if (authConfig.enabled && idleTimeoutSeconds <= 0) {
      fallbackFindings.push({
        id: "auth-idle-timeout",
        title: "Kunci Otomatis Saat Menganggur (Idle Timeout) Nonaktif",
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "HIGH",
        status: "VULNERABLE",
        location: "Pengaturan -> Keamanan & Akun",
        summary: "Sesi login tidak terkunci otomatis saat perangkat ditinggalkan.",
        detailAnalysis: "Atur durasi timeout agar sesi terkunci otomatis saat tidak aktif.",
        riskImpact: "Penyalahgunaan sesi aktif pada perangkat bersama.",
        evidence: "idleTimeoutSeconds=0",
        remediationSteps: ["Atur timeout menganggur di Pengaturan -> Keamanan & Akun."],
        quickAction: "app-security",
        quickActionLabel: "Atur Idle Timeout",
      });
    }

    if (activeProvider === "firebase") {
      fallbackFindings.push({
        id: "db-firestore-open-rules",
        title: "Database Aktif Menggunakan Firebase Client SDK",
        domain: "DATABASE",
        domainLabel: "Database & Aturan",
        severity: "CRITICAL",
        status: "VULNERABLE",
        location: "firestore.rules",
        summary:
          "Firestore dibaca langsung dari browser dengan aturan akses terbuka karena memakai sistem akun kustom.",
        detailAnalysis:
          "Gunakan backend Supabase Mode dengan SERVICE_ROLE_KEY atau integrasikan Firebase Authentication untuk mengunci firestore.rules.",
        riskImpact: "Pembacaan/perubahan langsung ke Firestore melewati UI.",
        evidence: `activeProvider=${activeProvider}`,
        remediationSteps: [
          "Pertimbangkan migrasi ke Supabase Mode di Manajemen Database, atau tambahkan Firebase Auth pada firestore.rules.",
        ],
        quickAction: "database-settings",
        quickActionLabel: "Buka Manajemen Database",
      });
    }

    const base: SecurityAuditReport = {
      scannedAt: new Date().toISOString(),
      overallScore: 50,
      grade: "D",
      activeProvider,
      environment: {
        nodeEnv: "client-fallback",
        sessionSecretConfigured: false,
        trustProxyEnabled: false,
        supabaseConfigured: false,
        supabasePgConfigured: false,
        firebaseProjectId: "-",
      },
      counts: {
        total: 0,
        vulnerable: 0,
        warning: 0,
        secure: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
      },
      findings: [],
    };
    return recalculateReportSummary(base, [
      ...fallbackFindings,
      ...runClientRuntimeSecurityChecks(),
    ]);
  }, [activeProvider, authConfig.accounts, authConfig.enabled, idleTimeoutSeconds, licenseConfig.customPinHash]);

  const runScan = useCallback(async () => {
    setIsScanning(true);
    setServerOfflineNotice(null);
    const clientFindings = runClientRuntimeSecurityChecks();
    try {
      const res = await apiFetch("/api/developer/security-audit", {
        preferDeveloperToken: true,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        report?: SecurityAuditReport;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.report) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      const combined = recalculateReportSummary(json.report, [
        ...json.report.findings,
        ...clientFindings,
      ]);
      setReport(combined);
      onIssueCountChange?.(combined.counts.vulnerable + combined.counts.warning);
      setSelectedId((prev) =>
        prev && combined.findings.some((f) => f.id === prev)
          ? prev
          : combined.findings[0]?.id || null
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Server audit tidak terjangkau.";
      setServerOfflineNotice(
        `Pemindaian server penuh tidak tersedia (${msg}). Menampilkan hasil pemindaian konteks klien.`
      );
      const fallback = buildFallbackReport();
      setReport(fallback);
      onIssueCountChange?.(fallback.counts.vulnerable + fallback.counts.warning);
      setSelectedId((prev) =>
        prev && fallback.findings.some((f) => f.id === prev)
          ? prev
          : fallback.findings[0]?.id || null
      );
    } finally {
      setIsScanning(false);
    }
  }, [buildFallbackReport, onIssueCountChange]);

  useEffect(() => {
    void runScan();
  }, [runScan]);

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (statusFilter !== "ALL" && f.status !== statusFilter) return false;
      if (severityFilter !== "ALL" && f.severity !== severityFilter) return false;
      if (domainFilter !== "ALL" && f.domain !== domainFilter) return false;
      if (q) {
        const hay = `${f.title} ${f.summary} ${f.detailAnalysis} ${f.location} ${f.domainLabel} ${f.evidence}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [domainFilter, report, searchQuery, severityFilter, statusFilter]);

  const selectedFinding = useMemo(() => {
    if (filteredFindings.length === 0) return null;
    return (
      filteredFindings.find((f) => f.id === selectedId) || filteredFindings[0]
    );
  }, [filteredFindings, selectedId]);

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
      onNotify("success", `${label} berhasil disalin ke clipboard.`);
    } catch {
      onNotify("error", `Gagal menyalin ${label}.`);
    }
  };

  const handleDownloadMarkdown = () => {
    if (!report) return;
    const md = buildMarkdownAuditReport(report);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlobAndMeasure(blob, `audit-keamanan-af-faktur-${stamp}.md`);
    onNotify("success", "Laporan audit keamanan (.md) berhasil diunduh.");
  };

  const scoreTone = !report
    ? "text-slate-300 border-slate-700 bg-slate-900"
    : report.overallScore >= 85
    ? "text-emerald-300 border-emerald-500/40 bg-emerald-950/50"
    : report.overallScore >= 65
    ? "text-amber-300 border-amber-500/40 bg-amber-950/40"
    : "text-rose-300 border-rose-500/40 bg-rose-950/50";

  const scoreVerdict = !report
    ? "Memindai..."
    : report.overallScore >= 85
    ? "Postur Keamanan Kuat"
    : report.overallScore >= 65
    ? "Cukup Baik — Perlu Pengetatan"
    : report.overallScore >= 45
    ? "Waspada — Terdapat Celah Penting"
    : "Kritis — Perlu Perbaikan Segera";

  return (
    <div className="space-y-4">
      {/* Top Hero / Score & Live Telemetry Strip */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <div
              className={`w-20 h-20 rounded-2xl border-2 flex flex-col items-center justify-center shrink-0 ${scoreTone}`}
            >
              <span className="text-2xl font-black leading-none tabular-nums">
                {report ? report.overallScore : "--"}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 mt-1">
                Grade {report ? report.grade : "-"}
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-white">
                  Audit Keamanan Menyeluruh & Solusi Perbaikan
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border ${scoreTone}`}
                >
                  {scoreVerdict}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                Memindai lapisan otentikasi, PIN Developer, aturan akses database, API proxy, header HTTP, penyimpanan browser, sanitasi input/file Excel, hingga kerentanan paket secara langsung.
              </p>
              {report && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-400">
                  <span>
                    Dipindai:{" "}
                    <strong className="text-slate-200">
                      {formatIndonesianDateTime(report.scannedAt)}
                    </strong>
                  </span>
                  <span>
                    Database:{" "}
                    <strong className="text-indigo-300 uppercase">
                      {report.activeProvider}
                    </strong>
                  </span>
                  <span>
                    SESSION_SECRET:{" "}
                    <strong
                      className={
                        report.environment.sessionSecretConfigured
                          ? "text-emerald-300"
                          : "text-amber-300"
                      }
                    >
                      {report.environment.sessionSecretConfigured
                        ? "Terkonfigurasi"
                        : "Acak Per-Boot"}
                    </strong>
                  </span>
                  <span>
                    Trust Proxy:{" "}
                    <strong className="text-slate-200">
                      {report.environment.trustProxyEnabled ? "Aktif" : "Mati"}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runScan()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={14} className={isScanning ? "animate-spin" : ""} />
              <span>{isScanning ? "Memindai..." : "Pindai Ulang Keamanan"}</span>
            </button>
            <button
              type="button"
              disabled={!report}
              onClick={() =>
                report &&
                void handleCopy(
                  buildMarkdownAuditReport(report),
                  "full-md",
                  "Laporan audit keamanan lengkap"
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 disabled:opacity-40"
            >
              {copiedKey === "full-md" ? (
                <Check size={14} className="text-emerald-400" />
              ) : (
                <ClipboardCopy size={14} />
              )}
              <span>Salin Semua (.md)</span>
            </button>
            <button
              type="button"
              disabled={!report}
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 disabled:opacity-40"
            >
              <Download size={14} />
              <span>Unduh Laporan</span>
            </button>
          </div>
        </div>

        {serverOfflineNotice && (
          <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3.5 py-2 text-xs text-amber-200 flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0 text-amber-400" />
            <span>{serverOfflineNotice}</span>
          </div>
        )}
      </div>

      {/* Quick KPI / Filter Strip */}
      {report && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setStatusFilter("VULNERABLE");
              setSeverityFilter("ALL");
            }}
            className={`text-left rounded-xl border p-3 transition-colors ${
              statusFilter === "VULNERABLE"
                ? "border-rose-500 bg-rose-950/60"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
              <ShieldAlert size={12} /> Celah Terdeteksi
            </span>
            <span className="block text-xl font-black text-white mt-1 tabular-nums">
              {report.counts.vulnerable}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("WARNING");
              setSeverityFilter("ALL");
            }}
            className={`text-left rounded-xl border p-3 transition-colors ${
              statusFilter === "WARNING"
                ? "border-amber-500 bg-amber-950/50"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
              <AlertTriangle size={12} /> Peringatan
            </span>
            <span className="block text-xl font-black text-white mt-1 tabular-nums">
              {report.counts.warning}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("SECURE");
              setSeverityFilter("ALL");
            }}
            className={`text-left rounded-xl border p-3 transition-colors ${
              statusFilter === "SECURE"
                ? "border-emerald-500 bg-emerald-950/50"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
              <ShieldCheck size={12} /> Terlindungi
            </span>
            <span className="block text-xl font-black text-white mt-1 tabular-nums">
              {report.counts.secure}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("ALL");
              setSeverityFilter("CRITICAL");
            }}
            className={`text-left rounded-xl border p-3 transition-colors ${
              severityFilter === "CRITICAL"
                ? "border-rose-500 bg-rose-950/60"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
              Risiko Kritis
            </span>
            <span className="block text-xl font-black text-rose-200 mt-1 tabular-nums">
              {report.counts.critical}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("ALL");
              setSeverityFilter("HIGH");
            }}
            className={`text-left rounded-xl border p-3 transition-colors ${
              severityFilter === "HIGH"
                ? "border-orange-500 bg-orange-950/50"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-orange-300">
              Risiko Tinggi
            </span>
            <span className="block text-xl font-black text-orange-200 mt-1 tabular-nums">
              {report.counts.high}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("ALL");
              setSeverityFilter("ALL");
              setDomainFilter("ALL");
              setSearchQuery("");
            }}
            className="text-left rounded-xl border border-slate-800 bg-slate-950/60 hover:border-slate-700 p-3 transition-colors"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Pemeriksaan
            </span>
            <span className="block text-xl font-black text-indigo-300 mt-1 tabular-nums">
              {report.counts.total}
            </span>
          </button>
        </div>
      )}

      {/* Search & Domain Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3 flex flex-col md:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari celah keamanan, nama berkas, solusi, atau istilah..."
            className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as SecurityFindingStatus | "ALL")
          }
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
        >
          <option value="ALL">Semua Status</option>
          <option value="VULNERABLE">Hanya Celah Terdeteksi</option>
          <option value="WARNING">Hanya Peringatan</option>
          <option value="SECURE">Hanya Terlindungi</option>
        </select>
        <select
          value={severityFilter}
          onChange={(e) =>
            setSeverityFilter(e.target.value as SecuritySeverity | "ALL")
          }
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
        >
          <option value="ALL">Semua Tingkat Risiko</option>
          <option value="CRITICAL">Kritis</option>
          <option value="HIGH">Tinggi</option>
          <option value="MEDIUM">Sedang</option>
          <option value="LOW">Rendah</option>
          <option value="INFO">Info / Aman</option>
        </select>
        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value as SecurityDomain | "ALL")}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
        >
          <option value="ALL">Semua Lapisan Domain</option>
          {(Object.keys(DOMAIN_META) as SecurityDomain[]).map((dom) => (
            <option key={dom} value={dom}>
              {DOMAIN_META[dom].label}
            </option>
          ))}
        </select>
      </div>

      {/* Master-Detail Audit Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          {filteredFindings.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-8 text-center text-xs text-slate-400">
              Tidak ada temuan keamanan yang cocok dengan filter pencarian saat ini.
            </div>
          ) : (
            filteredFindings.map((item) => {
              const sev = SEVERITY_STYLE[item.severity];
              const st = STATUS_META[item.status];
              const StIcon = st.icon;
              const DomIcon = DOMAIN_META[item.domain]?.icon || Lock;
              const active = selectedFinding?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left rounded-xl border border-l-4 p-3.5 transition-all ${
                    sev.borderCls
                  } ${
                    active
                      ? "border-indigo-500/80 bg-slate-900 shadow-lg shadow-indigo-950/30"
                      : "border-slate-800 bg-slate-950/60 hover:bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${st.cls}`}
                    >
                      <StIcon size={11} />
                      <span>{st.label}</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${sev.badgeCls}`}
                    >
                      {sev.label}
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-white leading-snug">
                    {item.title}
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    {item.summary}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1 text-slate-300 font-semibold">
                      <DomIcon size={11} className="text-indigo-400" />
                      {item.domainLabel}
                    </span>
                    <span className="truncate max-w-[52%] font-mono">{item.location}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detailed Inspection & Remediation Guide */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5 space-y-4">
          {!selectedFinding ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Pilih salah satu temuan di daftar sebelah kiri untuk melihat analisis celah dan langkah perbaikan lengkapnya.
            </div>
          ) : (
            (() => {
              const sev = SEVERITY_STYLE[selectedFinding.severity];
              const st = STATUS_META[selectedFinding.status];
              const StIcon = st.icon;
              const DomIcon = DOMAIN_META[selectedFinding.domain]?.icon || Lock;
              return (
                <>
                  {/* Finding Header */}
                  <div className="border-b border-slate-800 pb-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${st.cls}`}
                        >
                          <StIcon size={13} />
                          <span>{st.label}</span>
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black border ${sev.badgeCls}`}
                        >
                          Risiko {sev.label}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-900 border border-slate-800 text-slate-300">
                          <DomIcon size={12} className="text-indigo-400" />
                          {selectedFinding.domainLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            [
                              `[${selectedFinding.severity}] ${selectedFinding.title}`,
                              `Lokasi: ${selectedFinding.location}`,
                              `Ringkasan: ${selectedFinding.summary}`,
                              `Analisis: ${selectedFinding.detailAnalysis}`,
                              `Dampak: ${selectedFinding.riskImpact}`,
                              `Bukti: ${selectedFinding.evidence}`,
                              ``,
                              `Solusi Perbaikan:`,
                              ...selectedFinding.remediationSteps.map(
                                (s, idx) => `${idx + 1}. ${s}`
                              ),
                              selectedFinding.snippetCode
                                ? `\n${selectedFinding.snippetLabel || "Kode/Konfigurasi"}:\n${selectedFinding.snippetCode}`
                                : "",
                            ]
                              .filter(Boolean)
                              .join("\n"),
                            `finding-${selectedFinding.id}`,
                            "Detail temuan & solusi"
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200"
                      >
                        {copiedKey === `finding-${selectedFinding.id}` ? (
                          <Check size={12} className="text-emerald-400" />
                        ) : (
                          <ClipboardCopy size={12} />
                        )}
                        <span>Salin Temuan</span>
                      </button>
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-white">
                      {selectedFinding.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <HardDrive size={13} className="text-indigo-400 shrink-0" />
                      <span>Lokasi Komponen:</span>
                      <code className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-200 font-mono text-[11px]">
                        {selectedFinding.location}
                      </code>
                    </div>
                  </div>

                  {/* Summary & Deep Analysis */}
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5 mb-1.5">
                        <Info size={13} className="text-sky-400" />
                        <span>Analisis Celah Keamanan Secara Menyeluruh</span>
                      </h4>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {selectedFinding.detailAnalysis}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 p-3.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5 mb-1.5">
                          <FileWarning size={13} />
                          <span>Dampak Risiko</span>
                        </h4>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {selectedFinding.riskImpact}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5 mb-1.5">
                          <Terminal size={13} className="text-amber-400" />
                          <span>Kondisi / Bukti Terdeteksi</span>
                        </h4>
                        <p className="text-[11px] font-mono text-amber-200 break-all leading-relaxed">
                          {selectedFinding.evidence}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Remediation Steps */}
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                      <Wrench size={14} />
                      <span>Solusi Tepat & Langkah Penanggulangan</span>
                    </h4>
                    <ol className="space-y-2">
                      {selectedFinding.remediationSteps.map((step, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-xs text-slate-100 leading-relaxed"
                        >
                          <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Optional Code/Config Snippet */}
                  {selectedFinding.snippetCode && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
                      <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-900/90">
                        <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                          <Code2 size={13} className="text-indigo-400" />
                          {selectedFinding.snippetLabel || "Contoh Konfigurasi Rekomendasi"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              selectedFinding.snippetCode!,
                              `snip-${selectedFinding.id}`,
                              "Skrip perbaikan"
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-200"
                        >
                          {copiedKey === `snip-${selectedFinding.id}` ? (
                            <CheckCircle2 size={11} className="text-emerald-400" />
                          ) : (
                            <ClipboardCopy size={11} />
                          )}
                          <span>Salin Skrip</span>
                        </button>
                      </div>
                      <pre className="p-3.5 text-[11px] font-mono text-indigo-100 overflow-x-auto leading-relaxed">
                        {selectedFinding.snippetCode}
                      </pre>
                    </div>
                  )}

                  {/* Quick Action Button */}
                  {selectedFinding.quickAction &&
                    selectedFinding.quickAction !== "none" &&
                    selectedFinding.quickActionLabel && (
                      <div className="pt-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => onQuickAction(selectedFinding.quickAction!)}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white shadow-sm transition-colors"
                        >
                          <span>{selectedFinding.quickActionLabel}</span>
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    )}
                </>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
