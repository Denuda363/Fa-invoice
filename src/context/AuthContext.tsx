import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";
import { db, handleFirestoreError, OperationType } from "../firebase";
import {
  AppAccountRole,
  AppAuthConfig,
  AppFeatureKey,
  AppLoginAccount,
  AuthenticatedAppUser,
} from "../types";
import {
  generateAuthSalt,
  hashAppLoginPassword,
  verifyAppLoginPassword,
} from "../utils/developerCrypto";
import { ALL_APP_FEATURE_KEYS, FEATURE_PARENT_MAP } from "../utils/licensePricing";
import { logActivity, setCurrentActivityActor } from "../utils/activityLogger";
import {
  apiFetch,
  getPreferredAuthToken,
  requestLoginSessionToken,
  requestLoginSessionTokenDetailed,
  requestWorkspaceSessionToken,
  setAppSessionToken,
} from "../utils/authSessionBridge";
import { useDatabase } from "./DatabaseContext";
import { useLicense } from "./LicenseContext";

const AUTH_DOC_PATH = "appConfig/appAuth";
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_COOLDOWN_MS = 30000;
const MAX_LOGIN_ACCOUNTS = 50;
const REDACTED_HASH_SENTINEL = "__SERVER_VERIFIED_HASH_REDACTED__";

const VALID_FEATURE_KEY_SET = new Set<string>(ALL_APP_FEATURE_KEYS);

function sanitizeIdleTimeoutSeconds(rawSeconds: unknown, rawMinutes?: unknown): number {
  const secs = Number(rawSeconds);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.max(1, Math.min(86400, Math.round(secs)));
  }
  const mins = Number(rawMinutes);
  if (Number.isFinite(mins) && mins > 0) {
    return Math.max(60, Math.min(86400, Math.round(mins) * 60));
  }
  return 0;
}

function secondsToCompatMinutes(seconds: number): number {
  const clean = sanitizeIdleTimeoutSeconds(seconds);
  if (clean >= 60 && clean % 60 === 0) {
    return Math.min(1440, clean / 60);
  }
  return 0;
}

export function formatIdleTimeoutDuration(totalSeconds: number, lowerUnit = false): string {
  const clean = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (clean <= 0) return lowerUnit ? "nonaktif" : "Nonaktif";
  const detikUnit = lowerUnit ? "detik" : "Detik";
  const menitUnit = lowerUnit ? "menit" : "Menit";
  if (clean < 60) {
    return `${clean} ${detikUnit}`;
  }
  const mins = Math.floor(clean / 60);
  const remSecs = clean % 60;
  if (remSecs === 0) {
    return `${mins} ${menitUnit}`;
  }
  return `${mins} ${menitUnit} ${remSecs} ${detikUnit}`;
}

export const DEFAULT_APP_AUTH_CONFIG: AppAuthConfig = {
  enabled: false,
  username: "",
  passwordHash: null,
  passwordSalt: null,
  accounts: [],
  idleTimeoutMinutes: 0,
  idleTimeoutSeconds: 0,
  updatedAt: new Date(0).toISOString(),
};

function sanitizePermissions(
  rawPermissions: unknown,
  role: AppAccountRole
): AppFeatureKey[] {
  if (role === "superuser") {
    return [...ALL_APP_FEATURE_KEYS];
  }
  if (!Array.isArray(rawPermissions)) {
    return [...ALL_APP_FEATURE_KEYS];
  }
  return Array.from(
    new Set(
      rawPermissions.filter(
        (key): key is AppFeatureKey =>
          typeof key === "string" && VALID_FEATURE_KEY_SET.has(key)
      )
    )
  );
}

