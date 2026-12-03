import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import { AppAuthConfig } from "../types";
import {
  generateAuthSalt,
  hashAppLoginPassword,
  verifyAppLoginPassword,
} from "../utils/developerCrypto";
import { useLicense } from "./LicenseContext";

const AUTH_DOC_PATH = "appConfig/appAuth";
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_COOLDOWN_MS = 30000;

export const DEFAULT_APP_AUTH_CONFIG: AppAuthConfig = {
  enabled: false,
  username: "",
  passwordHash: null,
  passwordSalt: null,
  updatedAt: new Date(0).toISOString(),
};

function mergeAuthConfig(raw: Partial<AppAuthConfig> | undefined): AppAuthConfig {
  if (!raw) return DEFAULT_APP_AUTH_CONFIG;
  return {
    enabled: Boolean(raw.enabled),
    username: typeof raw.username === "string" ? raw.username : "",
    passwordHash: typeof raw.passwordHash === "string" ? raw.passwordHash : null,
    passwordSalt: typeof raw.passwordSalt === "string" ? raw.passwordSalt : null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

export interface SaveAuthSettingsInput {
  enabled: boolean;
  username: string;
  newPassword?: string;
}

interface AuthContextValue {
  authConfig: AppAuthConfig;
  isAuthLoading: boolean;
  hasPasswordConfigured: boolean;
  isLoginRequired: boolean;
  isAuthenticated: boolean;
  shouldShowLoginScreen: boolean;
  login: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }>;
  logout: () => void;
  saveAuthSettings: (input: SaveAuthSettingsInput) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isFeatureLocked } = useLicense();
  const [authConfig, setAuthConfig] = useState<AppAuthConfig>(DEFAULT_APP_AUTH_CONFIG);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  // Session auth state stays strictly in React memory (never persisted to browser storage)
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const failedAttemptsRef = useRef(0);
  const cooldownUntilRef = useRef(0);
  const authConfigRef = useRef(authConfig);
  authConfigRef.current = authConfig;

  useEffect(() => {
    const docRef = doc(db, "appConfig", "appAuth");
    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          setAuthConfig(mergeAuthConfig(snap.data() as Partial<AppAuthConfig>));
        } else {
          const initial: AppAuthConfig = {
            ...DEFAULT_APP_AUTH_CONFIG,
            updatedAt: new Date().toISOString(),
          };
          setAuthConfig(initial);
          setDoc(docRef, initial).catch((err) => {
            console.error("Failed to seed default appAuth config:", err);
          });
        }
        setIsAuthLoading(false);
      },
      (error) => {
        console.error("Auth config sync error:", error);
        setIsAuthLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const hasPasswordConfigured = Boolean(
    authConfig.passwordHash && authConfig.passwordSalt
  );

  const isLoginRequired = useMemo(() => {
    return Boolean(
      authConfig.enabled &&
        authConfig.username.trim().length > 0 &&
        authConfig.passwordHash &&
        authConfig.passwordSalt
    );
  }, [authConfig]);

  const shouldShowLoginScreen = isLoginRequired && !isAuthenticated;

  const login = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }> => {
    const now = Date.now();
    if (cooldownUntilRef.current > now) {
      const secs = Math.ceil((cooldownUntilRef.current - now) / 1000);
      return {
        ok: false,
        cooldownSeconds: secs,
        error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${secs} detik.`,
      };
    }

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      return { ok: false, error: "Username dan password wajib diisi." };
    }

    const cfg = authConfigRef.current;
    const usernameMatches =
      cleanUser.toLowerCase() === cfg.username.trim().toLowerCase();
    const passwordMatches = await verifyAppLoginPassword(
      password,
      cfg.passwordSalt,
      cfg.passwordHash
    );

    if (!usernameMatches || !passwordMatches) {
      failedAttemptsRef.current += 1;
      if (failedAttemptsRef.current >= MAX_LOGIN_ATTEMPTS) {
        cooldownUntilRef.current = Date.now() + LOGIN_COOLDOWN_MS;
        failedAttemptsRef.current = 0;
        return {
          ok: false,
          cooldownSeconds: Math.ceil(LOGIN_COOLDOWN_MS / 1000),
          error: "Percobaan gagal berulang. Akses ditunda 30 detik demi keamanan.",
        };
      }
      return {
        ok: false,
        error: "Username atau password tidak sesuai.",
      };
    }

    failedAttemptsRef.current = 0;
    cooldownUntilRef.current = 0;
    setIsAuthenticated(true);
    return { ok: true };
  };

  const logout = () => {
    setIsAuthenticated(false);
  };

  const saveAuthSettings = async (input: SaveAuthSettingsInput): Promise<void> => {
    const current = authConfigRef.current;
    const nextEnabled = Boolean(input.enabled);
    const nextUsername = input.username.trim().slice(0, 80);
    const trimmedPassword = (input.newPassword || "").trim();

    if (
      isFeatureLocked("SETTINGS_LOGIN_TOGGLE") &&
      nextEnabled !== current.enabled
    ) {
      throw new Error(
        "Fitur aktif / nonaktifkan login aplikasi sedang dikunci oleh Developer."
      );
    }

    if (
      isFeatureLocked("SETTINGS_LOGIN_USERNAME") &&
      nextUsername !== current.username
    ) {
      throw new Error(
        "Pengaturan ubah username login aplikasi sedang dikunci oleh Developer."
      );
    }

    let nextHash = current.passwordHash;
    let nextSalt = current.passwordSalt;

    if (trimmedPassword.length > 0) {
      if (trimmedPassword.length < 4) {
        throw new Error("Password login minimal 4 karakter.");
      }
      const salt = generateAuthSalt(16);
      const hash = await hashAppLoginPassword(trimmedPassword, salt);
      nextSalt = salt;
      nextHash = hash;
    }

    if (nextEnabled) {
      if (!nextUsername) {
        throw new Error(
          "Username login wajib diisi sebelum mengaktifkan fitur login aplikasi."
        );
      }
      if (!nextHash || !nextSalt) {
        throw new Error(
          "Password login wajib diatur sebelum mengaktifkan fitur login aplikasi."
        );
      }
    }

    const nextConfig: AppAuthConfig = {
      enabled: nextEnabled,
      username: nextUsername,
      passwordHash: nextHash,
      passwordSalt: nextSalt,
      updatedAt: new Date().toISOString(),
    };

    try {
      await setDoc(doc(db, "appConfig", "appAuth"), nextConfig);
      setAuthConfig(nextConfig);
      // Keep active session unlocked while editing login settings so user isn't unexpectedly booted
      if (nextEnabled) {
        setIsAuthenticated(true);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, AUTH_DOC_PATH);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        authConfig,
        isAuthLoading,
        hasPasswordConfigured,
        isLoginRequired,
        isAuthenticated,
        shouldShowLoginScreen,
        login,
        logout,
        saveAuthSettings,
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
