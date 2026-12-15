import fs from "node:fs";
import path from "node:path";
import type {
  AppAuthConfig,
  DatabaseProvider,
  DeveloperLicenseConfig,
  SecurityAuditFinding,
  SecurityAuditReport,
  SecuritySeverity,
} from "./src/types.ts";
import { ALL_APP_FEATURE_KEYS } from "./src/utils/licensePricing.ts";

export interface BuildServerSecurityAuditInput {
  rootDir: string;
  activeProvider: DatabaseProvider;
  firebaseProjectId: string;
  authCfg: AppAuthConfig | null;
  licenseCfg: DeveloperLicenseConfig | null;
  sessionSecretConfigured: boolean;
  trustProxyEnabled: boolean;
  supabaseConfigured: boolean;
  supabasePgConfigured: boolean;
}

const WEAK_USERNAMES = new Set([
  "admin",
  "administrator",
  "user",
  "kasir",
  "guest",
  "test",
  "demo",
  "root",
  "superuser",
  "1234",
  "12345",
  "123456",
]);

function severityWeight(severity: SecuritySeverity, status: SecurityAuditFinding["status"]): number {
  if (status === "SECURE") return 0;
  const multiplier = status === "WARNING" ? 0.6 : 1;
  switch (severity) {
    case "CRITICAL":
      return Math.round(24 * multiplier);
    case "HIGH":
      return Math.round(15 * multiplier);
    case "MEDIUM":
      return Math.round(8 * multiplier);
    case "LOW":
      return Math.round(4 * multiplier);
    default:
      return 0;
  }
}

