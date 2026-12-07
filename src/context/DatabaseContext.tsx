import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import {
  DatabaseEngineConfig,
  DatabaseProvider,
  DatabaseStatusSummary,
  MigrationDirection,
  MigrationMode,
  MigrationResult,
  MigrationScopes,
} from "../types";
import {
  apiFetch,
  getPreferredAuthToken,
  onSessionTokenChange,
  requestWorkspaceSessionToken,
  setCurrentDatabaseProvider,
} from "../utils/authSessionBridge";
import { logActivity } from "../utils/activityLogger";

const DEFAULT_ENGINE_CONFIG: DatabaseEngineConfig = {
  activeProvider: "firebase",
  updatedAt: new Date(0).toISOString(),
  updatedBy: "system",
};

interface DatabaseContextValue {
  activeProvider: DatabaseProvider;
  engineConfig: DatabaseEngineConfig;
  dbStatus: DatabaseStatusSummary | null;
  isLoadingStatus: boolean;
  isEngineReady: boolean;
  resyncVersion: number;
  triggerDataResync: () => void;
  refreshStatus: (options?: { logCheck?: boolean }) => Promise<DatabaseStatusSummary | null>;
  initializeSupabaseSchema: (params?: {
    target?: "supabase" | "firebase" | "all";
    tables?: string[];
  }) => Promise<{
    ok: boolean;
    message: string;
    createdTables?: string[];
    createdFirebaseDocs?: string[];
  }>;
  switchDatabase: (targetProvider: DatabaseProvider) => Promise<void>;
  migrateDatabase: (params: {
    direction: MigrationDirection;
    mode: MigrationMode;
    scopes: MigrationScopes;
  }) => Promise<MigrationResult>;
}

const DatabaseContext = createContext<DatabaseContextValue | undefined>(undefined);