function sanitizeAccountRecord(raw: unknown): AppLoginAccount | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<AppLoginAccount>;
  const username = typeof obj.username === "string" ? obj.username.trim().slice(0, 80) : "";
  const passwordHash =
    typeof obj.passwordHash === "string" ? obj.passwordHash.trim().slice(0, 128) : "";
  const passwordSalt =
    typeof obj.passwordSalt === "string" ? obj.passwordSalt.trim().slice(0, 64) : "";

  if (!username || passwordHash.length < 32 || passwordSalt.length < 8) {
    return null;
  }

  const rawId = typeof obj.id === "string" ? obj.id.trim().replace(/[^A-Za-z0-9_-]/g, "") : "";
  const id =
    rawId.length >= 3 && rawId.length <= 64
      ? rawId
      : `acc-${uuidv4().replace(/-/g, "").slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const role: AppAccountRole =
    obj.role === "superuser" || obj.role === "user" ? obj.role : "user";

  return {
    id,
    username,
    displayName: typeof obj.displayName === "string" ? obj.displayName.trim().slice(0, 100) : "",
    roleLabel: typeof obj.roleLabel === "string" ? obj.roleLabel.trim().slice(0, 60) : "",
    role,
    permissions: sanitizePermissions(obj.permissions, role),
    passwordHash,
    passwordSalt,
    isActive: obj.isActive !== false,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt.slice(0, 64)
        : nowIso,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt.trim()
        ? obj.updatedAt.slice(0, 64)
        : nowIso,
  };
}

function buildCompatibilityPrimary(accounts: AppLoginAccount[]) {
  const primary =
    accounts.find((a) => a.isActive && a.role === "superuser") ||
    accounts.find((a) => a.isActive) ||
    accounts[0] ||
    null;
  return {
    username: primary ? primary.username : "",
    passwordHash: primary ? primary.passwordHash : null,
    passwordSalt: primary ? primary.passwordSalt : null,
  };
}

function mergeAuthConfig(raw: Partial<AppAuthConfig> | undefined): AppAuthConfig {
  if (!raw) return DEFAULT_APP_AUTH_CONFIG;
  const updatedAt =
    typeof raw.updatedAt === "string" && raw.updatedAt.trim()
      ? raw.updatedAt.slice(0, 64)
      : new Date().toISOString();

  let accounts: AppLoginAccount[] = Array.isArray(raw.accounts)
    ? raw.accounts
        .map(sanitizeAccountRecord)
        .filter((a): a is AppLoginAccount => a !== null)
        .slice(0, MAX_LOGIN_ACCOUNTS)
    : [];

  // Backward-compatibility migration from legacy single-account fields
  if (
    accounts.length === 0 &&
    typeof raw.username === "string" &&
    raw.username.trim().length > 0 &&
    typeof raw.passwordHash === "string" &&
    raw.passwordHash.trim().length >= 32 &&
    typeof raw.passwordSalt === "string" &&
    raw.passwordSalt.trim().length >= 8
  ) {
    accounts = [
      {
        id: "acc-primary",
        username: raw.username.trim().slice(0, 80),
        displayName: "Superuser Utama",
        roleLabel: "Superuser",
        role: "superuser",
        permissions: [...ALL_APP_FEATURE_KEYS],
        passwordHash: raw.passwordHash.trim().slice(0, 128),
        passwordSalt: raw.passwordSalt.trim().slice(0, 64),
        isActive: true,
        createdAt: updatedAt,
        updatedAt,
      },
    ];
  }

  // Guarantee at least one superuser when migrating older multi-account lists without roles
  if (accounts.length > 0 && !accounts.some((a) => a.role === "superuser")) {
    const idx = accounts.findIndex((a) => a.isActive);
    const targetIdx = idx >= 0 ? idx : 0;
    accounts = accounts.map((acc, i) =>
      i === targetIdx
        ? {
            ...acc,
            role: "superuser",
            permissions: [...ALL_APP_FEATURE_KEYS],
          }
        : acc
    );
  }

  const compat = buildCompatibilityPrimary(accounts);
  const resolvedSeconds = sanitizeIdleTimeoutSeconds(
    raw.idleTimeoutSeconds,
    raw.idleTimeoutMinutes
  );
  return {
    enabled: Boolean(raw.enabled),
    username: compat.username,
    passwordHash: compat.passwordHash,
    passwordSalt: compat.passwordSalt,
    accounts,
    idleTimeoutMinutes: secondsToCompatMinutes(resolvedSeconds),
    idleTimeoutSeconds: resolvedSeconds,
    updatedAt,
  };
}

export interface AddLoginAccountInput {
  username: string;
  displayName?: string;
  roleLabel?: string;
  role?: AppAccountRole;
  permissions?: AppFeatureKey[];
  password: string;
  isActive?: boolean;
}

export interface UpdateLoginAccountInput {
  username: string;
  displayName?: string;
  roleLabel?: string;
  role?: AppAccountRole;
  permissions?: AppFeatureKey[];
  newPassword?: string;
  isActive?: boolean;
}

export interface LoginAttemptResult {
  ok: boolean;
  error?: string;
  cooldownSeconds?: number;
  attemptNumber?: number;
  maxAttempts?: number;
  remainingAttempts?: number;
  reason?: "validation" | "credentials" | "inactive" | "rate_limit";
}

interface AuthContextValue {
  authConfig: AppAuthConfig;
  accounts: AppLoginAccount[];
  activeAccountCount: number;
  activeSuperuserCount: number;
  totalSuperuserCount: number;
  idleTimeoutMinutes: number;
  idleTimeoutSeconds: number;
  idleWarningSeconds: number | null;
  idleLockNotice: string | null;
  clearIdleLockNotice: () => void;
  resetIdleTimer: () => void;
  isAuthLoading: boolean;
  isLoginRequired: boolean;
  isAuthenticated: boolean;
  isSuperuser: boolean;
  canManageAccounts: boolean;
  currentUser: AuthenticatedAppUser | null;
  shouldShowLoginScreen: boolean;
  permissionDeniedFeature: string | null;
  openPermissionDeniedModal: (featureLabel: string) => void;
  closePermissionDeniedModal: () => void;
  hasPermission: (feature: AppFeatureKey) => boolean;
  login: (username: string, password: string) => Promise<LoginAttemptResult>;
  verifySuperuserSession: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }>;
  logout: () => void;
  setLoginEnabled: (enabled: boolean) => Promise<void>;
  setIdleTimeoutMinutes: (minutes: number) => Promise<void>;
  setIdleTimeoutSeconds: (seconds: number) => Promise<void>;
  addLoginAccount: (input: AddLoginAccountInput) => Promise<AppLoginAccount>;
  updateLoginAccount: (
    accountId: string,
    input: UpdateLoginAccountInput
  ) => Promise<AppLoginAccount>;
  deleteLoginAccount: (accountId: string) => Promise<void>;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeProvider, resyncVersion } = useDatabase();
  const { isFeatureLocked } = useLicense();
  const [authConfig, setAuthConfig] = useState<AppAuthConfig>(DEFAULT_APP_AUTH_CONFIG);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  // Session auth state stays strictly in React memory (never persisted to browser storage)
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthenticatedAppUser | null>(null);
  const [permissionDeniedFeature, setPermissionDeniedFeature] = useState<string | null>(null);
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null);
  const [idleLockNotice, setIdleLockNotice] = useState<string | null>(null);

  const failedAttemptsRef = useRef(0);
  const cooldownUntilRef = useRef(0);
  const authConfigRef = useRef(authConfig);
  authConfigRef.current = authConfig;
  const activeProviderRef = useRef(activeProvider);
  activeProviderRef.current = activeProvider;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const lastActivityAtRef = useRef(Date.now());
  const lastEventThrottleRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const applyRemoteConfig = (raw: Partial<AppAuthConfig> | null | undefined, seedIfMissing: boolean) => {
      if (cancelled) return;
      if (raw) {
        const merged = mergeAuthConfig(raw);
        setAuthConfig(merged);
        setCurrentUser((prev) => {
          if (!prev) return prev;
          const liveAcc = merged.accounts.find((a) => a.id === prev.id);
          if (!liveAcc || !liveAcc.isActive) {
            setIsAuthenticated(false);
            setAppSessionToken(null);
            return null;
          }
          return {
            id: liveAcc.id,
            username: liveAcc.username,
            displayName: liveAcc.displayName,
            roleLabel: liveAcc.roleLabel,
            role: liveAcc.role,
            permissions: liveAcc.permissions,
          };
        });
      } else {
        const initial: AppAuthConfig = {
          ...DEFAULT_APP_AUTH_CONFIG,
          updatedAt: new Date().toISOString(),
        };
        setAuthConfig(initial);
        if (seedIfMissing && activeProvider === "firebase") {
          setDoc(doc(db, "appConfig", "appAuth"), initial).catch((err) => {
            console.error("Failed to seed default appAuth config:", err);
          });
        }
      }
      setIsAuthLoading(false);
    };

    if (activeProvider === "firebase") {
      setIsAuthLoading(true);
      const docRef = doc(db, "appConfig", "appAuth");
      const unsubscribe = onSnapshot(
        docRef,
        (snap) => {
          applyRemoteConfig(
            snap.exists() ? (snap.data() as Partial<AppAuthConfig>) : null,
            true
          );
        },
        (error) => {
          console.error("Auth config sync error:", error);
          if (!cancelled) setIsAuthLoading(false);
        }
      );

      return () => {
        cancelled = true;
        unsubscribe();
      };
    }

    // Supabase mode: load and keep synced from backend API proxy
    const loadSupabaseAuth = async () => {
      try {
        const res = await apiFetch("/api/supabase/auth-config");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { config?: Partial<AppAuthConfig> | null };
        applyRemoteConfig(json.config ?? null, false);
      } catch (err) {
        console.error("Supabase auth config sync error:", err);
        if (!cancelled) setIsAuthLoading(false);
      }
    };

    setIsAuthLoading(true);
    void loadSupabaseAuth();
    const timer = window.setInterval(() => {
      void loadSupabaseAuth();
    }, 15000);
    const onFocus = () => void loadSupabaseAuth();
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [activeProvider, resyncVersion]);

  const accounts = authConfig.accounts;

  const activeAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) =>
          acc.isActive &&
          acc.username.trim().length > 0 &&
          acc.passwordHash.length >= 32 &&
          acc.passwordSalt.length >= 8
      ),
    [accounts]
  );

  const activeAccountCount = activeAccounts.length;
  const activeSuperuserCount = useMemo(
    () => activeAccounts.filter((acc) => acc.role === "superuser").length,
    [activeAccounts]
  );
  const totalSuperuserCount = useMemo(
    () => accounts.filter((acc) => acc.role === "superuser").length,
    [accounts]
  );

  const isLoginRequired = useMemo(() => {
    return Boolean(authConfig.enabled && activeAccountCount > 0);
  }, [authConfig.enabled, activeAccountCount]);

  const idleTimeoutSeconds = sanitizeIdleTimeoutSeconds(
    authConfig.idleTimeoutSeconds,
    authConfig.idleTimeoutMinutes
  );
  const idleTimeoutMinutes = Math.floor(idleTimeoutSeconds / 60);
  const idleTimeoutSecondsRef = useRef(idleTimeoutSeconds);
  idleTimeoutSecondsRef.current = idleTimeoutSeconds;

  const shouldShowLoginScreen = isLoginRequired && !isAuthenticated;

  const isSuperuser = Boolean(
    isAuthenticated &&
      currentUser?.role === "superuser" &&
      accounts.some(
        (acc) => acc.id === currentUser.id && acc.isActive && acc.role === "superuser"
      )
  );

  const canManageAccounts = Boolean(!isLoginRequired || isSuperuser);

  const clearIdleLockNotice = () => {
    setIdleLockNotice(null);
  };

  const resetIdleTimer = () => {
    const now = Date.now();
    lastActivityAtRef.current = now;
    lastEventThrottleRef.current = now;
    setIdleWarningSeconds(null);
  };

  useEffect(() => {
    if (isAuthenticated && currentUser) {
      setCurrentActivityActor(currentUser);
    } else {
      setCurrentActivityActor(null);
    }
  }, [isAuthenticated, currentUser]);

  // Ensure server-signed workspace Bearer token is available when login gate is disabled
  useEffect(() => {
    if (!isAuthLoading && !isLoginRequired && !isAuthenticated) {
      void requestWorkspaceSessionToken();
    }
  }, [isAuthLoading, isLoginRequired, isAuthenticated, activeProvider, resyncVersion]);

  // Monitor user activity & enforce idle auto-lock timeout (supports seconds & minutes)
  useEffect(() => {
    if (!isLoginRequired || !isAuthenticated || idleTimeoutSeconds <= 0) {
      setIdleWarningSeconds(null);
      return;
    }

    const nowInit = Date.now();
    lastActivityAtRef.current = nowInit;
    lastEventThrottleRef.current = nowInit;
    setIdleWarningSeconds(null);

    const timeoutMs = idleTimeoutSeconds * 1000;
    const warningWindowSec =
      idleTimeoutSeconds <= 10
        ? Math.max(2, Math.floor(idleTimeoutSeconds / 2))
        : idleTimeoutSeconds <= 30
        ? 5
        : idleTimeoutSeconds <= 60
        ? 15
        : 30;
    let lockedTriggered = false;

    const triggerIdleLock = () => {
      if (lockedTriggered) return;
      lockedTriggered = true;
      const lockedUser = currentUserRef.current;
      const lockedSecs = idleTimeoutSecondsRef.current;
      const titleLabel = formatIdleTimeoutDuration(lockedSecs, false);
      const textLabel = formatIdleTimeoutDuration(lockedSecs, true);

      if (lockedUser) {
        void logActivity({
          category: "AUTH",
          action: "AUTO_LOCK_IDLE_TIMEOUT",
          title: `Aplikasi Terkunci Otomatis (${titleLabel} Menganggur)`,
          description: `Sesi akun "${lockedUser.username}" dikunci otomatis karena aplikasi tidak digunakan selama ${textLabel}.`,
          targetId: lockedUser.id,
          actorOverride: {
            username: lockedUser.username,
            displayName: lockedUser.displayName,
            role: lockedUser.role,
          },
        });
      }

      setAppSessionToken(null);
      setIsAuthenticated(false);
      setCurrentUser(null);
      setCurrentActivityActor(null);
      setIdleWarningSeconds(null);
      setIdleLockNotice(
        `Aplikasi otomatis terkunci karena tidak digunakan selama ${textLabel}. Silakan login kembali untuk menggunakan aplikasi.`
      );
    };

    const checkIdleState = () => {
      if (lockedTriggered) return;
      const elapsed = Date.now() - lastActivityAtRef.current;
      if (elapsed >= timeoutMs) {
        triggerIdleLock();
        return;
      }
      const remainingSec = Math.ceil((timeoutMs - elapsed) / 1000);
      if (remainingSec <= warningWindowSec) {
        setIdleWarningSeconds((prev) => (prev === remainingSec ? prev : remainingSec));
      } else {
        setIdleWarningSeconds((prev) => (prev === null ? null : null));
      }
    };

    const markUserActivity = () => {
      if (lockedTriggered) return;
      const now = Date.now();
      // If returning after laptop sleep / background tab exceeded timeout, lock immediately
      if (now - lastActivityAtRef.current >= timeoutMs) {
        triggerIdleLock();
        return;
      }
      if (now - lastEventThrottleRef.current < 400) return;
      lastEventThrottleRef.current = now;
      lastActivityAtRef.current = now;
      setIdleWarningSeconds((prev) => (prev === null ? null : null));
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "touchmove",
      "scroll",
      "wheel",
      "click",
      "pointerdown",
      "input",
    ];

    activityEvents.forEach((evtName) => {
      window.addEventListener(evtName, markUserActivity, {
        capture: true,
        passive: true,
      });
    });

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        checkIdleState();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    const tickId = window.setInterval(checkIdleState, 500);

    return () => {
      lockedTriggered = true;
      window.clearInterval(tickId);
      activityEvents.forEach((evtName) => {
        window.removeEventListener(evtName, markUserActivity, {
          capture: true,
        });
      });
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [isLoginRequired, isAuthenticated, idleTimeoutSeconds]);

  const hasPermission = (feature: AppFeatureKey): boolean => {
    if (!isLoginRequired) return true;
    if (isSuperuser) return true;
    if (!currentUser) return false;
    if (!currentUser.permissions.includes(feature)) return false;
    const parentKey = FEATURE_PARENT_MAP[feature];
    if (parentKey && !currentUser.permissions.includes(parentKey)) return false;
    return true;
  };

  const openPermissionDeniedModal = (featureLabel: string) => {
    setPermissionDeniedFeature(featureLabel || "Fitur Terbatas");
  };

  const closePermissionDeniedModal = () => {
    setPermissionDeniedFeature(null);
  };

  const persistAuthConfig = async (
    nextEnabled: boolean,
    nextAccounts: AppLoginAccount[],
    nextIdleTimeoutSeconds?: number
  ): Promise<AppAuthConfig> => {
    const cleanAccounts = nextAccounts.slice(0, MAX_LOGIN_ACCOUNTS);
    const compat = buildCompatibilityPrimary(cleanAccounts);
    const cleanIdleTimeoutSeconds =
      nextIdleTimeoutSeconds !== undefined
        ? sanitizeIdleTimeoutSeconds(nextIdleTimeoutSeconds)
        : sanitizeIdleTimeoutSeconds(
            authConfigRef.current.idleTimeoutSeconds,
            authConfigRef.current.idleTimeoutMinutes
          );
    const nextConfig: AppAuthConfig = {
      enabled: nextEnabled,
      username: compat.username,
      passwordHash: compat.passwordHash,
      passwordSalt: compat.passwordSalt,
      accounts: cleanAccounts,
      idleTimeoutMinutes: secondsToCompatMinutes(cleanIdleTimeoutSeconds),
      idleTimeoutSeconds: cleanIdleTimeoutSeconds,
      updatedAt: new Date().toISOString(),
    };

    if (activeProviderRef.current === "supabase") {
      if (!getPreferredAuthToken()) {
        await requestWorkspaceSessionToken();
      }
      const res = await apiFetch("/api/supabase/auth-config", {
        method: "PUT",
        body: JSON.stringify({ config: nextConfig }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        upgradedToken?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal menyimpan konfigurasi akun ke Supabase.");
      }
      if (json.upgradedToken) {
        setAppSessionToken(json.upgradedToken);
      }
      setAuthConfig(nextConfig);
      return nextConfig;
    }

    try {
      await setDoc(doc(db, "appConfig", "appAuth"), nextConfig);
      setAuthConfig(nextConfig);
      return nextConfig;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, AUTH_DOC_PATH);
    }
  };

  const login = async (
    username: string,
    password: string
  ): Promise<LoginAttemptResult> => {
    const now = Date.now();
    if (cooldownUntilRef.current > now) {
      const secs = Math.ceil((cooldownUntilRef.current - now) / 1000);
      void logActivity({
        category: "AUTH",
        action: "LOGIN_RATE_LIMITED",
        title: "Percobaan Login Saat Masa Tunda Keamanan",
        description: `Username "${username.trim() || "-"}" mencoba masuk saat cooldown aktif (sisa ${secs} detik).`,
        actorOverride: {
          username: username.trim().slice(0, 80) || "guest",
          displayName: "",
          role: "guest",
        },
      });
      return {
        ok: false,
        cooldownSeconds: secs,
        attemptNumber: MAX_LOGIN_ATTEMPTS,
        maxAttempts: MAX_LOGIN_ATTEMPTS,
        remainingAttempts: 0,
        reason: "rate_limit",
        error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${secs} detik.`,
      };
    }

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      return {
        ok: false,
        reason: "validation",
        error: !cleanUser && !password
          ? "Username dan password wajib diisi sebelum masuk."
          : !cleanUser
          ? "Username belum diisi. Masukkan username Anda."
          : "Password belum diisi. Masukkan kata sandi Anda.",
      };
    }

    const cfg = authConfigRef.current;
    const matched = cfg.accounts.find(
      (acc) => acc.username.trim().toLowerCase() === cleanUser.toLowerCase()
    );

    const isRedactedHash = matched?.passwordHash === REDACTED_HASH_SENTINEL;
    let passwordMatches = false;
    let serverAuthResult: Awaited<ReturnType<typeof requestLoginSessionTokenDetailed>> | null = null;

    if (matched && isRedactedHash) {
      serverAuthResult = await requestLoginSessionTokenDetailed(matched.username, password);
      passwordMatches = serverAuthResult.ok;
      if (serverAuthResult.status === 429 && serverAuthResult.cooldownSeconds) {
        cooldownUntilRef.current = Date.now() + serverAuthResult.cooldownSeconds * 1000;
        failedAttemptsRef.current = 0;
        return {
          ok: false,
          cooldownSeconds: serverAuthResult.cooldownSeconds,
          attemptNumber: MAX_LOGIN_ATTEMPTS,
          maxAttempts: MAX_LOGIN_ATTEMPTS,
          remainingAttempts: 0,
          reason: "rate_limit",
          error:
            serverAuthResult.error ||
            `Terlalu banyak percobaan login gagal. Coba lagi dalam ${serverAuthResult.cooldownSeconds} detik.`,
        };
      }
      if (serverAuthResult.status === 403 && !matched.isActive) {
        // handled below by inactive check
      }
    } else if (matched) {
      passwordMatches = await verifyAppLoginPassword(
        password,
        matched.passwordSalt,
        matched.passwordHash
      );
    }

    if (!matched || !passwordMatches) {
      failedAttemptsRef.current += 1;
      const currentAttempt = failedAttemptsRef.current;
      void logActivity({
        category: "AUTH",
        action: "LOGIN_FAILED",
        title: "Percobaan Login Gagal",
        description: `Username "${cleanUser}" gagal masuk (kredensial tidak cocok, percobaan ke-${currentAttempt}/${MAX_LOGIN_ATTEMPTS}).`,
        actorOverride: {
          username: cleanUser.slice(0, 80),
          displayName: "",
          role: "guest",
        },
      });
      if (currentAttempt >= MAX_LOGIN_ATTEMPTS) {
        cooldownUntilRef.current = Date.now() + LOGIN_COOLDOWN_MS;
        failedAttemptsRef.current = 0;
        const lockSecs = Math.ceil(LOGIN_COOLDOWN_MS / 1000);
        void logActivity({
          category: "AUTH",
          action: "LOGIN_LOCKED_COOLDOWN",
          title: `Keamanan Login Terkunci ${lockSecs} Detik`,
          description: `Terdeteksi ${MAX_LOGIN_ATTEMPTS}x gagal masuk beruntun pada username "${cleanUser}". Akses ditunda ${lockSecs} detik.`,
          actorOverride: {
            username: cleanUser.slice(0, 80),
            displayName: "",
            role: "guest",
          },
        });
        return {
          ok: false,
          cooldownSeconds: lockSecs,
          attemptNumber: MAX_LOGIN_ATTEMPTS,
          maxAttempts: MAX_LOGIN_ATTEMPTS,
          remainingAttempts: 0,
          reason: "rate_limit",
          error: `Percobaan ke-${MAX_LOGIN_ATTEMPTS} gagal. Akses ditunda ${lockSecs} detik demi keamanan.`,
        };
      }
      return {
        ok: false,
        attemptNumber: currentAttempt,
        maxAttempts: MAX_LOGIN_ATTEMPTS,
        remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - currentAttempt),
        reason: "credentials",
        error: serverAuthResult?.error || "Username atau password tidak sesuai.",
      };
    }

    if (!matched.isActive) {
      void logActivity({
        category: "AUTH",
        action: "LOGIN_BLOCKED_INACTIVE",
        title: `Login Ditolak — Akun Nonaktif (${matched.username})`,
        description: `Percobaan masuk ke akun "${matched.username}" (${matched.roleLabel || matched.role}) ditolak karena status akun sedang dinonaktifkan.`,
        targetId: matched.id,
        actorOverride: {
          username: matched.username,
          displayName: matched.displayName,
          role: matched.role,
        },
      });
      return {
        ok: false,
        reason: "inactive",
        error: "Akun login ini sedang dinonaktifkan. Hubungi Superuser aplikasi.",
      };
    }

    failedAttemptsRef.current = 0;
    cooldownUntilRef.current = 0;

    // Acquire server-verified HMAC Bearer token in JS memory for privileged backend routes
    if (!serverAuthResult?.ok) {
      await requestLoginSessionToken(matched.username, password);
    }

    const signedInUser: AuthenticatedAppUser = {
      id: matched.id,
      username: matched.username,
      displayName: matched.displayName,
      roleLabel: matched.roleLabel,
      role: matched.role,
      permissions: matched.permissions,
    };
    setCurrentUser(signedInUser);
    setCurrentActivityActor(signedInUser);
    setIsAuthenticated(true);
    setIdleLockNotice(null);
    setIdleWarningSeconds(null);
    lastActivityAtRef.current = Date.now();
    lastEventThrottleRef.current = Date.now();

    void logActivity({
      category: "AUTH",
      action: "LOGIN_SUCCESS",
      title: "Login Aplikasi Berhasil",
      description: `Masuk sebagai ${matched.username} (${
        matched.role === "superuser" ? "Superuser — Akses Penuh" : "Pengguna Standar"
      }).`,
      targetId: matched.id,
      actorOverride: {
        username: matched.username,
        displayName: matched.displayName,
        role: matched.role,
      },
    });

    return { ok: true };
  };

  const verifySuperuserSession = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }> => {
    const now = Date.now();
    if (cooldownUntilRef.current > now) {
      const secs = Math.ceil((cooldownUntilRef.current - now) / 1000);
      return {
        ok: false,
        cooldownSeconds: secs,
        error: `Terlalu banyak percobaan verifikasi gagal. Coba lagi dalam ${secs} detik.`,
      };
    }

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      return { ok: false, error: "Username dan password akun Superuser wajib diisi." };
    }

    const cfg = authConfigRef.current;
    const matched = cfg.accounts.find(
      (acc) => acc.username.trim().toLowerCase() === cleanUser.toLowerCase()
    );
    const isRedactedHash = matched?.passwordHash === REDACTED_HASH_SENTINEL;
    let passwordMatches = false;
    let serverAuthResult: Awaited<ReturnType<typeof requestLoginSessionTokenDetailed>> | null = null;

    if (matched && isRedactedHash) {
      serverAuthResult = await requestLoginSessionTokenDetailed(matched.username, password);
      passwordMatches = serverAuthResult.ok;
      if (serverAuthResult.status === 429 && serverAuthResult.cooldownSeconds) {
        cooldownUntilRef.current = Date.now() + serverAuthResult.cooldownSeconds * 1000;
        failedAttemptsRef.current = 0;
        return {
          ok: false,
          cooldownSeconds: serverAuthResult.cooldownSeconds,
          error:
            serverAuthResult.error ||
            `Terlalu banyak percobaan verifikasi gagal. Coba lagi dalam ${serverAuthResult.cooldownSeconds} detik.`,
        };
      }
    } else if (matched) {
      passwordMatches = await verifyAppLoginPassword(
        password,
        matched.passwordSalt,
        matched.passwordHash
      );
    }

    if (!matched || !passwordMatches) {
      failedAttemptsRef.current += 1;
      void logActivity({
        category: "AUTH",
        action: "SUPERUSER_VERIFY_FAILED",
        title: "Verifikasi Superuser Gagal",
        description: `Percobaan verifikasi mode Superuser untuk "${cleanUser}" gagal (kredensial tidak sesuai).`,
        actorOverride: {
          username: cleanUser.slice(0, 80),
          displayName: "",
          role: "guest",
        },
      });
      if (failedAttemptsRef.current >= MAX_LOGIN_ATTEMPTS) {
        cooldownUntilRef.current = Date.now() + LOGIN_COOLDOWN_MS;
        failedAttemptsRef.current = 0;
        const lockSecs = Math.ceil(LOGIN_COOLDOWN_MS / 1000);
        return {
          ok: false,
          cooldownSeconds: lockSecs,
          error: "Percobaan gagal berulang. Tunggu 30 detik sebelum mencoba lagi.",
        };
      }
      return {
        ok: false,
        error: serverAuthResult?.error || "Username atau password tidak sesuai.",
      };
    }

    if (matched.role !== "superuser") {
      void logActivity({
        category: "AUTH",
        action: "SUPERUSER_VERIFY_DENIED",
        title: "Verifikasi Superuser Ditolak",
        description: `Akun "${matched.username}" bertipe Pengguna Standar mencoba membuka hak akses Superuser.`,
        targetId: matched.id,
        actorOverride: {
          username: matched.username,
          displayName: matched.displayName,
          role: matched.role,
        },
      });
      return {
        ok: false,
        error: `Akun "${matched.username}" bertipe Pengguna Standar. Masuk menggunakan akun Superuser.`,
      };
    }

    if (!matched.isActive) {
      return {
        ok: false,
        error: "Akun Superuser ini sedang dinonaktifkan.",
      };
    }

    failedAttemptsRef.current = 0;
    cooldownUntilRef.current = 0;

    if (!serverAuthResult?.ok) {
      await requestLoginSessionToken(matched.username, password);
    }

    const signedInUser: AuthenticatedAppUser = {
      id: matched.id,
      username: matched.username,
      displayName: matched.displayName,
      roleLabel: matched.roleLabel,
      role: matched.role,
      permissions: matched.permissions,
    };
    setCurrentUser(signedInUser);
    setCurrentActivityActor(signedInUser);
    setIsAuthenticated(true);
    setIdleLockNotice(null);
    setIdleWarningSeconds(null);
    lastActivityAtRef.current = Date.now();
    lastEventThrottleRef.current = Date.now();

    void logActivity({
      category: "AUTH",
      action: "SUPERUSER_VERIFIED",
      title: "Verifikasi Sesi Superuser Berhasil",
      description: `Sesi Superuser "${matched.username}" dibuka untuk pengelolaan akun Superuser & hak akses.`,
      targetId: matched.id,
      actorOverride: {
        username: matched.username,
        displayName: matched.displayName,
        role: matched.role,
      },
    });

    return { ok: true };
  };

  const logout = () => {
    if (currentUser) {
      void logActivity({
        category: "AUTH",
        action: "LOGOUT",
        title: "Keluar Sesi (Logout)",
        description: `Akun "${currentUser.username}" mengunci/keluar dari sesi aplikasi.`,
        targetId: currentUser.id,
        actorOverride: {
          username: currentUser.username,
          displayName: currentUser.displayName,
          role: currentUser.role,
        },
      });
    }
    setAppSessionToken(null);
    setIsAuthenticated(false);
    setCurrentUser(null);
    setCurrentActivityActor(null);
    setIdleWarningSeconds(null);
    setIdleLockNotice(null);
  };

  const setLoginEnabled = async (enabled: boolean): Promise<void> => {
    if (!canManageAccounts) {
      throw new Error(
        "Hanya akun Superuser yang dapat mengaktifkan atau menonaktifkan login aplikasi."
      );
    }

    const current = authConfigRef.current;
    const nextEnabled = Boolean(enabled);

    if (
      isFeatureLocked("SETTINGS_LOGIN_TOGGLE") &&
      nextEnabled !== current.enabled
    ) {
      throw new Error(
        "Fitur aktif / nonaktifkan login aplikasi saat ini menjadi fitur premium berbayar oleh Developer."
      );
    }

    const currentActive = current.accounts.filter((a) => a.isActive);
    if (nextEnabled && currentActive.length === 0) {
      throw new Error(
        "Tambahkan minimal 1 akun Superuser aktif terlebih dahulu sebelum mengaktifkan login aplikasi."
      );
    }
    if (nextEnabled && !currentActive.some((a) => a.role === "superuser")) {
      throw new Error(
        "Minimal harus ada 1 akun dengan peran Superuser aktif sebelum mengaktifkan login aplikasi."
      );
    }

    await persistAuthConfig(nextEnabled, current.accounts);

    void logActivity({
      category: "ACCOUNT",
      action: "LOGIN_GATE_TOGGLED",
      title: nextEnabled
        ? "Login Aplikasi Diaktifkan"
        : "Login Aplikasi Dinonaktifkan",
      description: nextEnabled
        ? `Gerbang login aplikasi diaktifkan (${currentActive.length} akun aktif).`
        : "Gerbang login aplikasi dinonaktifkan (akses langsung tanpa login).",
    });
  };

  const setIdleTimeoutSeconds = async (seconds: number): Promise<void> => {
    if (!canManageAccounts) {
      throw new Error(
        "Hanya akun Superuser yang dapat mengatur timeout kunci otomatis."
      );
    }

    const current = authConfigRef.current;
    const prevSeconds = sanitizeIdleTimeoutSeconds(
      current.idleTimeoutSeconds,
      current.idleTimeoutMinutes
    );
    const nextSeconds = sanitizeIdleTimeoutSeconds(seconds);

    await persistAuthConfig(current.enabled, current.accounts, nextSeconds);
    lastActivityAtRef.current = Date.now();
    lastEventThrottleRef.current = Date.now();
    setIdleWarningSeconds(null);

    const prevLabel = formatIdleTimeoutDuration(prevSeconds, true);
    const nextTitleLabel = formatIdleTimeoutDuration(nextSeconds, false);
    const nextTextLabel = formatIdleTimeoutDuration(nextSeconds, true);

    void logActivity({
      category: "SETTINGS",
      action: "IDLE_TIMEOUT_UPDATED",
      title:
        nextSeconds > 0
          ? `Timeout Kunci Otomatis Diatur: ${nextTitleLabel}`
          : "Timeout Kunci Otomatis Dinonaktifkan",
      description:
        nextSeconds > 0
          ? `Aplikasi akan otomatis mengunci sesi dan meminta login kembali setelah ${nextTextLabel} tidak digunakan (sebelumnya: ${prevLabel}).`
          : `Penguncian otomatis saat menganggur dinonaktifkan (sebelumnya: ${prevLabel}).`,
    });
  };

  const setIdleTimeoutMinutes = async (minutes: number): Promise<void> => {
    const cleanMins = Math.max(0, Math.round(Number(minutes) || 0));
    await setIdleTimeoutSeconds(cleanMins * 60);
  };

  const addLoginAccount = async (
    input: AddLoginAccountInput
  ): Promise<AppLoginAccount> => {
    if (!canManageAccounts) {
      throw new Error("Hanya akun Superuser yang dapat menambahkan akun login baru.");
    }

    const current = authConfigRef.current;
    if (current.accounts.length >= MAX_LOGIN_ACCOUNTS) {
      throw new Error(`Maksimal ${MAX_LOGIN_ACCOUNTS} akun login dapat disimpan.`);
    }

    const cleanUsername = input.username.trim().slice(0, 80);
    const cleanPassword = input.password.trim();
    const displayName = (input.displayName || "").trim().slice(0, 100);
    const roleLabel = (input.roleLabel || "").trim().slice(0, 60);
    const role: AppAccountRole =
      input.role === "superuser" || input.role === "user" ? input.role : "user";
    const hasExistingSuperuser = current.accounts.some((acc) => acc.role === "superuser");

    if (role === "superuser" && !isSuperuser && hasExistingSuperuser) {
      throw new Error(
        "Akun Superuser hanya dapat ditambahkan oleh akun Superuser yang sudah terverifikasi."
      );
    }

    const sanitizedRequestedPerms = sanitizePermissions(input.permissions, role);
    if (
      role === "user" &&
      !isSuperuser &&
      input.permissions !== undefined &&
      sanitizedRequestedPerms.length !== ALL_APP_FEATURE_KEYS.length
    ) {
      throw new Error("Edit hak akses hanya dapat dilakukan oleh akun Superuser.");
    }

    const permissions =
      role === "superuser" || !isSuperuser
        ? [...ALL_APP_FEATURE_KEYS]
        : sanitizedRequestedPerms;

    if (cleanUsername.length < 2) {
      throw new Error("Username minimal 2 karakter.");
    }
    if (/\s/.test(cleanUsername)) {
      throw new Error("Username tidak boleh mengandung spasi.");
    }
    if (
      current.accounts.some(
        (acc) => acc.username.trim().toLowerCase() === cleanUsername.toLowerCase()
      )
    ) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan oleh akun lain.`);
    }
    if (cleanPassword.length < 4) {
      throw new Error("Password akun minimal 4 karakter.");
    }

    const salt = generateAuthSalt(16);
    const hash = await hashAppLoginPassword(cleanPassword, salt);
    const nowIso = new Date().toISOString();

    const newAccount: AppLoginAccount = {
      id: `acc-${uuidv4().replace(/-/g, "").slice(0, 12)}`,
      username: cleanUsername,
      displayName,
      roleLabel: roleLabel || (role === "superuser" ? "Superuser" : "Pengguna"),
      role,
      permissions,
      passwordHash: hash,
      passwordSalt: salt,
      isActive: input.isActive !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextAccounts = [...current.accounts, newAccount];
    await persistAuthConfig(current.enabled, nextAccounts);

    // When bootstrapping the very first active Superuser, auto-verify this creator's session
    if (!hasExistingSuperuser && newAccount.role === "superuser" && newAccount.isActive) {
      await requestLoginSessionToken(newAccount.username, cleanPassword);
      const bootstrapUser: AuthenticatedAppUser = {
        id: newAccount.id,
        username: newAccount.username,
        displayName: newAccount.displayName,
        roleLabel: newAccount.roleLabel,
        role: newAccount.role,
        permissions: newAccount.permissions,
      };
      setCurrentUser(bootstrapUser);
      setCurrentActivityActor(bootstrapUser);
      setIsAuthenticated(true);
    }

    void logActivity({
      category: "ACCOUNT",
      action: "ACCOUNT_CREATED",
      title: "Akun Login Baru Ditambahkan",
      description: `Username "${newAccount.username}" dibuat sebagai ${
        role === "superuser"
          ? "Superuser (Akses Penuh)"
          : `Pengguna Standar (${permissions.length} hak akses)`
      }.`,
      targetId: newAccount.id,
    });

    return newAccount;
  };

  const updateLoginAccount = async (
    accountId: string,
    input: UpdateLoginAccountInput
  ): Promise<AppLoginAccount> => {
    if (!canManageAccounts) {
      throw new Error(
        "Hanya akun Superuser yang dapat mengubah detail atau hak akses akun."
      );
    }

    const current = authConfigRef.current;
    const existing = current.accounts.find((acc) => acc.id === accountId);
    if (!existing) {
      throw new Error("Akun login yang dipilih tidak ditemukan.");
    }

    if (existing.role === "superuser" && !isSuperuser) {
      void logActivity({
        category: "ACCOUNT",
        action: "ACCOUNT_UPDATE_DENIED",
        title: "Akses Edit Akun Superuser Ditolak",
        description: `Percobaan mengedit akun Superuser "${existing.username}" ditolak karena belum masuk sebagai akun Superuser.`,
        targetId: existing.id,
      });
      throw new Error("Akun Superuser hanya dapat diedit oleh akun Superuser.");
    }

    const cleanUsername = input.username.trim().slice(0, 80);
    const trimmedPassword = (input.newPassword || "").trim();
    const displayName = (input.displayName ?? existing.displayName).trim().slice(0, 100);
    const roleLabel = (input.roleLabel ?? existing.roleLabel).trim().slice(0, 60);
    const nextRole: AppAccountRole =
      input.role === "superuser" || input.role === "user" ? input.role : existing.role;

    if (nextRole === "superuser" && existing.role !== "superuser" && !isSuperuser) {
      throw new Error(
        "Hanya akun Superuser yang dapat mengubah peran akun menjadi Superuser."
      );
    }

    const existingSorted = [...existing.permissions].sort();
    const requestedPerms = sanitizePermissions(
      input.permissions ?? existing.permissions,
      nextRole
    );
    const requestedSorted = [...requestedPerms].sort();
    const permissionsChanged =
      existingSorted.length !== requestedSorted.length ||
      existingSorted.some((k, idx) => k !== requestedSorted[idx]);

    if (!isSuperuser && permissionsChanged) {
      void logActivity({
        category: "ACCOUNT",
        action: "ACCOUNT_PERMISSION_DENIED",
        title: "Edit Hak Akses Ditolak",
        description: `Percobaan mengubah hak akses akun "${existing.username}" ditolak karena hanya boleh dilakukan oleh akun Superuser.`,
        targetId: existing.id,
      });
      throw new Error("Edit hak akses hanya dapat dilakukan oleh akun Superuser.");
    }

    const nextPermissions =
      nextRole === "superuser"
        ? [...ALL_APP_FEATURE_KEYS]
        : isSuperuser
        ? requestedPerms
        : [...existing.permissions];
    const nextIsActive =
      input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive;

    if (
      isFeatureLocked("SETTINGS_LOGIN_USERNAME") &&
      cleanUsername !== existing.username
    ) {
      throw new Error(
        "Pengaturan ubah username login aplikasi sedang dikunci oleh Developer."
      );
    }

    if (cleanUsername.length < 2) {
      throw new Error("Username minimal 2 karakter.");
    }
    if (/\s/.test(cleanUsername)) {
      throw new Error("Username tidak boleh mengandung spasi.");
    }
    if (
      current.accounts.some(
        (acc) =>
          acc.id !== accountId &&
          acc.username.trim().toLowerCase() === cleanUsername.toLowerCase()
      )
    ) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan oleh akun lain.`);
    }

    const wasActiveSuperuser = existing.isActive && existing.role === "superuser";
    const willBeActiveSuperuser = nextIsActive && nextRole === "superuser";
    if (current.enabled && wasActiveSuperuser && !willBeActiveSuperuser) {
      const otherActiveSuperuser = current.accounts.some(
        (acc) => acc.id !== accountId && acc.isActive && acc.role === "superuser"
      );
      if (!otherActiveSuperuser) {
        throw new Error(
          "Minimal harus ada 1 akun Superuser aktif selama fitur login aplikasi sedang aktif."
        );
      }
    }

    if (current.enabled && !nextIsActive) {
      const otherActive = current.accounts.some(
        (acc) => acc.id !== accountId && acc.isActive
      );
      if (!otherActive) {
        throw new Error(
          "Minimal harus ada 1 akun aktif selama fitur login aplikasi sedang aktif."
        );
      }
    }

    let nextHash = existing.passwordHash;
    let nextSalt = existing.passwordSalt;
    if (trimmedPassword.length > 0) {
      if (trimmedPassword.length < 4) {
        throw new Error("Password baru minimal 4 karakter.");
      }
      const salt = generateAuthSalt(16);
      nextHash = await hashAppLoginPassword(trimmedPassword, salt);
      nextSalt = salt;
    }

    const updatedAccount: AppLoginAccount = {
      ...existing,
      username: cleanUsername,
      displayName,
      roleLabel,
      role: nextRole,
      permissions: nextPermissions,
      passwordHash: nextHash,
      passwordSalt: nextSalt,
      isActive: nextIsActive,
      updatedAt: new Date().toISOString(),
    };

    const nextAccounts = current.accounts.map((acc) =>
      acc.id === accountId ? updatedAccount : acc
    );
    await persistAuthConfig(current.enabled, nextAccounts);

    if (currentUser?.id === accountId) {
      if (!updatedAccount.isActive) {
        setAppSessionToken(null);
        setIsAuthenticated(false);
        setCurrentUser(null);
        setCurrentActivityActor(null);
      } else {
        const updatedSessionUser: AuthenticatedAppUser = {
          id: updatedAccount.id,
          username: updatedAccount.username,
          displayName: updatedAccount.displayName,
          roleLabel: updatedAccount.roleLabel,
          role: updatedAccount.role,
          permissions: updatedAccount.permissions,
        };
        setCurrentUser(updatedSessionUser);
        setCurrentActivityActor(updatedSessionUser);
      }
    }

    const changeNotes: string[] = [];
    if (existing.role !== nextRole) {
      changeNotes.push(
        `Peran diubah ke ${nextRole === "superuser" ? "Superuser" : "Pengguna Standar"}`
      );
    }
    if (nextRole === "user" && isSuperuser) {
      changeNotes.push(`${nextPermissions.length} hak akses fitur`);
    }
    if (trimmedPassword.length > 0) {
      changeNotes.push("password diperbarui");
    }
    if (existing.isActive !== nextIsActive) {
      changeNotes.push(nextIsActive ? "diaktifkan" : "dinonaktifkan");
    }

    void logActivity({
      category: "ACCOUNT",
      action: "ACCOUNT_UPDATED",
      title: "Akun & Hak Akses Diperbarui",
      description: `Akun "${updatedAccount.username}" diperbarui${
        changeNotes.length > 0 ? `: ${changeNotes.join(", ")}` : "."
      }`,
      targetId: updatedAccount.id,
    });

    return updatedAccount;
  };

  const deleteLoginAccount = async (accountId: string): Promise<void> => {
    if (!canManageAccounts) {
      throw new Error("Hanya akun Superuser yang dapat menghapus akun login.");
    }

    const current = authConfigRef.current;
    const existing = current.accounts.find((acc) => acc.id === accountId);
    if (!existing) {
      throw new Error("Akun login tidak ditemukan.");
    }

    if (existing.role === "superuser" && !isSuperuser) {
      void logActivity({
        category: "ACCOUNT",
        action: "ACCOUNT_DELETE_DENIED",
        title: "Akses Hapus Akun Superuser Ditolak",
        description: `Percobaan menghapus akun Superuser "${existing.username}" ditolak karena hanya boleh dilakukan oleh akun Superuser.`,
        targetId: existing.id,
      });
      throw new Error("Akun Superuser hanya dapat dihapus oleh akun Superuser.");
    }

    const remainingAccounts = current.accounts.filter((acc) => acc.id !== accountId);
    const remainingActive = remainingAccounts.filter((acc) => acc.isActive);

    if (current.enabled && remainingActive.length === 0) {
      throw new Error(
        "Tidak dapat menghapus akun aktif terakhir saat fitur login aplikasi sedang aktif. Nonaktifkan fitur login terlebih dahulu."
      );
    }
    if (
      current.enabled &&
      existing.isActive &&
      existing.role === "superuser" &&
      !remainingActive.some((acc) => acc.role === "superuser")
    ) {
      throw new Error(
        "Tidak dapat menghapus akun Superuser aktif terakhir selama fitur login sedang aktif."
      );
    }

    await persistAuthConfig(current.enabled, remainingAccounts);

    void logActivity({
      category: "ACCOUNT",
      action: "ACCOUNT_DELETED",
      title: "Akun Login Dihapus",
      description: `Akun "${existing.username}" (${
        existing.role === "superuser" ? "Superuser" : "Pengguna Standar"
      }) telah dihapus.`,
      targetId: existing.id,
    });

    if (currentUser?.id === accountId) {
      setAppSessionToken(null);
      setIsAuthenticated(false);
      setCurrentUser(null);
      setCurrentActivityActor(null);
    }
  };

  const changeOwnPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<void> => {
    if (!currentUser) {
      throw new Error("Anda belum login ke akun mana pun.");
    }
    const current = authConfigRef.current;
    const existing = current.accounts.find((acc) => acc.id === currentUser.id);
    if (!existing) {
      throw new Error("Data akun Anda tidak ditemukan.");
    }

    const validCurrent = await verifyAppLoginPassword(
      currentPassword,
      existing.passwordSalt,
      existing.passwordHash
    );
    if (!validCurrent) {
      throw new Error("Password saat ini tidak sesuai.");
    }

    const cleanNew = newPassword.trim();
    if (cleanNew.length < 4) {
      throw new Error("Password baru minimal 4 karakter.");
    }

    const salt = generateAuthSalt(16);
    const hash = await hashAppLoginPassword(cleanNew, salt);
    const updatedAccount: AppLoginAccount = {
      ...existing,
      passwordHash: hash,
      passwordSalt: salt,
      updatedAt: new Date().toISOString(),
    };
    const nextAccounts = current.accounts.map((acc) =>
      acc.id === existing.id ? updatedAccount : acc
    );
    await persistAuthConfig(current.enabled, nextAccounts);

    void logActivity({
      category: "AUTH",
      action: "OWN_PASSWORD_CHANGED",
      title: "Password Akun Diperbarui",
      description: `Akun "${existing.username}" memperbarui password loginnya sendiri.`,
      targetId: existing.id,
    });
  };

  return (
    <AuthContext.Provider
      value={{
        authConfig,
        accounts,
        activeAccountCount,
        activeSuperuserCount,
        totalSuperuserCount,
        idleTimeoutMinutes,
        idleTimeoutSeconds,
        idleWarningSeconds,
        idleLockNotice,
        clearIdleLockNotice,
        resetIdleTimer,
        isAuthLoading,
        isLoginRequired,
        isAuthenticated,
        isSuperuser,
        canManageAccounts,
        currentUser,
        shouldShowLoginScreen,
        permissionDeniedFeature,
        openPermissionDeniedModal,
        closePermissionDeniedModal,
        hasPermission,
        login,
        verifySuperuserSession,
        logout,
        setLoginEnabled,
        setIdleTimeoutMinutes,
        setIdleTimeoutSeconds,
        addLoginAccount,
        updateLoginAccount,
        deleteLoginAccount,
        changeOwnPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