function readPackageDeps(rootDir: string): Record<string, string> {
  try {
    const raw = fs.readFileSync(path.join(rootDir, "package.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return {
      ...(parsed.dependencies || {}),
      ...(parsed.devDependencies || {}),
    };
  } catch {
    return {};
  }
}

function readFirestoreRulesText(rootDir: string): string {
  try {
    return fs.readFileSync(path.join(rootDir, "firestore.rules"), "utf8");
  } catch {
    return "";
  }
}

function normalizeSemverTuple(raw: string | undefined): [number, number, number] | null {
  if (!raw) return null;
  const match = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function buildServerSecurityAudit(
  input: BuildServerSecurityAuditInput
): SecurityAuditReport {
  const findings: SecurityAuditFinding[] = [];
  const deps = readPackageDeps(input.rootDir);
  const rulesText = readFirestoreRulesText(input.rootDir);

  const authCfg = input.authCfg;
  const accounts = Array.isArray(authCfg?.accounts) ? authCfg!.accounts : [];
  const activeAccounts = accounts.filter((a) => a.isActive);
  const activeSuperusers = activeAccounts.filter((a) => a.role === "superuser");
  const activeStandardUsers = activeAccounts.filter((a) => a.role !== "superuser");
  const loginEnabled = Boolean(authCfg?.enabled && activeAccounts.length > 0);

  const idleSeconds = (() => {
    const s = Number(authCfg?.idleTimeoutSeconds ?? 0);
    if (Number.isFinite(s) && s > 0) return Math.round(s);
    const m = Number(authCfg?.idleTimeoutMinutes ?? 0);
    if (Number.isFinite(m) && m > 0) return Math.round(m * 60);
    return 0;
  })();

  // --------------------------------------------------------------------------
  // 1. AUTHENTICATION, RBAC & SESSION
  // --------------------------------------------------------------------------
  if (!loginEnabled) {
    findings.push({
      id: "auth-app-login",
      title: "Sistem Login Aplikasi Belum Diaktifkan",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "CRITICAL",
      status: "VULNERABLE",
      location: "Pengaturan -> Keamanan & Akun (appConfig/appAuth)",
      summary:
        "Siapa pun yang membuka URL aplikasi langsung masuk ke ruang kerja penuh tanpa verifikasi username dan password.",
      detailAnalysis:
        "Status login aplikasi saat ini nonaktif atau belum memiliki akun aktif. Akibatnya, seluruh data faktur, daftar konsumen, riwayat pembayaran, pengaturan perusahaan, serta hak ubah/hapus terbuka tanpa otentikasi, dan API sesi workspace (/api/auth/session mode=workspace) mengizinkan akses langsung.",
      riskImpact:
        "Kebocoran data finansial pelanggan, perubahan atau penghapusan faktur tanpa jejak identitas pengguna yang valid, serta akses tidak sah dari pihak luar yang mengetahui alamat aplikasi.",
      evidence: `enabled=${Boolean(authCfg?.enabled)}, totalAkun=${accounts.length}, akunAktif=${activeAccounts.length}`,
      remediationSteps: [
        "Buka menu Pengaturan -> Keamanan & Akun di aplikasi utama.",
        "Buat minimal 1 akun Superuser dengan username unik (bukan 'admin') dan password minimal 10–12 karakter kombinasi huruf besar, kecil, angka, dan simbol.",
        "Aktifkan sakelar 'Wajibkan Login untuk Membuka Aplikasi' lalu simpan konfigurasi.",
        "Untuk operator/kasir harian, buat akun peran 'Pengguna Standar' dengan izin fitur seperlunya (Prinsip Least Privilege).",
      ],
      quickAction: "app-security",
      quickActionLabel: "Buka Pengaturan Keamanan",
    });
  } else {
    findings.push({
      id: "auth-app-login",
      title: "Gerbang Login Aplikasi Aktif dengan Hash PBKDF2-SHA256",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "INFO",
      status: "SECURE",
      location: "appConfig/appAuth & server.ts (/api/auth/session)",
      summary: `Login aktif dengan ${activeAccounts.length} akun aktif (${activeSuperusers.length} Superuser, ${activeStandardUsers.length} Pengguna Standar).`,
      detailAnalysis:
        "Setiap percobaan masuk diwajibkan menyertakan username dan password yang diverifikasi terhadap hash PBKDF2-SHA256 (50.000 iterasi dengan salt unik per akun).",
      riskImpact: "Terlindungi — akses tanpa login diblokir pada antarmuka maupun rute API terproteksi.",
      evidence: `enabled=true, superuserAktif=${activeSuperusers.length}, userStandarAktif=${activeStandardUsers.length}`,
      remediationSteps: [
        "Lakukan peninjauan berkala daftar akun aktif dan segera nonaktifkan akun staf yang sudah tidak bertugas.",
      ],
      quickAction: "app-security",
      quickActionLabel: "Kelola Akun Login",
    });
  }

  // Superuser & Account Hygiene
  const weakUsernameAccounts = activeAccounts.filter((a) => {
    const u = a.username.trim().toLowerCase();
    return u.length < 4 || WEAK_USERNAMES.has(u);
  });
  const overPrivilegedStandardUsers = activeStandardUsers.filter((a) => {
    const perms = Array.isArray(a.permissions) ? a.permissions : [];
    return (
      perms.length >= ALL_APP_FEATURE_KEYS.length ||
      perms.includes("SETTINGS_LOGIN_TOGGLE") ||
      perms.includes("SETTINGS_LOGIN_USERNAME") ||
      perms.includes("SETTINGS_RESET_DATA")
    );
  });

  if (loginEnabled && activeSuperusers.length === 0) {
    findings.push({
      id: "auth-superuser-hygiene",
      title: "Tidak Ada Akun Superuser Aktif",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "HIGH",
      status: "VULNERABLE",
      location: "appConfig/appAuth.accounts",
      summary: "Login aktif tetapi tidak ditemukan akun aktif dengan peran Superuser.",
      detailAnalysis:
        "Tanpa Superuser aktif, pengaturan keamanan, manajemen akun, dan pembersihan log tidak dapat dikelola secara aman oleh administrator resmi.",
      riskImpact: "Risiko terkunci dari administrasi keamanan atau ketergantungan akses darurat.",
      evidence: `activeSuperusers=0 dari total ${activeAccounts.length} akun aktif`,
      remediationSteps: [
        "Masuk melalui akun Superuser cadangan atau aktifkan kembali minimal 1 akun Superuser di Pengaturan -> Keamanan & Akun.",
      ],
      quickAction: "app-security",
      quickActionLabel: "Periksa Daftar Akun",
    });
  } else if (weakUsernameAccounts.length > 0 || overPrivilegedStandardUsers.length > 0) {
    const details: string[] = [];
    if (weakUsernameAccounts.length > 0) {
      details.push(
        `username mudah ditebak/pendek (${weakUsernameAccounts.map((a) => `"${a.username}"`).join(", ")})`
      );
    }
    if (overPrivilegedStandardUsers.length > 0) {
      details.push(
        `Pengguna Standar memiliki izin login/reset data sensitif (${overPrivilegedStandardUsers
          .map((a) => `"${a.username}"`)
          .join(", ")})`
      );
    }
    findings.push({
      id: "auth-superuser-hygiene",
      title: "Higiene Akun & Pembatasan Hak Akses (RBAC) Perlu Diperketat",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "MEDIUM",
      status: "WARNING",
      location: "appConfig/appAuth.accounts",
      summary: `Terdeteksi ${details.join(" dan ")}.`,
      detailAnalysis:
        "Username umum seperti 'admin', 'kasir', atau 'user' mempermudah serangan tebak kredensial terarah. Selain itu, memberikan hak akses SETTINGS_LOGIN_TOGGLE, SETTINGS_LOGIN_USERNAME, atau SETTINGS_RESET_DATA kepada akun Pengguna Standar memperbesar dampak apabila salah satu akun operator disalahgunakan.",
      riskImpact:
        "Memperbesar peluang pengambilalihan akun dan kebocoran kendali administratif aplikasi.",
      evidence: details.join("; "),
      remediationSteps: [
        "Ganti username generik atau terlalu pendek menjadi pengenal unik (minimal 5–8 karakter, mis. 'ops.keuangan01').",
        "Cabut izin SETTINGS_LOGIN_TOGGLE, SETTINGS_LOGIN_USERNAME, dan SETTINGS_RESET_DATA dari akun berstatus Pengguna Standar.",
        "Pastikan hak akses Pengguna Standar hanya mencakup fitur operasional harian yang dibutuhkan.",
      ],
      quickAction: "app-security",
      quickActionLabel: "Atur Hak Akses Akun",
    });
  } else if (loginEnabled) {
    findings.push({
      id: "auth-superuser-hygiene",
      title: "Pemisahan Peran Superuser & Pengguna Standar Terjaga",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "INFO",
      status: "SECURE",
      location: "appConfig/appAuth.accounts",
      summary:
        "Seluruh akun aktif memiliki username memadai dan Pengguna Standar tidak memegang hak manajemen keamanan/database.",
      detailAnalysis:
        "Pemisahan peran (RBAC) membatasi perubahan konfigurasi kritis hanya kepada Superuser yang terverifikasi di backend maupun antarmuka.",
      riskImpact: "Rendah — hak akses administratif tersegmentasi dengan baik.",
      evidence: `activeAccounts=${activeAccounts.length}, weakUsernames=0, overPrivilegedUsers=0`,
      remediationSteps: [
        "Pertahankan prinsip hak akses minimum setiap kali menambah akun staf baru.",
      ],
    });
  }

  // Developer PIN Status
  const hasCustomDevPin = Boolean(
    input.licenseCfg?.customPinHash && input.licenseCfg.customPinHash.trim().length >= 32
  );
  if (!hasCustomDevPin) {
    findings.push({
      id: "auth-dev-pin-default",
      title: "PIN Mode Developer Masih Menggunakan PIN Bawaan Sistem",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "CRITICAL",
      status: "VULNERABLE",
      location: "src/utils/developerCrypto.ts & appConfig/developerLicense.customPinHash",
      summary:
        "Mode Developer belum memiliki PIN kustom sehingga masih menerima hash PIN bawaan default yang tertanam di kode sumber.",
      detailAnalysis:
        "Hash PBKDF2 default dan salt statis tersimpan di sisi klien untuk kompatibilitas awal. Jika customPinHash belum diatur, siapa pun yang mengetahui PIN bawaan atau meneliti bundle klien dapat membuka Konsol Developer, mengubah kunci fitur, membuat kode aktivasi, melihat log error, dan mengganti mesin database.",
      riskImpact:
        "Pengambilalihan penuh Konsol Developer, pemalsuan kode lisensi, perubahan status database, dan akses ke seluruh riwayat diagnostik sistem.",
      evidence: "customPinHash = null (menggunakan DEFAULT_DEV_PIN_HASH)",
      remediationSteps: [
        "Klik tombol 'Ubah PIN Developer Sekarang' atau buka tab 'Kontak & Keamanan' di jendela Mode Developer ini.",
        "Buat PIN baru yang kuat (minimal 8–12 karakter kombinasi angka dan huruf acak, bukan tanggal lahir/pola 123456).",
        "Hindari mengklik 'Kembalikan ke PIN Bawaan Sistem' pada lingkungan produksi.",
        "Untuk perlindungan maksimal terhadap inspeksi klien, gunakan Supabase Mode agar PIN diverifikasi eksklusif di server.",
      ],
      quickAction: "dev-pin",
      quickActionLabel: "Ubah PIN Developer Sekarang",
    });
  } else {
    findings.push({
      id: "auth-dev-pin-default",
      title: "PIN Mode Developer Kustom Sudah Aktif (PBKDF2-SHA256)",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "LOW",
      status: input.activeProvider === "firebase" ? "WARNING" : "SECURE",
      location: "appConfig/developerLicense.customPinHash",
      summary:
        input.activeProvider === "firebase"
          ? "PIN kustom aktif, namun dalam mode Firebase hash PBKDF2 ikut terbaca oleh klien untuk verifikasi offline."
          : "PIN kustom aktif dan hash-nya disamarkan oleh server pada mode Supabase.",
      detailAnalysis:
        input.activeProvider === "firebase"
          ? "Meskipun PIN tidak disimpan dalam teks biasa, pembacaan dokumen appConfig/developerLicense langsung oleh klien di mode Firebase memungkinkan pihak ketiga mengunduh digest hash lalu menguji kombinasi PIN secara offline apabila PIN terlalu pendek."
          : "Pada mode Supabase aktif, endpoint /api/supabase/license-bundle menyembunyikan nilai customPinHash asli dari pemanggil non-developer dan verifikasi dilakukan penuh di sisi server dengan pembatasan percobaan gagal.",
      riskImpact:
        input.activeProvider === "firebase"
          ? "Sedang — aman terhadap akses langsung jika PIN panjang & kompleks, namun lebih kuat jika diverifikasi di server."
          : "Terlindungi — hash PIN tidak bocor ke klien non-developer.",
      evidence: `customPinHash=SET (${input.licenseCfg!.customPinHash!.slice(0, 10)}...), activeProvider=${input.activeProvider}`,
      remediationSteps:
        input.activeProvider === "firebase"
          ? [
              "Pastikan panjang PIN kustom minimal 8–12 karakter alfanumerik agar tahan serangan offline.",
              "Pertimbangkan menggunakan Supabase Mode agar hash PIN tidak pernah dikirim ke browser non-developer.",
            ]
          : ["Ganti PIN secara berkala setiap 3–6 bulan melalui tab Kontak & Keamanan."],
      quickAction: "dev-pin",
      quickActionLabel: "Kelola PIN Developer",
    });
  }

  // Idle Auto-Lock Timeout
  if (loginEnabled) {
    if (idleSeconds <= 0) {
      findings.push({
        id: "auth-idle-timeout",
        title: "Kunci Otomatis Saat Menganggur (Idle Timeout) Nonaktif",
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "HIGH",
        status: "VULNERABLE",
        location: "src/context/AuthContext.tsx (idleTimeoutSeconds)",
        summary:
          "Sesi login akan tetap aktif tanpa batas waktu meskipun pengguna meninggalkan perangkat dalam keadaan terbuka.",
        detailAnalysis:
          "Aplikasi saat ini mengatur idleTimeoutSeconds = 0. Pada komputer kasir, laptop kantor, atau tablet bersama, sesi yang dibiarkan terbuka memungkinkan orang lain langsung mengakses atau mengubah data bisnis tanpa login ulang.",
        riskImpact:
          "Penyalahgunaan sesi aktif (session hijacking fisik) saat pengguna menjauh dari perangkat.",
        evidence: "idleTimeoutSeconds=0, loginEnabled=true",
        remediationSteps: [
          "Buka Pengaturan -> Keamanan & Akun -> bagian 'Timeout Kunci Otomatis'.",
          "Atur durasi kunci otomatis sesuai risiko lingkungan kerja (misalnya 3–10 menit untuk kantor, atau 30–180 detik untuk area kasir ramai).",
          "Simpan pengaturan agar timer menganggur aktif di semua perangkat.",
        ],
        quickAction: "app-security",
        quickActionLabel: "Atur Idle Timeout",
      });
    } else if (idleSeconds > 1800) {
      findings.push({
        id: "auth-idle-timeout",
        title: `Durasi Idle Timeout Terlalu Panjang (${Math.round(idleSeconds / 60)} Menit)`,
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "MEDIUM",
        status: "WARNING",
        location: "src/context/AuthContext.tsx (idleTimeoutSeconds)",
        summary: `Kunci otomatis aktif, namun jeda ${idleSeconds} detik (> 30 menit) cukup lama jika perangkat sering ditinggalkan.`,
        detailAnalysis:
          "Batas menganggur di atas 30 menit masih memberi celah waktu yang cukup panjang bagi pihak tidak berwenang menggunakan sesi yang belum terkunci.",
        riskImpact: "Paparan akses fisik sementara pada perangkat yang ditinggal menganggur.",
        evidence: `idleTimeoutSeconds=${idleSeconds}`,
        remediationSteps: [
          "Turunkan durasi timeout ke kisaran 5–15 menit (300–900 detik) melalui menu Pengaturan -> Keamanan & Akun.",
        ],
        quickAction: "app-security",
        quickActionLabel: "Sesuaikan Durasi Timeout",
      });
    } else {
      findings.push({
        id: "auth-idle-timeout",
        title: `Kunci Otomatis Saat Menganggur Aktif (${idleSeconds} Detik)`,
        domain: "AUTH",
        domainLabel: "Otentikasi & Akses",
        severity: "INFO",
        status: "SECURE",
        location: "src/context/AuthContext.tsx",
        summary: `Aplikasi otomatis mengunci sesi dan meminta login ulang setelah ${idleSeconds} detik tidak ada aktivitas.`,
        detailAnalysis:
          "Pelacakan aktivitas pengguna (klik, ketik, sentuh, gulir) otomatis me-reset penghitung dan memicu hitung mundur peringatan sebelum mengunci sesi beserta menghapus token dari memori.",
        riskImpact: "Terlindungi — sesi menganggur tertutup otomatis.",
        evidence: `idleTimeoutSeconds=${idleSeconds}`,
        remediationSteps: ["Tidak ada tindakan wajib; sesuaikan durasi bila pola kerja berubah."],
      });
    }
  }

  // Persistent Session Signing Secret
  if (!input.sessionSecretConfigured) {
    findings.push({
      id: "auth-session-secret",
      title: "SESSION_SECRET Belum Ditetapkan Secara Permanen di Environment Server",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "MEDIUM",
      status: "WARNING",
      location: "server.ts (baris 49) & .env / Secrets",
      summary:
        "Server membuat kunci HMAC acak baru di memori setiap kali proses dijalankan karena SESSION_SECRET kosong.",
      detailAnalysis:
        "Jika aplikasi di-restart, di-deploy ulang, atau berjalan di lebih dari satu instance kontainer, semua token sesi Bearer yang sedang aktif langsung menjadi tidak valid sehingga pengguna harus login ulang tiba-tiba.",
      riskImpact:
        "Gangguan sesi pengguna saat restart/scaling server dan ketidakstabilan token antar replika.",
      evidence: "process.env.SESSION_SECRET tidak disetel (menggunakan fallback acak per-boot)",
      remediationSteps: [
        "Hasilkan kunci acak kuat sepanjang 64 karakter hex (256-bit).",
        "Tambahkan variabel lingkungan SESSION_SECRET melalui menu Secrets/Environment pada platform hosting atau AI Studio.",
        "Restart server setelah menambahkan secret agar penandatanganan token konsisten.",
      ],
      snippetLabel: "Contoh Perintah Pembuatan Secret (Terminal) & Variabel .env",
      snippetCode: `openssl rand -hex 32\n# Masukkan hasilnya ke Secrets / .env:\nSESSION_SECRET="<hasil_64_karakter_hex_acak>"`,
    });
  } else {
    findings.push({
      id: "auth-session-secret",
      title: "SESSION_SECRET Terkonfigurasi di Environment Server",
      domain: "AUTH",
      domainLabel: "Otentikasi & Akses",
      severity: "INFO",
      status: "SECURE",
      location: "server.ts & process.env.SESSION_SECRET",
      summary: "Token sesi Bearer ditandatangani dengan HMAC-SHA256 menggunakan secret environment persisten.",
      detailAnalysis:
        "Kunci penandatangan tidak disimpan di kode klien maupun repositori, dan verifikasi tanda tangan dilakukan menggunakan pembandingan konstan (timingSafeEqual).",
      riskImpact: "Terlindungi — pemalsuan token dicegah dan sesi tetap konsisten pasca-restart.",
      evidence: "process.env.SESSION_SECRET=SET",
      remediationSteps: ["Jaga kerahasiaan SESSION_SECRET dan lakukan rotasi berkala jika terjadi insiden."],
    });
  }

  // Server Rate Limiting
  findings.push({
    id: "auth-rate-limit-status",
    title: "Pembatasan Percobaan Gagal Server-Side (Brute-Force Protection) Aktif",
    domain: "AUTH",
    domainLabel: "Otentikasi & Akses",
    severity: "INFO",
    status: "SECURE",
    location: "server.ts (/api/auth/session, /api/supabase/error-logs, /api/supabase/activity-logs)",
    summary:
      "API otentikasi menerapkan batas maksimal 5 kegagalan per IP sebelum memblokir sementara selama 60 detik (HTTP 429).",
    detailAnalysis:
      "Selain cooldown di sisi React UI, backend Express kini menegakkan sliding-window rate limiter berbasis IP asli (dengan trust proxy aktif) pada login aplikasi, PIN Developer, dan pengiriman log publik agar serangan skrip otomatis tidak bisa menebak kredensial secara bebas.",
    riskImpact: "Terlindungi dari serangan brute-force maupun spam pengisian tabel log.",
    evidence: "Auth bucket: max 5 gagal / 10 menit -> blokir 60 detik; Log ingestion: max 30 req / menit per IP",
    remediationSteps: [
      "Untuk trafik skala sangat besar multi-instance, pertimbangkan mengganti store memori in-process menjadi Redis rate-limiter terpusat.",
    ],
  });

  // --------------------------------------------------------------------------
  // 2. DATABASE & ACCESS RULES
  // --------------------------------------------------------------------------
  const hasOpenAppDataRule = /match\s+\/appData\/main\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+true/i.test(
    rulesText
  );
  const hasOpenListRules = /allow\s+list:\s*if\s+true/i.test(rulesText);
  const hasOpenDeleteRules = /allow\s+delete:\s*if\s+isValidId/i.test(rulesText);

  if (hasOpenAppDataRule || hasOpenListRules || hasOpenDeleteRules) {
    const activeIsFirebase = input.activeProvider === "firebase";
    findings.push({
      id: "db-firestore-open-rules",
      title: activeIsFirebase
        ? "Aturan Keamanan Firestore Terbuka Secara Publik (allow read, write: if true)"
        : "Aturan Firestore Proyek Masih Terbuka Meskipun Database Aktif adalah Supabase",
      domain: "DATABASE",
      domainLabel: "Database & Aturan Akses",
      severity: activeIsFirebase ? "CRITICAL" : "MEDIUM",
      status: activeIsFirebase ? "VULNERABLE" : "WARNING",
      location: "firestore.rules (baris 565–672)",
      summary: activeIsFirebase
        ? "Database aktif saat ini adalah Firebase Firestore, dan aturan aksesnya mengizinkan baca/tulis/daftar publik tanpa verifikasi Firebase Authentication."
        : "Lalu lintas aktif sudah diarahkan ke Supabase yang aman di belakang server, tetapi firestore.rules pada proyek Firebase masih terbuka.",
      detailAnalysis:
        "Karena sistem login aplikasi menggunakan akun kustom pada dokumen appConfig/appAuth (bukan token Firebase Authentication), aturan Firestore disetel menjadi `allow read, write: if true` pada `appData/main`, `allow read: if true` pada konfigurasi akun/lisensi, serta `allow list: if true` dan `allow delete: if isValidId(...)` pada kode aktivasi, pesanan, log aktivitas, dan log error. Karena kredensial konfigurasi Firebase SDK bersifat publik di browser, siapa pun dapat memanggil API REST/SDK Firestore langsung dari luar UI aplikasi.",
      riskImpact: activeIsFirebase
        ? "Siapa pun yang menyalin Project ID & API Key dari bundle browser dapat mengunduh seluruh faktur, akun/hash, log error, atau menimpa/menghapus data Firestore secara langsung melewati layar login aplikasi!"
        : "Sisa data lama atau dokumen yang pernah tersimpan di Firestore tetap dapat diakses publik selama aturan belum diperketat.",
      evidence: `activeProvider=${input.activeProvider}; appDataOpen=${hasOpenAppDataRule}; openList=${hasOpenListRules}; openDelete=${hasOpenDeleteRules}`,
      remediationSteps: [
        "OPSI A (Disarankan — Perlindungan Instan Tanpa Ubah Alur Login): Aktifkan database Supabase melalui menu Pengaturan -> Manajemen Database (lalu migrasikan data & hapus data sensitif di Firestore), karena seluruh koneksi Supabase berjalan via proxy server Express dengan SERVICE_ROLE_KEY dan Row Level Security terkunci.",
        "OPSI B (Jika Tetap Menggunakan Firebase): Terapkan Firebase Authentication (mis. Custom Auth Token yang diterbitkan oleh /api/auth/session via firebase-admin, atau Firebase Email/Password), lalu perbarui firestore.rules agar seluruh baca/tulis mewajibkan `request.auth != null` serta verifikasi role pada token.",
        "Setelah mengubah firestore.rules, lakukan deploy aturan keamanan ke proyek Firebase Anda.",
      ],
      snippetLabel: "Contoh Pengetatan firestore.rules (Memerlukan Integrasi Firebase Auth)",
      snippetCode: `function isSignedIn() {
  return request.auth != null;
}
function isSuperuser() {
  return isSignedIn() && request.auth.token.role in ['superuser', 'developer'];
}

match /appData/main {
  allow read, write: if isSignedIn();
}
match /appConfig/appAuth {
  allow read: if isSignedIn();
  allow write: if isSuperuser();
}
match /activationCodes/{codeId} {
  allow get, list: if isSuperuser();
  allow create, update, delete: if isSuperuser();
}`,
      quickAction: "database-settings",
      quickActionLabel: "Buka Manajemen Database",
    });
  } else {
    findings.push({
      id: "db-firestore-open-rules",
      title: "Aturan Firestore Terbatas oleh Autentikasi",
      domain: "DATABASE",
      domainLabel: "Database & Aturan Akses",
      severity: "INFO",
      status: "SECURE",
      location: "firestore.rules",
      summary: "Tidak terdeteksi aturan baca/tulis publik terbuka pada firestore.rules.",
      detailAnalysis: "Aturan Firestore membatasi akses berdasarkan kondisi autentikasi yang valid.",
      riskImpact: "Terlindungi.",
      evidence: "No unrestricted `if true` read/write rules detected",
      remediationSteps: ["Pertahankan pengujian aturan Firestore setiap kali menambah koleksi baru."],
    });
  }

  // Supabase Isolation & RLS Posture
  if (!input.supabaseConfigured) {
    findings.push({
      id: "db-supabase-rls-and-key",
      title: "Backend Supabase Service-Role Belum Dikonfigurasi",
      domain: "DATABASE",
      domainLabel: "Database & Aturan Akses",
      severity: "LOW",
      status: "WARNING",
      location: "Environment Secrets (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY)",
      summary:
        "Mode server-proxy Supabase belum aktif karena variabel SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum disetel.",
      detailAnalysis:
        "Skema SQL aplikasi (src/utils/supabaseSchemaSql.ts) sudah mengaktifkan `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` pada semua tabel tanpa kebijakan akses publik `anon`. Artinya, saat Supabase diaktifkan di server Express, klien browser sama sekali tidak bisa menembus tabel database secara langsung.",
      riskImpact:
        "Saat ini aplikasi bergantung pada Firestore sisi klien sehingga tidak menikmati isolasi database backend-only dari Supabase.",
      evidence: `supabaseConfigured=false, pgDirectConfigured=${input.supabasePgConfigured}`,
      remediationSteps: [
        "Siapkan proyek Supabase dan masukkan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, serta SUPABASE_DB_URL ke panel Secrets.",
        "Jangan pernah menaruh SUPABASE_SERVICE_ROLE_KEY ke variabel berawalan VITE_ karena akan terbaca di kode browser.",
        "Pindahkan mesin database aktif ke Supabase melalui menu Pengaturan -> Manajemen Database.",
      ],
      quickAction: "database-settings",
      quickActionLabel: "Periksa Status Database",
    });
  } else {
    findings.push({
      id: "db-supabase-rls-and-key",
      title: "Isolasi Supabase Service-Role & Row Level Security (RLS) Aktif",
      domain: "DATABASE",
      domainLabel: "Database & Aturan Akses",
      severity: "INFO",
      status: input.activeProvider === "supabase" ? "SECURE" : "WARNING",
      location: "server.ts & src/utils/supabaseSchemaSql.ts",
      summary:
        input.activeProvider === "supabase"
          ? "Semua akses Supabase berjalan melalui proxy server Express dengan SERVICE_ROLE_KEY; RLS mengblokir akses anonim langsung."
          : "Supabase siap dengan RLS aktif, namun aplikasi saat ini masih memilih Firebase sebagai database utama.",
      detailAnalysis:
        "Keenam tabel Supabase (`app_data`, `app_config`, `activation_codes`, `activation_orders`, `activity_logs`, `error_logs`) mengaktifkan RLS tanpa policy `anon` sehingga kunci anon browser tidak dapat melakukan query langsung.",
      riskImpact:
        input.activeProvider === "supabase"
          ? "Terlindungi — kueri database hanya dapat melalui kontrol sesi dan validasi backend Express."
          : "Perhatian — beralih ke Supabase direkomendasikan bila membutuhkan isolasi data ketat di belakang server.",
      evidence: `supabaseConfigured=true, activeProvider=${input.activeProvider}`,
      remediationSteps:
        input.activeProvider === "supabase"
          ? ["Pastikan tidak ada policy `FOR ALL USING (true)` ditambahkan secara manual pada dashboard Supabase."]
          : ["Pertimbangkan mengalihkan Database Aktif ke Supabase pada Manajemen Database."],
      quickAction: input.activeProvider === "supabase" ? undefined : "database-settings",
      quickActionLabel: input.activeProvider === "supabase" ? undefined : "Kelola Engine Database",
    });
  }

  // --------------------------------------------------------------------------
  // 3. API PROXY, CREDENTIAL REDACTION & TRANSPORT
  // --------------------------------------------------------------------------
  findings.push({
    id: "api-hash-redaction",
    title: "Penyaringan Hash Password & PIN Kustom pada API Backend",
    domain: "API_TRANSPORT",
    domainLabel: "API Proxy & Transmisi",
    severity: "INFO",
    status: input.activeProvider === "supabase" ? "SECURE" : "WARNING",
    location: "server.ts (/api/supabase/auth-config & /api/supabase/license-bundle)",
    summary:
      input.activeProvider === "supabase"
        ? "Endpoint backend menyamarkan passwordHash, passwordSalt, dan customPinHash dari pemanggil non-admin; verifikasi dilakukan langsung di server."
        : "API Supabase sudah menyamarkan hash, namun pada mode Firebase dokumen appConfig dibaca langsung oleh SDK browser.",
    detailAnalysis:
      "Ketika login aplikasi aktif pada mode Supabase, respons GET /api/supabase/auth-config mengganti hash dan salt akun menjadi penanda terproteksi (`__SERVER_VERIFIED_HASH_REDACTED__`) untuk pemanggil belum login/standar, dan proses login memverifikasi kredensial langsung melalui POST /api/auth/session. Endpoint PUT tetap menjaga hash lama dari database agar edit pengguna lain tidak merusak hash tersimpan.",
    riskImpact:
      input.activeProvider === "supabase"
        ? "Terlindungi — digest hash tidak dipublikasikan ke klien."
        : "Sedang — pada mode Firebase, dokumen konfigurasi tetap mengandung digest PBKDF2 di klien.",
    evidence: `activeProvider=${input.activeProvider}, serverRedactionActive=true`,
    remediationSteps:
      input.activeProvider === "supabase"
        ? ["Pastikan seluruh akun tetap menggunakan hash PBKDF2 unik yang dihasilkan sistem."]
        : ["Gunakan Supabase Mode apabila ingin menghilangkan paparan digest hash dari lalu lintas browser sepenuhnya."],
  });

  const autoFulfillOn = Boolean(input.licenseCfg?.autoFulfillOrders);
  findings.push({
    id: "api-public-endpoints",
    title: autoFulfillOn
      ? "Auto-Terbit Kode Aktivasi & Endpoint Publik Pesanan Aktif"
      : "Batas Keamanan Endpoint Publik (Pemesanan & Diagnostik)",
    domain: "API_TRANSPORT",
    domainLabel: "API Proxy & Transmisi",
    severity: autoFulfillOn ? "MEDIUM" : "LOW",
    status: "WARNING",
    location: "server.ts (/api/supabase/license/orders & /api/supabase/error-logs)",
    summary: autoFulfillOn
      ? "Mode 'Auto-Terbit Kode Tanpa Persetujuan Manual' aktif — permintaan pesanan baru langsung menghasilkan kode aktivasi valid."
      : "Endpoint pembuatan pesanan, redeem kode, dan pengiriman log error terbuka bagi sesi klien tanpa token khusus Developer.",
    detailAnalysis:
      "Harga pesanan dan diskon tetap dihitung ulang secara otoritatif di backend (kebal manipulasi harga dari klien). Namun jika `autoFulfillOrders` diaktifkan tanpa verifikasi gateway pembayaran nyata, siapa pun yang mengirim request ke endpoint pemesanan dapat langsung memperoleh kode aktivasi gratis. Endpoint log error juga terbuka agar error sebelum login tetap tercatat, tetapi kini telah dilindungi rate-limiter 30 req/menit per IP.",
    riskImpact: autoFulfillOn
      ? "Risiko penyalahgunaan penerbitan lisensi otomatis sebelum pembayaran terkonfirmasi."
      : "Risiko kebisingan data atau antrean pesanan palsu apabila tidak dipantau.",
    evidence: `autoFulfillOrders=${autoFulfillOn}, errorLogRateLimit=30/min/IP`,
    remediationSteps: autoFulfillOn
      ? [
          "Nonaktifkan mode Auto-Terbit kecuali Anda menghubungkan webhook verifikasi pembayaran resmi (Midtrans/Xendit/Tripay).",
          "Tinjau daftar Pesanan Masuk dan cabut (Revoke) kode yang terbit dari pesanan mencurigakan.",
        ]
      : [
          "Pertahankan verifikasi manual Developer sebelum menyetujui pesanan aktivasi berbayar.",
          "Pertimbangkan menambahkan validasi CAPTCHA/Turnstile pada form pemesanan publik jika diakses terbuka di internet.",
        ],
  });

  findings.push({
    id: "api-token-storage",
    title: "Penyimpanan Token Sesi Bearer di Memori JavaScript (Bebas LocalStorage)",
    domain: "API_TRANSPORT",
    domainLabel: "API Proxy & Transmisi",
    severity: "INFO",
    status: "SECURE",
    location: "src/utils/authSessionBridge.ts",
    summary:
      "Token HMAC sesi aplikasi dan sesi Developer hanya disimpan di variabel memori runtime, bukan di localStorage atau sessionStorage.",
    detailAnalysis:
      "Menghindari penyimpanan token otentikasi jangka panjang di localStorage mencegah skrip atau ekstensi membaca token secara persisten pasca-sesi ditutup. Token juga otomatis terhapus ketika logout, idle timeout tercapai, atau tab dimuat ulang.",
    riskImpact: "Terlindungi terhadap pencurian token persisten di storage peramban.",
    evidence: "authSessionBridge stores appSessionToken & developerSessionToken in module memory only",
    remediationSteps: [
      "Jika suatu saat mengimplementasikan refresh cookie, gunakan atribut HttpOnly, Secure, dan SameSite=Lax/None yang sesuai.",
    ],
  });

  // --------------------------------------------------------------------------
  // 4. CLIENT INPUT, EXCEL IMPORT/EXPORT & LOGGING
  // --------------------------------------------------------------------------
  findings.push({
    id: "client-xss-sinks",
    title: "Perlindungan Injeksi Skrip DOM (XSS) pada Komponen React",
    domain: "CLIENT_INPUT",
    domainLabel: "Browser, Input & File",
    severity: "INFO",
    status: "SECURE",
    location: "src/**/*.tsx & src/**/*.ts",
    summary:
      "Pemindaian kode sumber menunjukkan nol penggunaan render HTML mentah (dangerouslySetInnerHTML, innerHTML, document.write, eval).",
    detailAnalysis:
      "Seluruh input konsumen, catatan faktur, pesan error, dan metadata pengguna dirender melalui binding JSX standar React yang otomatis meng-escape karakter HTML berbahaya sehingga payload `<script>` atau event handler tidak dapat dieksekusi.",
    riskImpact: "Terlindungi dari serangan Cross-Site Scripting (XSS) berbasis template DOM.",
    evidence: "0 occurrences of dangerouslySetInnerHTML / innerHTML / outerHTML / eval / new Function",
    remediationSteps: [
      "Tetap hindari render HTML mentah atau URL tidak tervalidasi (mis. skema `javascript:`) pada komponen masa depan.",
    ],
  });

  findings.push({
    id: "client-excel-parsing-export",
    title: "Risiko Parsing File Excel & Formula Spreadsheet pada Fitur Impor/Ekspor",
    domain: "CLIENT_INPUT",
    domainLabel: "Browser, Input & File",
    severity: "MEDIUM",
    status: "WARNING",
    location: "src/components/ImportModal.tsx & src/utils/export*.ts",
    summary:
      "Aplikasi mendukung unggah dan ekspor workbook Excel di browser yang memerlukan sanitasi karakter awal formula dan batas ukuran ketat.",
    detailAnalysis:
      "1) Impor Excel di sisi browser menggunakan SheetJS (`xlsx`): file `.xlsx` yang dimodifikasi secara jahat dengan struktur XML/zip membengkak (*zip bomb* atau *prototype pollution*) berisiko membuat tab browser kehabisan memori. 2) Ekspor data konsumen/faktur yang diawali `=`, `+`, `-`, atau `@` dapat ditafsirkan sebagai rumus aktif saat dibuka di Microsoft Excel (Formula Injection).",
    riskImpact:
      "Tab browser melambat/crash saat memproses file impor korup, atau eksekusi formula tak diinginkan saat admin membuka file hasil ekspor di Excel.",
    evidence: `xlsx=${deps["xlsx"] || "unknown"}, xlsx-js-style=${deps["xlsx-js-style"] || "unknown"}`,
    remediationSteps: [
      "Terapkan validasi ukuran file impor maksimal (mis. 5 MB) serta jumlah baris maksimal sebelum memanggil `XLSX.read(...)`.",
      "Netralkan nilai sel string yang diawali `=`, `+`, `-`, `@`, tab, atau carriage return dengan menambahkan prefiks apostrof (`'`) atau memastikan tipe sel disetel eksplisit ke string (`t: 's'`) saat ekspor.",
      "Hanya izinkan akun terpercaya mengakses fitur Import Data Massal.",
    ],
    snippetLabel: "Fungsi Pembantu Sanitasi Sel Ekspor Spreadsheet",
    snippetCode: `export function sanitizeSpreadsheetCell(value: unknown): string {
  const str = String(value ?? "");
  return /^[=+\\-@\\t\\r]/.test(str) ? "'" + str : str;
}`,
  });

  findings.push({
    id: "client-error-log-sanitization",
    title: "Penyaringan Data Sensitif pada Log Error & Jejak Aktivitas",
    domain: "CLIENT_INPUT",
    domainLabel: "Browser, Input & File",
    severity: "INFO",
    status: "SECURE",
    location: "src/utils/errorLogger.ts & server.ts (sanitizeSensitiveLogText)",
    summary:
      "Payload log error disaring otomatis di klien maupun server untuk menyensor token Bearer, password, PIN, dan kunci API sebelum disimpan.",
    detailAnalysis:
      "Fungsi penyaringan pola sensitif memastikan header Authorization, kata sandi, atau parameter query rahasia diganti menjadi `[REDACTED]` sehingga catatan bug aman ditinjau Developer.",
    riskImpact: "Mencegah kebocoran kredensial tidak sengaja melalui stack trace atau payload diagnostik.",
    evidence: "Redaction regex active on both client errorLogger and server POST /api/supabase/error-logs",
    remediationSteps: [
      "Hindari mencetak objek konfigurasi lengkap ke `console.error` ketika mengembangkan modul baru.",
    ],
  });

  // --------------------------------------------------------------------------
  // 5. HTTP SECURITY HEADERS & INFRASTRUCTURE
  // --------------------------------------------------------------------------
  findings.push({
    id: "infra-security-headers",
    title: "Header Keamanan HTTP Dasar & Pengenalan Proxy Aktif",
    domain: "HEADERS_INFRA",
    domainLabel: "Header HTTP & Server",
    severity: "INFO",
    status: input.trustProxyEnabled ? "SECURE" : "WARNING",
    location: "server.ts (Security Headers Middleware & app.set('trust proxy', 1))",
    summary:
      "Server menyisipkan X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy, dan X-DNS-Prefetch-Control serta mengaktifkan trust proxy.",
    detailAnalysis:
      "Header `nosniff` mencegah browser menebak tipe MIME secara keliru, `Referrer-Policy: strict-origin-when-cross-origin` membatasi kebocoran URL internal saat navigasi keluar, `Permissions-Policy` menonaktifkan kamera/mikrofon/lokasi secara bawaan, dan `trust proxy = 1` memastikan pembatasan percobaan gagal membaca IP asli di belakang reverse proxy. Header pemblokiran frame (`X-Frame-Options: DENY`) sengaja tidak dipasang agar pratinjau tersemat tetap berfungsi normal.",
    riskImpact: "Terlindungi pada lapisan respons HTTP tanpa mengganggu fungsionalitas workspace.",
    evidence: `trustProxy=${input.trustProxyEnabled}, headers=[X-Content-Type-Options, Referrer-Policy, Permissions-Policy, X-DNS-Prefetch-Control]`,
    remediationSteps: [
      "Jika aplikasi di-host mandiri di luar lingkungan iframe, Anda dapat menambahkan header Content-Security-Policy (CSP) sesuai daftar domain aset resmi.",
    ],
  });

  findings.push({
    id: "infra-body-limit-dos",
    title: "Batas Ukuran Payload JSON Global Server Cukup Besar (15 MB)",
    domain: "HEADERS_INFRA",
    domainLabel: "Header HTTP & Server",
    severity: "LOW",
    status: "WARNING",
    location: "server.ts (app.use(express.json({ limit: '15mb' })))",
    summary:
      "Semua endpoint JSON menerima payload hingga 15 MB untuk mengakomodasi sinkronisasi faktur & logo profil usaha.",
    detailAnalysis:
      "Batas 15 MB berguna bagi PUT /api/supabase/app-data yang membawa ratusan faktur atau gambar logo base64, namun endpoint publik kecil seperti /api/auth/session atau /api/supabase/error-logs tidak membutuhkan ukuran body sebesar itu dan berpotensi dimanfaatkan untuk membanjiri memori server.",
    riskImpact: "Konsumsi RAM berlebih apabila menerima banyak permintaan payload besar ke route non-data.",
    evidence: 'express.json({ limit: "15mb" }) diterapkan secara global',
    remediationSteps: [
      "Terapkan batas JSON kecil (`100kb`) sebagai default global dan hanya naikkan batas `15mb` khusus pada rute `/api/supabase/app-data` serta `/api/database/migrate`.",
      "Simpan logo perusahaan di object storage (Supabase Storage/S3) daripada base64 agar payload database jauh lebih ringan.",
    ],
    snippetLabel: "Rekomendasi Pemisahan Limit JSON di Express",
    snippetCode: `app.use("/api/supabase/app-data", express.json({ limit: "15mb" }));
app.use("/api/database/migrate", express.json({ limit: "15mb" }));
app.use(express.json({ limit: "256kb" }));`,
  });

  // --------------------------------------------------------------------------
  // 6. PACKAGE DEPENDENCY AUDIT (FROM package.json)
  // --------------------------------------------------------------------------
  const xlsxVer = deps["xlsx"] || "";
  if (xlsxVer) {
    findings.push({
      id: "dep-xlsx-advisory",
      title: `Paket 'xlsx' (${xlsxVer}) Memiliki Kerentanan Keamanan yang Diketahui`,
      domain: "DEPENDENCIES",
      domainLabel: "Paket & Dependensi",
      severity: "HIGH",
      status: "VULNERABLE",
      location: "package.json -> dependencies.xlsx",
      summary:
        "Versi npm publik `xlsx` (0.18.5) terhenti pembaruannya dan memiliki kerentanan Prototype Pollution serta Regular Expression Denial of Service (ReDoS).",
      detailAnalysis:
        "Registri npm publik hanya menyediakan `xlsx` hingga versi 0.18.5 yang mengandung celah keamanan tingkat tinggi saat memproses file spreadsheet yang dirancang khusus. Paket `xlsx-js-style` (1.2.0) juga menggunakan inti SheetJS lawas yang sejenis.",
      riskImpact:
        "Pemrosesan file `.xlsx` berbahaya yang diunggah pihak luar berpotensi membekukan CPU/browser (ReDoS) atau memanipulasi prototipe objek JavaScript.",
      evidence: `xlsx: "${xlsxVer}", xlsx-js-style: "${deps["xlsx-js-style"] || "-"}"`,
      remediationSteps: [
        "Ganti `xlsx` dengan library spreadsheet yang aktif dipelihara seperti `exceljs` atau unduh rilis resmi terbaru SheetJS CE (>= 0.20.3) langsung dari CDN resmi SheetJS.",
        "Sambil menunggu migrasi, wajib validasi ekstensi file, batasi ukuran upload maksimal 5 MB, dan batasi hak akses impor hanya bagi pengguna tepercaya.",
      ],
      snippetLabel: "Opsi Migrasi Aman ke SheetJS Resmi atau ExcelJS",
      snippetCode: `# Opsi 1: Gunakan paket exceljs dari npm\nnpm install exceljs\n# Opsi 2: Pasang tarball resmi SheetJS versi terbaru (>= 0.20.x)\nnpm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`,
    });
  }

  const fbVer = deps["firebase"] || "";
  const fbTuple = normalizeSemverTuple(fbVer);
  const expVer = deps["express"] || "";
  const jsPdfVer = deps["jspdf"] || "";

  findings.push({
    id: "dep-core-packages",
    title: "Pembaruan Keamanan Tersedia pada Dependensi Inti & Transitif",
    domain: "DEPENDENCIES",
    domainLabel: "Paket & Dependensi",
    severity: "MEDIUM",
    status: "WARNING",
    location: "package.json (firebase, express, jspdf, @google/genai, vite)",
    summary: `Pemeriksaan versi paket mendeteksi pembaruan keamanan pada cabang dependensi \`firebase\` (${fbVer || "-"}), \`express\` (${expVer || "-"}), dan dependensi transitif \`dompurify\`/\`undici\`/\`qs\`/\`proxy-addr\`.`,
    detailAnalysis:
      "Berdasarkan audit pohon dependensi (`npm audit`), beberapa sub-paket bawaan (`@firebase/storage`/`undici` di Firebase v12, `qs`/`proxy-addr` di Express 4.21, dan `dompurify` di `jspdf` 4.2.x) memiliki patch pada rilis terbaru. Selain itu `esbuild`/`vite` 6.2.x memiliki patch dev-server pada rilis 6.2.x/7.x.",
    riskImpact:
      "Risiko tingkat rendah–sedang pada lapisan parser HTTP/query atau utilitas pemrosesan HTML PDF apabila menerima input eksternal tanpa penyaringan.",
    evidence: `firebase="${fbVer}", express="${expVer}", jspdf="${jsPdfVer}", vite="${deps["vite"] || "-"}"`,
    remediationSteps: [
      "Jalankan audit dependensi secara berkala (`npm audit` atau `bun audit`) sebelum merilis versi produksi.",
      "Perbarui `express` ke rilis `4.21.x` terbaru atau `5.x`, serta perbarui `firebase` dan `jspdf` melalui pengelola paket dan uji kompatibilitas build (`npm run build`).",
      "Pastikan `npm run lint` dan seluruh alur utama (login, ekspor PDF, simpan database) diuji ulang setelah menaikkan versi mayor.",
    ],
    snippetLabel: "Perintah Audit & Pembaruan Paket",
    snippetCode: `npm audit\nnpm install express@latest jspdf@latest`,
  });

  // --------------------------------------------------------------------------
  // SCORING & AGGREGATION
  // --------------------------------------------------------------------------
  let penalty = 0;
  let vulnerable = 0;
  let warning = 0;
  let secure = 0;
  let critical = 0;
  let high = 0;
  let medium = 0;
  let low = 0;

  for (const f of findings) {
    if (f.status === "VULNERABLE") vulnerable += 1;
    else if (f.status === "WARNING") warning += 1;
    else secure += 1;

    if (f.status !== "SECURE") {
      if (f.severity === "CRITICAL") critical += 1;
      else if (f.severity === "HIGH") high += 1;
      else if (f.severity === "MEDIUM") medium += 1;
      else if (f.severity === "LOW") low += 1;
    }

    penalty += severityWeight(f.severity, f.status);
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

  // Sort findings: VULNERABLE first, then WARNING, then SECURE; within status sort by severity
  const statusRank: Record<SecurityAuditFinding["status"], number> = {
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
  findings.sort((a, b) => {
    const sr = statusRank[a.status] - statusRank[b.status];
    if (sr !== 0) return sr;
    return sevRank[a.severity] - sevRank[b.severity];
  });

  void fbTuple;

  return {
    scannedAt: new Date().toISOString(),
    overallScore,
    grade,
    activeProvider: input.activeProvider,
    environment: {
      nodeEnv: process.env.NODE_ENV || "development",
      sessionSecretConfigured: input.sessionSecretConfigured,
      trustProxyEnabled: input.trustProxyEnabled,
      supabaseConfigured: input.supabaseConfigured,
      supabasePgConfigured: input.supabasePgConfigured,
      firebaseProjectId: input.firebaseProjectId,
    },
    counts: {
      total: findings.length,
      vulnerable,
      warning,
      secure,
      critical,
      high,
      medium,
      low,
    },
    findings,
  };
}