export const DatabaseProviderComponent: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [engineConfig, setEngineConfig] = useState<DatabaseEngineConfig>(DEFAULT_ENGINE_CONFIG);
  const [isEngineReady, setIsEngineReady] = useState(false);
  const [dbStatus, setDbStatus] = useState<DatabaseStatusSummary | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [resyncVersion, setResyncVersion] = useState(0);

  const activeProvider: DatabaseProvider = engineConfig.activeProvider;
  setCurrentDatabaseProvider(activeProvider);

  const triggerDataResync = useCallback(() => {
    setResyncVersion((v) => v + 1);
  }, []);

  const refreshStatus = useCallback(
    async (options?: { logCheck?: boolean }): Promise<DatabaseStatusSummary | null> => {
      setIsLoadingStatus(true);
      try {
        if (!getPreferredAuthToken()) {
          await requestWorkspaceSessionToken();
        }
        const res = await apiFetch("/api/database/status");
        if (!res.ok) return null;
        const json = (await res.json()) as DatabaseStatusSummary;
        setDbStatus(json);
        if (json.activeProvider === "firebase" || json.activeProvider === "supabase") {
          setCurrentDatabaseProvider(json.activeProvider);
          setEngineConfig((prev) => ({
            activeProvider: json.activeProvider,
            updatedAt: json.updatedAt || prev.updatedAt,
            updatedBy: json.updatedBy || prev.updatedBy,
          }));
        }

        if (options?.logCheck) {
          const sbReadyCount = (json.tableChecks || []).filter((t) => t.exists).length;
          const sbTotal = (json.tableChecks || []).length;
          const fbReadyDocs = (json.firebaseChecks || []).filter(
            (c) => c.kind === "document" && c.exists
          ).length;
          const fbTotalDocs = (json.firebaseChecks || []).filter(
            (c) => c.kind === "document"
          ).length;
          const missingText =
            json.missingTables && json.missingTables.length > 0
              ? ` | Tabel belum ada: ${json.missingTables.join(", ")}`
              : "";
          void logActivity({
            category: "SETTINGS",
            action: "DATABASE_STATUS_CHECKED",
            title: "Pemeriksaan Koneksi & Tabel Database",
            description: `Engine aktif: ${
              json.activeProvider === "supabase" ? "Supabase" : "Firebase"
            } | Firebase: ${
              json.firebaseConnected ? `Terhubung (${fbReadyDocs}/${fbTotalDocs} dokumen dasar)` : "Gangguan"
            } | Supabase: ${
              !json.supabaseConfigured
                ? "Belum dikonfigurasi"
                : json.supabaseConnected
                ? `Terhubung (${sbReadyCount}/${sbTotal} tabel tersedia)`
                : "Gagal terhubung"
            }${missingText}.`,
          });
        }

        return json;
      } catch (err) {
        console.error("Failed refreshing database status:", err);
        return null;
      } finally {
        setIsLoadingStatus(false);
      }
    },
    []
  );

  useEffect(() => {
    const docRef = doc(db, "appConfig", "databaseEngine");
    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<DatabaseEngineConfig>;
          const provider: DatabaseProvider =
            data.activeProvider === "supabase" ? "supabase" : "firebase";
          setCurrentDatabaseProvider(provider);
          setEngineConfig({
            activeProvider: provider,
            updatedAt: data.updatedAt || new Date().toISOString(),
            updatedBy: data.updatedBy || "system",
          });
        } else {
          const initial: DatabaseEngineConfig = {
            activeProvider: "firebase",
            updatedAt: new Date().toISOString(),
            updatedBy: "system",
          };
          setCurrentDatabaseProvider("firebase");
          setEngineConfig(initial);
          setDoc(docRef, initial).catch(() => {});
        }
        setIsEngineReady(true);
      },
      () => {
        setIsEngineReady(true);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    void refreshStatus();
    const unsubToken = onSessionTokenChange(() => {
      void refreshStatus();
    });
    return () => unsubToken();
  }, [refreshStatus]);

  const initializeSupabaseSchema = async (params?: {
    target?: "supabase" | "firebase" | "all";
    tables?: string[];
  }): Promise<{
    ok: boolean;
    message: string;
    createdTables?: string[];
    createdFirebaseDocs?: string[];
  }> => {
    if (!getPreferredAuthToken()) {
      await requestWorkspaceSessionToken();
    }
    const target = params?.target || "supabase";
    const res = await apiFetch("/api/database/init-schema", {
      method: "POST",
      body: JSON.stringify({ target, tables: params?.tables }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      message?: string;
      error?: string;
      createdTables?: string[];
      createdFirebaseDocs?: string[];
    };
    if (!res.ok || !json.ok) {
      const errMsg = json.error || "Gagal menginisialisasi struktur database.";
      void logActivity({
        category: "SETTINGS",
        action: "DATABASE_SCHEMA_INIT_FAILED",
        title: `Inisialisasi Otomatis ${target.toUpperCase()} Gagal`,
        description: errMsg,
      });
      return {
        ok: false,
        message: errMsg,
      };
    }

    const okMsg = json.message || "Struktur database berhasil dibuat.";
    void logActivity({
      category: "SETTINGS",
      action: "DATABASE_SCHEMA_INITIALIZED",
      title: "Struktur Database Dibuat Otomatis",
      description: okMsg,
      targetId: target,
    });
    await refreshStatus();
    return {
      ok: true,
      message: okMsg,
      createdTables: json.createdTables,
      createdFirebaseDocs: json.createdFirebaseDocs,
    };
  };

  const switchDatabase = async (targetProvider: DatabaseProvider): Promise<void> => {
    if (!getPreferredAuthToken()) {
      await requestWorkspaceSessionToken();
    }
    const prevProvider = activeProvider;
    const res = await apiFetch("/api/database/switch", {
      method: "POST",
      body: JSON.stringify({ targetProvider }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      config?: DatabaseEngineConfig;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.config) {
      throw new Error(json.error || "Gagal mengganti engine database.");
    }
    setCurrentDatabaseProvider(json.config.activeProvider);
    setEngineConfig(json.config);
    triggerDataResync();
    await refreshStatus();

    if (prevProvider !== targetProvider) {
      void logActivity({
        category: "SETTINGS",
        action: "DATABASE_SWITCHED",
        title: `Database Aktif Diubah ke ${
          targetProvider === "supabase" ? "Supabase (PostgreSQL)" : "Firebase Firestore"
        }`,
        description: `Mengalihkan penyimpanan utama aplikasi dari ${
          prevProvider === "supabase" ? "Supabase" : "Firebase"
        } ke ${targetProvider === "supabase" ? "Supabase" : "Firebase"}.`,
      });
    }
  };

  const migrateDatabase = async (params: {
    direction: MigrationDirection;
    mode: MigrationMode;
    scopes: MigrationScopes;
  }): Promise<MigrationResult> => {
    if (!getPreferredAuthToken()) {
      await requestWorkspaceSessionToken();
    }
    const res = await apiFetch("/api/database/migrate", {
      method: "POST",
      body: JSON.stringify(params),
    });
    const json = (await res.json()) as MigrationResult & { error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.error || "Migrasi data gagal dijalankan.");
    }
    triggerDataResync();
    await refreshStatus();

    const dirLabel =
      params.direction === "firebase-to-supabase"
        ? "Firebase -> Supabase"
        : "Supabase -> Firebase";
    void logActivity({
      category: "DATA",
      action: "DATABASE_MIGRATED",
      title: `Migrasi Database (${dirLabel})`,
      description: `Mode ${
        params.mode === "replace" ? "Timpa Penuh" : "Gabung (Merge)"
      }: ${json.migrated.invoices} faktur, ${json.migrated.customers} konsumen, ${
        json.migrated.authAccounts
      } akun login, ${json.migrated.activationCodes} kode aktivasi, ${
        json.migrated.activationOrders
      } pesanan, ${json.migrated.activityLogs} log.`,
    });

    return json;
  };

  return (
    <DatabaseContext.Provider
      value={{
        activeProvider,
        engineConfig,
        dbStatus,
        isLoadingStatus,
        isEngineReady,
        resyncVersion,
        triggerDataResync,
        refreshStatus,
        initializeSupabaseSchema,
        switchDatabase,
        migrateDatabase,
      }}
    >
      {children}
    </DatabaseContext.Provider>
  );
};

export function useDatabase(): DatabaseContextValue {
  const ctx = useContext(DatabaseContext);
  if (!ctx) {
    throw new Error("useDatabase must be used within a DatabaseProviderComponent");
  }
  return ctx;
}
