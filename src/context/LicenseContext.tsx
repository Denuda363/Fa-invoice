import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";
import { db, handleFirestoreError, OperationType } from "../firebase";
import {
  ActivationCodeRecord,
  ActivationCodeStatus,
  ActivationOrder,
  ActivationPricingPlan,
  AppFeatureKey,
  DeveloperContactConfig,
  DeveloperLicenseConfig,
  DurationUnit,
  GlobalPromoConfig,
  LicenseStatus,
  LockMode,
} from "../types";
import {
  apiFetch,
  requestDeveloperSessionToken,
  setDeveloperSessionToken,
} from "../utils/authSessionBridge";
import {
  generateActivationCodeString,
  hashDeveloperPin,
  normalizeActivationCode,
  verifyDeveloperPin,
} from "../utils/developerCrypto";
import {
  APP_FEATURE_CATALOG,
  calculateDurationDaysApprox,
  calculatePlanPricing,
  DEFAULT_DEVELOPER_CONTACT,
  DEFAULT_DEVELOPER_LICENSE_CONFIG,
  DEFAULT_GLOBAL_PROMO,
  DEFAULT_PRICING_PLANS,
  durationToMs,
  FEATURE_PARENT_MAP,
  formatDurationLabel,
  formatRemainingValidity,
  RemainingValidityInfo,
} from "../utils/licensePricing";
import { logActivity } from "../utils/activityLogger";
import { useDatabase } from "./DatabaseContext";

const LICENSE_CACHE_KEY = "af_faktur_license_config_v1";
const MY_ORDER_IDS_STORAGE_KEY = "af_faktur_my_order_ids_v1";
const USED_CODES_STORAGE_KEY = "af_faktur_used_codes_v1";
const LICENSE_DOC_PATH = "appConfig/developerLicense";
const ACTIVATION_CODES_COLLECTION = "activationCodes";
const ACTIVATION_ORDERS_COLLECTION = "activationOrders";
const MAX_PIN_ATTEMPTS = 5;
const PIN_COOLDOWN_MS = 30000;

function mergeWithDefaults(raw: Partial<DeveloperLicenseConfig> | undefined): DeveloperLicenseConfig {
  const base = DEFAULT_DEVELOPER_LICENSE_CONFIG;
  if (!raw) return base;
  return {
    lockMode: raw.lockMode === "all" || raw.lockMode === "partial" ? raw.lockMode : "none",
    lockedFeatures: Array.isArray(raw.lockedFeatures) ? raw.lockedFeatures : [],
    lockMessage:
      typeof raw.lockMessage === "string" && raw.lockMessage.trim()
        ? raw.lockMessage
        : base.lockMessage,
    licenseStatus: {
      ...base.licenseStatus,
      ...(raw.licenseStatus || {}),
    },
    pricingPlans: Array.isArray(raw.pricingPlans)
      ? raw.pricingPlans
      : DEFAULT_PRICING_PLANS,
    globalPromo: {
      ...DEFAULT_GLOBAL_PROMO,
      ...(raw.globalPromo || {}),
    },
    developerContact: {
      ...DEFAULT_DEVELOPER_CONTACT,
      ...(raw.developerContact || {}),
    },
    autoFulfillOrders: Boolean(raw.autoFulfillOrders),
    customPinHash: raw.customPinHash ?? null,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function loadCachedLicenseConfig(): DeveloperLicenseConfig {
  try {
    const raw = localStorage.getItem(LICENSE_CACHE_KEY);
    if (raw) {
      return mergeWithDefaults(JSON.parse(raw) as Partial<DeveloperLicenseConfig>);
    }
  } catch (e) {
    console.error("Failed to read cached license config:", e);
  }
  return DEFAULT_DEVELOPER_LICENSE_CONFIG;
}

function saveCachedLicenseConfig(cfg: DeveloperLicenseConfig) {
  try {
    localStorage.setItem(LICENSE_CACHE_KEY, JSON.stringify(cfg));
  } catch (e) {
    console.error("Failed to cache license config:", e);
  }
}

function loadMyOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(MY_ORDER_IDS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === "string" && item.length > 0).slice(0, 15);
      }
    }
  } catch (e) {
    console.error("Failed to read stored order IDs:", e);
  }
  return [];
}

function saveMyOrderIds(ids: string[]) {
  try {
    localStorage.setItem(MY_ORDER_IDS_STORAGE_KEY, JSON.stringify(ids.slice(0, 15)));
  } catch (e) {
    console.error("Failed to store order IDs:", e);
  }
}

function loadUsedCodesLocal(): string[] {
  try {
    const raw = localStorage.getItem(USED_CODES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
      }
    }
  } catch (e) {
    console.error("Failed to read used codes cache:", e);
  }
  return [];
}

function saveUsedCodesLocal(codes: string[]) {
  try {
    localStorage.setItem(USED_CODES_STORAGE_KEY, JSON.stringify(codes.slice(0, 100)));
  } catch (e) {
    console.error("Failed to store used codes cache:", e);
  }
}

export interface PurchaseActivationPackageInput {
  planId: string;
  buyerName: string;
  buyerWhatsapp: string;
  buyerEmail: string;
  paymentMethod: string;
  paymentNote: string;
}

export interface CreateActivationCodesInput {
  count: number;
  prefix: string;
  durationType: "timed" | "lifetime";
  durationValue: number;
  durationUnit: DurationUnit;
  planName: string;
  basePrice: number;
  discountPercent: number;
  finalPrice: number;
  promoNote: string;
  buyerNote: string;
}

interface LicenseContextValue {
  config: DeveloperLicenseConfig;
  nowMs: number;
  validityInfo: RemainingValidityInfo;
  isExpired: boolean;
  isFullyLocked: boolean;
  isFeatureLocked: (feature: AppFeatureKey) => boolean;
  lockedFeatureLabels: string[];
  isLicenseLoading: boolean;

  isLicenseModalOpen: boolean;
  licenseModalReason: string | null;
  openLicenseModal: (reason?: string | null) => void;
  closeLicenseModal: () => void;

  isPinModalOpen: boolean;
  isDeveloperUnlocked: boolean;
  isDeveloperConsoleOpen: boolean;
  openDeveloperGate: () => void;
  closePinModal: () => void;
  closeDeveloperConsole: () => void;
  lockDeveloperSession: () => void;
  verifyAndUnlockDeveloper: (
    pin: string
  ) => Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }>;

  redeemActivationCode: (rawCode: string) => Promise<{ ok: boolean; message: string }>;
  isCodeUsed: (code: string | null | undefined) => boolean;
  getIssuedCodeState: (code: string | null | undefined) => "READY" | "USED" | "REVOKED" | "DELETED";

  // User Package Purchase & Order Tracking
  myOrders: ActivationOrder[];
  purchaseActivationPackage: (input: PurchaseActivationPackageInput) => Promise<ActivationOrder>;
  dismissMyOrder: (orderId: string) => void;

  // Developer Console Actions
  activationCodes: ActivationCodeRecord[];
  isLoadingCodes: boolean;
  activationOrders: ActivationOrder[];
  isLoadingOrders: boolean;
  saveLockSettings: (
    lockMode: LockMode,
    lockedFeatures: AppFeatureKey[],
    lockMessage: string
  ) => Promise<void>;
  setManualLicenseValidity: (params: {
    mode: "lifetime" | "timed" | "expired";
    value?: number;
    unit?: DurationUnit;
    customExpiresAt?: string;
    planLabel?: string;
  }) => Promise<void>;
  cancelActiveLicense: (customMessage?: string) => Promise<void>;
  createActivationCodes: (input: CreateActivationCodesInput) => Promise<ActivationCodeRecord[]>;
  setActivationCodeStatus: (
    codeId: string,
    status: Extract<ActivationCodeStatus, "UNUSED" | "REVOKED">
  ) => Promise<void>;
  deleteActivationCode: (codeId: string) => Promise<void>;
  savePricingPlans: (plans: ActivationPricingPlan[]) => Promise<void>;
  saveGlobalPromo: (promo: GlobalPromoConfig) => Promise<void>;
  saveAutoFulfillSetting: (enabled: boolean) => Promise<void>;
  saveDeveloperContact: (contact: DeveloperContactConfig) => Promise<void>;
  approveActivationOrder: (orderId: string, adminNote?: string) => Promise<string>;
  rejectActivationOrder: (orderId: string, adminNote?: string) => Promise<void>;
  deleteActivationOrder: (orderId: string) => Promise<void>;
  changeDeveloperPin: (newPin: string | null) => Promise<void>;
}

const LicenseContext = createContext<LicenseContextValue | undefined>(undefined);

export const LicenseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeProvider, resyncVersion } = useDatabase();
  const [config, setConfig] = useState<DeveloperLicenseConfig>(() => loadCachedLicenseConfig());
  const [isLicenseLoading, setIsLicenseLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [isLicenseModalOpen, setIsLicenseModalOpen] = useState(false);
  const [licenseModalReason, setLicenseModalReason] = useState<string | null>(null);

  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [isDeveloperUnlocked, setIsDeveloperUnlocked] = useState(false);
  const [isDeveloperConsoleOpen, setIsDeveloperConsoleOpen] = useState(false);

  const [activationCodes, setActivationCodes] = useState<ActivationCodeRecord[]>([]);
  const [isLoadingCodes, setIsLoadingCodes] = useState(false);

  const [myOrderIds, setMyOrderIds] = useState<string[]>(() => loadMyOrderIds());
  const [myOrders, setMyOrders] = useState<ActivationOrder[]>([]);
  const [usedCodesLocal, setUsedCodesLocal] = useState<string[]>(() => loadUsedCodesLocal());
  const [issuedCodeStatusMap, setIssuedCodeStatusMap] = useState<
    Record<string, "UNUSED" | "USED" | "REVOKED" | "DELETED">
  >({});
  const [activationOrders, setActivationOrders] = useState<ActivationOrder[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);

  const failedPinAttemptsRef = useRef(0);
  const pinCooldownUntilRef = useRef(0);
  const configRef = useRef(config);
  configRef.current = config;
  const activeProviderRef = useRef(activeProvider);
  activeProviderRef.current = activeProvider;

  const markCodeUsedLocal = (normalizedCode: string) => {
    if (!normalizedCode) return;
    setUsedCodesLocal((prev) => {
      if (prev.includes(normalizedCode)) return prev;
      const next = [normalizedCode, ...prev].slice(0, 100);
      saveUsedCodesLocal(next);
      return next;
    });
    setIssuedCodeStatusMap((prev) =>
      prev[normalizedCode] === "USED" ? prev : { ...prev, [normalizedCode]: "USED" }
    );
  };

  // Tick every 1s when a timed license is counting down so per-second/minute/hour codes update & lock instantaneously
  useEffect(() => {
    const hasTimedExpiry =
      !config.licenseStatus.isLifetime && Boolean(config.licenseStatus.expiresAt);
    const intervalMs = hasTimedExpiry ? 1000 : 30000;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [config.licenseStatus.isLifetime, config.licenseStatus.expiresAt]);

  // Real-time sync appConfig/developerLicense from Firestore when Firebase active
  useEffect(() => {
    if (activeProvider !== "firebase") return;

    setIsLicenseLoading(true);
    const docRef = doc(db, "appConfig", "developerLicense");
    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const merged = mergeWithDefaults(snap.data() as Partial<DeveloperLicenseConfig>);
          saveCachedLicenseConfig(merged);
          setConfig(merged);
        } else {
          const initial = {
            ...DEFAULT_DEVELOPER_LICENSE_CONFIG,
            updatedAt: new Date().toISOString(),
          };
          saveCachedLicenseConfig(initial);
          setConfig(initial);
          setDoc(docRef, initial).catch((err) => {
            console.error("Failed to seed developerLicense:", err);
          });
        }
        setIsLicenseLoading(false);
      },
      (error) => {
        console.error("License Firestore sync error:", error);
        setIsLicenseLoading(false);
      }
    );

    return () => unsubscribe();
  }, [activeProvider, resyncVersion]);

  // Only fetch/listen to full activationCodes collection when Developer Mode is PIN-unlocked (Firebase)
  useEffect(() => {
    if (activeProvider !== "firebase") return;
    if (!isDeveloperUnlocked) {
      setActivationCodes([]);
      return;
    }

    setIsLoadingCodes(true);
    const codesQuery = query(
      collection(db, ACTIVATION_CODES_COLLECTION),
      orderBy("createdAt", "desc")
    );
    const unsubscribe = onSnapshot(
      codesQuery,
      (snap) => {
        const list: ActivationCodeRecord[] = [];
        snap.forEach((docSnap) => {
          list.push(docSnap.data() as ActivationCodeRecord);
        });
        setActivationCodes(list);
        setIsLoadingCodes(false);
      },
      (error) => {
        setIsLoadingCodes(false);
        handleFirestoreError(error, OperationType.LIST, ACTIVATION_CODES_COLLECTION);
      }
    );

    return () => unsubscribe();
  }, [activeProvider, resyncVersion, isDeveloperUnlocked]);

  // Real-time sync ONLY for user's own local order IDs (Firebase)
  useEffect(() => {
    if (activeProvider !== "firebase") return;
    if (myOrderIds.length === 0) {
      setMyOrders([]);
      return;
    }

    const orderMap = new Map<string, ActivationOrder>();
    const unsubs = myOrderIds.map((orderId) =>
      onSnapshot(
        doc(db, ACTIVATION_ORDERS_COLLECTION, orderId),
        (snap) => {
          if (snap.exists()) {
            orderMap.set(orderId, snap.data() as ActivationOrder);
          } else {
            orderMap.delete(orderId);
          }
          const sorted = Array.from(orderMap.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
          setMyOrders(sorted);
        },
        (err) => {
          console.error("Failed listening to user order:", orderId, err);
        }
      )
    );

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [activeProvider, resyncVersion, myOrderIds]);

  // Real-time sync ALL activationOrders ONLY when Developer Mode is PIN-unlocked (Firebase)
  useEffect(() => {
    if (activeProvider !== "firebase") return;
    if (!isDeveloperUnlocked) {
      setActivationOrders([]);
      return;
    }

    setIsLoadingOrders(true);
    const ordersQuery = query(
      collection(db, ACTIVATION_ORDERS_COLLECTION),
      orderBy("createdAt", "desc")
    );
    const unsubscribe = onSnapshot(
      ordersQuery,
      (snap) => {
        const list: ActivationOrder[] = [];
        snap.forEach((docSnap) => {
          list.push(docSnap.data() as ActivationOrder);
        });
        setActivationOrders(list);
        setIsLoadingOrders(false);
      },
      (error) => {
        setIsLoadingOrders(false);
        handleFirestoreError(error, OperationType.LIST, ACTIVATION_ORDERS_COLLECTION);
      }
    );

    return () => unsubscribe();
  }, [activeProvider, resyncVersion, isDeveloperUnlocked]);

  // Watch activationCodes status for user's own issued codes so used codes are hidden in real-time
  const myIssuedCodesKey = useMemo(
    () =>
      myOrders
        .map((o) => (o.status === "APPROVED" && o.issuedCode ? normalizeActivationCode(o.issuedCode) : ""))
        .filter(Boolean)
        .sort()
        .join(","),
    [myOrders]
  );

  useEffect(() => {
    if (activeProvider !== "firebase") return;
    const codes = myIssuedCodesKey ? myIssuedCodesKey.split(",").filter(Boolean) : [];
    if (codes.length === 0) {
      setIssuedCodeStatusMap({});
      return;
    }

    const unsubs = codes.map((code) =>
      onSnapshot(
        doc(db, ACTIVATION_CODES_COLLECTION, code),
        (snap) => {
          const nextStatus: "UNUSED" | "USED" | "REVOKED" | "DELETED" = !snap.exists()
            ? "DELETED"
            : (snap.data() as ActivationCodeRecord).status;
          setIssuedCodeStatusMap((prev) => {
            if (prev[code] === nextStatus) return prev;
            return { ...prev, [code]: nextStatus };
          });
        },
        (err) => {
          console.error("Failed watching issued code status:", code, err);
        }
      )
    );

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [activeProvider, resyncVersion, myIssuedCodesKey]);

  const fetchSupabaseLicenseBundle = useCallback(async () => {
    if (activeProviderRef.current !== "supabase") return;
    try {
      if (isDeveloperUnlocked) {
        setIsLoadingCodes(true);
        setIsLoadingOrders(true);
      }
      const params = new URLSearchParams();
      if (myOrderIds.length > 0) {
        params.set("orderIds", myOrderIds.join(","));
      }
      if (myIssuedCodesKey) {
        params.set("codes", myIssuedCodesKey);
      }
      const res = await apiFetch(`/api/supabase/license-bundle?${params.toString()}`, {
        preferDeveloperToken: isDeveloperUnlocked,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        config?: Partial<DeveloperLicenseConfig> | null;
        myOrders?: ActivationOrder[];
        issuedCodeStatuses?: Record<string, "UNUSED" | "USED" | "REVOKED" | "DELETED">;
        activationCodes?: ActivationCodeRecord[];
        activationOrders?: ActivationOrder[];
      };

      if (json.config) {
        const merged = mergeWithDefaults(json.config);
        saveCachedLicenseConfig(merged);
        setConfig(merged);
      }
      if (Array.isArray(json.myOrders)) {
        setMyOrders(json.myOrders);
      }
      if (json.issuedCodeStatuses) {
        setIssuedCodeStatusMap(json.issuedCodeStatuses);
      }
      if (isDeveloperUnlocked) {
        if (Array.isArray(json.activationCodes)) {
          setActivationCodes(json.activationCodes);
        }
        if (Array.isArray(json.activationOrders)) {
          setActivationOrders(json.activationOrders);
        }
      } else {
        setActivationCodes([]);
        setActivationOrders([]);
      }
    } catch (err) {
      console.error("Failed fetching Supabase license bundle:", err);
    } finally {
      setIsLicenseLoading(false);
      setIsLoadingCodes(false);
      setIsLoadingOrders(false);
    }
  }, [isDeveloperUnlocked, myOrderIds, myIssuedCodesKey]);

  // Supabase mode license sync
  useEffect(() => {
    if (activeProvider !== "supabase") return;

    setIsLicenseLoading(true);
    void fetchSupabaseLicenseBundle();

    const hasPending = myOrders.some((o) => o.status === "PENDING");
    const intervalMs = isDeveloperUnlocked || hasPending ? 5000 : 15000;
    const timer = window.setInterval(() => {
      void fetchSupabaseLicenseBundle();
    }, intervalMs);
    const onFocus = () => void fetchSupabaseLicenseBundle();
    window.addEventListener("focus", onFocus);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [activeProvider, resyncVersion, fetchSupabaseLicenseBundle, isDeveloperUnlocked, myOrders]);

  const usedCodeSet = useMemo(() => {
    const set = new Set<string>();
    usedCodesLocal.forEach((c) => set.add(normalizeActivationCode(c)));
    if (config.licenseStatus.lastActivatedCode) {
      set.add(normalizeActivationCode(config.licenseStatus.lastActivatedCode));
    }
    activationCodes.forEach((rec) => {
      if (rec.status === "USED") {
        set.add(normalizeActivationCode(rec.code));
      }
    });
    Object.entries(issuedCodeStatusMap).forEach(([code, status]) => {
      if (status === "USED") {
        set.add(normalizeActivationCode(code));
      }
    });
    return set;
  }, [usedCodesLocal, config.licenseStatus.lastActivatedCode, activationCodes, issuedCodeStatusMap]);

  const isCodeUsed = (code: string | null | undefined): boolean => {
    if (!code) return false;
    return usedCodeSet.has(normalizeActivationCode(code));
  };

  const getIssuedCodeState = (
    code: string | null | undefined
  ): "READY" | "USED" | "REVOKED" | "DELETED" => {
    if (!code) return "DELETED";
    const norm = normalizeActivationCode(code);
    if (usedCodeSet.has(norm)) return "USED";
    const live = issuedCodeStatusMap[norm];
    if (live === "REVOKED" || live === "DELETED" || live === "USED") {
      return live;
    }
    const devRecord = activationCodes.find((c) => normalizeActivationCode(c.code) === norm);
    if (devRecord) {
      if (devRecord.status === "REVOKED" || devRecord.status === "USED") {
        return devRecord.status;
      }
    }
    return "READY";
  };

  const validityInfo = useMemo(
    () => formatRemainingValidity(config.licenseStatus, nowMs),
    [config.licenseStatus, nowMs]
  );

  const isExpired = validityInfo.isExpired;
  const isFullyLocked = config.lockMode === "all" || isExpired;

  const isFeatureLocked = (feature: AppFeatureKey): boolean => {
    if (isFullyLocked) return true;
    if (config.lockMode === "partial") {
      if (config.lockedFeatures.includes(feature)) return true;
      const parentKey = FEATURE_PARENT_MAP[feature];
      if (parentKey && config.lockedFeatures.includes(parentKey)) return true;
    }
    return false;
  };

  const lockedFeatureLabels = useMemo(() => {
    if (isFullyLocked) {
      return APP_FEATURE_CATALOG.map((f) => f.label);
    }
    if (config.lockMode === "partial") {
      return APP_FEATURE_CATALOG.filter((f) => {
        if (config.lockedFeatures.includes(f.key)) return true;
        const parentKey = FEATURE_PARENT_MAP[f.key];
        return Boolean(parentKey && config.lockedFeatures.includes(parentKey));
      }).map((f) => f.label);
    }
    return [];
  }, [config.lockMode, config.lockedFeatures, isFullyLocked]);

  const openLicenseModal = (reason?: string | null) => {
    setLicenseModalReason(reason || null);
    setIsLicenseModalOpen(true);
  };

  const closeLicenseModal = () => {
    setIsLicenseModalOpen(false);
    setLicenseModalReason(null);
  };

  const openDeveloperGate = () => {
    if (isDeveloperUnlocked) {
      setIsDeveloperConsoleOpen(true);
    } else {
      setIsPinModalOpen(true);
    }
  };

  const closePinModal = () => {
    setIsPinModalOpen(false);
  };

  const closeDeveloperConsole = () => {
    setIsDeveloperConsoleOpen(false);
  };

  const lockDeveloperSession = () => {
    setDeveloperSessionToken(null);
    setIsDeveloperConsoleOpen(false);
    setIsDeveloperUnlocked(false);
    setActivationCodes([]);
    setActivationOrders([]);
    void logActivity({
      category: "AUTH",
      action: "DEV_MODE_LOCKED",
      title: "Sesi Mode Developer Dikunci",
      description: "Pengguna mengunci kembali konsol Mode Developer.",
    });
  };

  const verifyAndUnlockDeveloper = async (
    pin: string
  ): Promise<{ ok: boolean; error?: string; cooldownSeconds?: number }> => {
    const currentNow = Date.now();
    if (pinCooldownUntilRef.current > currentNow) {
      const secs = Math.ceil((pinCooldownUntilRef.current - currentNow) / 1000);
      void logActivity({
        category: "AUTH",
        action: "DEV_MODE_UNLOCK_FAILED",
        title: "Akses Mode Developer Ditolak (Cooldown)",
        description: `Percobaan memasukkan PIN Developer saat cooldown aktif (sisa ${secs} detik).`,
      });
      return {
        ok: false,
        cooldownSeconds: secs,
        error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${secs} detik.`,
      };
    }

    const cleanPin = pin.trim();
    if (!cleanPin) {
      return { ok: false, error: "Masukkan PIN Developer terlebih dahulu." };
    }

    const valid = await verifyDeveloperPin(cleanPin, configRef.current.customPinHash);
    if (!valid) {
      failedPinAttemptsRef.current += 1;
      void logActivity({
        category: "AUTH",
        action: "DEV_MODE_UNLOCK_FAILED",
        title: "PIN Developer Salah",
        description: `Percobaan membuka Mode Developer gagal (percobaan ke-${failedPinAttemptsRef.current}/${MAX_PIN_ATTEMPTS}).`,
      });
      if (failedPinAttemptsRef.current >= MAX_PIN_ATTEMPTS) {
        pinCooldownUntilRef.current = Date.now() + PIN_COOLDOWN_MS;
        failedPinAttemptsRef.current = 0;
        return {
          ok: false,
          cooldownSeconds: Math.ceil(PIN_COOLDOWN_MS / 1000),
          error: "PIN salah berkali-kali. Akses ditunda 30 detik demi keamanan.",
        };
      }
      return {
        ok: false,
        error: "PIN Developer tidak valid.",
      };
    }

    await requestDeveloperSessionToken(cleanPin);
    failedPinAttemptsRef.current = 0;
    pinCooldownUntilRef.current = 0;
    setIsDeveloperUnlocked(true);
    setIsPinModalOpen(false);
    setIsDeveloperConsoleOpen(true);
    void logActivity({
      category: "AUTH",
      action: "DEV_MODE_UNLOCKED",
      title: "Mode Developer Dibuka",
      description: "Verifikasi PIN Developer berhasil dan konsol pengembang dibuka.",
    });
    return { ok: true };
  };

  const persistConfig = async (next: DeveloperLicenseConfig) => {
    const cleanNext: DeveloperLicenseConfig = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    saveCachedLicenseConfig(cleanNext);
    setConfig(cleanNext);

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch("/api/supabase/license/config", {
        method: "PUT",
        preferDeveloperToken: true,
        body: JSON.stringify({ config: cleanNext }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal menyimpan konfigurasi lisensi ke Supabase.");
      }
      return;
    }

    try {
      await setDoc(doc(db, "appConfig", "developerLicense"), cleanNext);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, LICENSE_DOC_PATH);
    }
  };

  const redeemActivationCode = async (
    rawCode: string
  ): Promise<{ ok: boolean; message: string }> => {
    const normalized = normalizeActivationCode(rawCode);
    if (!normalized || normalized.length < 4 || !/^[A-Z0-9_-]+$/.test(normalized)) {
      return {
        ok: false,
        message: "Format kode aktivasi tidak valid. Periksa kembali kode Anda.",
      };
    }

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch("/api/supabase/license/redeem", {
        method: "POST",
        body: JSON.stringify({
          code: normalized,
          fallbackConfig: configRef.current,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        alreadyUsed?: boolean;
        message?: string;
        config?: DeveloperLicenseConfig;
      };
      if (!json.ok) {
        if (json.alreadyUsed) {
          markCodeUsedLocal(normalized);
        }
        void logActivity({
          category: "SETTINGS",
          action: "LICENSE_REDEEM_FAILED",
          title: `Aktivasi Kode Gagal (${normalized})`,
          description: json.message || "Gagal mengaktivasi kode pada Supabase.",
          targetId: normalized,
        });
        return {
          ok: false,
          message: json.message || "Gagal mengaktivasi kode pada Supabase.",
        };
      }
      markCodeUsedLocal(normalized);
      if (json.config) {
        const merged = mergeWithDefaults(json.config);
        saveCachedLicenseConfig(merged);
        setConfig(merged);
      }
      setNowMs(Date.now());
      void fetchSupabaseLicenseBundle();
      void logActivity({
        category: "SETTINGS",
        action: "LICENSE_REDEEM_SUCCESS",
        title: `Aktivasi Lisensi Berhasil (${normalized})`,
        description: `${json.message || "Aktivasi aplikasi berhasil!"} Paket: ${
          json.config?.licenseStatus?.planLabel || "-"
        }.`,
        targetId: normalized,
      });
      return {
        ok: true,
        message: json.message || "Aktivasi aplikasi berhasil!",
      };
    }

    const codeRef = doc(db, ACTIVATION_CODES_COLLECTION, normalized);
    const licenseRef = doc(db, "appConfig", "developerLicense");

    try {
      const txResult = await runTransaction(db, async (tx) => {
        const codeSnap = await tx.get(codeRef);
        if (!codeSnap.exists()) {
          return {
            ok: false as const,
            message: "Kode aktivasi tidak ditemukan. Pastikan penulisan huruf/angka sudah benar.",
          };
        }

        const record = codeSnap.data() as ActivationCodeRecord;
        if (record.status === "USED") {
          return {
            ok: false as const,
            alreadyUsed: true as const,
            message:
              "Kode aktivasi ini sudah pernah digunakan dan tidak dapat digunakan kembali.",
          };
        }
        if (record.status === "REVOKED") {
          return {
            ok: false as const,
            message: "Kode aktivasi ini telah dibatalkan/dinonaktifkan oleh Developer.",
          };
        }

        const licenseSnap = await tx.get(licenseRef);
        const latestConfig = licenseSnap.exists()
          ? mergeWithDefaults(licenseSnap.data() as Partial<DeveloperLicenseConfig>)
          : configRef.current;

        const now = new Date();
        const nowIso = now.toISOString();
        const currentLicense = latestConfig.licenseStatus;
        const isLifetime = record.durationType === "lifetime";
        const effectiveUnit: DurationUnit = record.durationUnit || "days";
        const effectiveValue =
          typeof record.durationValue === "number" && record.durationValue > 0
            ? Math.round(record.durationValue)
            : Math.max(1, Math.round(Number(record.durationDays) || 30));

        let nextExpiresAt: string | null = null;
        let durationMs = 0;

        if (!isLifetime) {
          durationMs = durationToMs(effectiveValue, effectiveUnit);
          const existingExpiryMs = currentLicense.expiresAt
            ? new Date(currentLicense.expiresAt).getTime()
            : 0;
          const baseMs =
            !currentLicense.isLifetime && existingExpiryMs > now.getTime()
              ? existingExpiryMs
              : now.getTime();
          nextExpiresAt = new Date(baseMs + durationMs).toISOString();
        }

        const durLabel = formatDurationLabel(
          record.durationType,
          effectiveValue,
          effectiveUnit,
          record.durationDays
        );

        const nextLicenseStatus: LicenseStatus = {
          isLifetime,
          expiresAt: nextExpiresAt,
          activatedAt: nowIso,
          lastActivatedCode: record.code,
          planLabel: record.planName || (isLifetime ? "Aktivasi Permanen" : `Aktivasi ${durLabel}`),
          durationDays: isLifetime ? null : record.durationDays,
          durationUnit: isLifetime ? null : effectiveUnit,
          durationValue: isLifetime ? null : effectiveValue,
        };

        const nextConfig: DeveloperLicenseConfig = {
          ...latestConfig,
          lockMode: "none",
          lockedFeatures: [],
          licenseStatus: nextLicenseStatus,
          updatedAt: nowIso,
        };

        tx.update(codeRef, {
          status: "USED",
          usedAt: nowIso,
          activatedExpiresAt: nextExpiresAt,
        });
        tx.set(licenseRef, nextConfig);

        return {
          ok: true as const,
          nextConfig,
          durLabel,
          isLifetime,
        };
      });

      if (!txResult.ok) {
        if ("alreadyUsed" in txResult && txResult.alreadyUsed) {
          markCodeUsedLocal(normalized);
        }
        void logActivity({
          category: "SETTINGS",
          action: "LICENSE_REDEEM_FAILED",
          title: `Aktivasi Kode Gagal (${normalized})`,
          description: txResult.message,
          targetId: normalized,
        });
        return { ok: false, message: txResult.message };
      }

      markCodeUsedLocal(normalized);
      saveCachedLicenseConfig(txResult.nextConfig);
      setConfig(txResult.nextConfig);
      setNowMs(Date.now());

      void logActivity({
        category: "SETTINGS",
        action: "LICENSE_REDEEM_SUCCESS",
        title: `Aktivasi Lisensi Berhasil (${normalized})`,
        description: `Paket: ${txResult.nextConfig.licenseStatus.planLabel} (${
          txResult.isLifetime ? "Permanen" : txResult.durLabel
        }). Seluruh fitur aplikasi dibuka.`,
        targetId: normalized,
      });

      return {
        ok: true,
        message: txResult.isLifetime
          ? "Selamat! Aplikasi berhasil diaktivasi secara Permanen dan seluruh fitur telah dibuka."
          : `Aktivasi berhasil! Masa aktif aplikasi diperpanjang ${txResult.durLabel} dan seluruh fitur terbuka.`,
      };
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${ACTIVATION_CODES_COLLECTION}/${normalized}`
      );
    }
  };

  const purchaseActivationPackage = async (
    input: PurchaseActivationPackageInput
  ): Promise<ActivationOrder> => {
    const plan = configRef.current.pricingPlans.find((p) => p.id === input.planId && p.isActive);
    if (!plan) {
      throw new Error("Paket aktivasi yang dipilih tidak tersedia atau sudah dinonaktifkan.");
    }

    const buyerName = input.buyerName.trim().slice(0, 120);
    const buyerWhatsapp = input.buyerWhatsapp.trim().slice(0, 40);
    const buyerEmail = input.buyerEmail.trim().slice(0, 160);
    const paymentNote = input.paymentNote.trim().slice(0, 300);

    const pricing = calculatePlanPricing(plan, configRef.current.globalPromo, Date.now());
    const isFreePackage = pricing.finalPrice === 0;
    const paymentMethod = isFreePackage
      ? "Gratis (Rp 0)"
      : input.paymentMethod.trim().slice(0, 80) || "Transfer Bank";

    if (!buyerName) {
      throw new Error("Nama pembeli atau nama usaha wajib diisi.");
    }
    if (!isFreePackage && !buyerWhatsapp && !buyerEmail) {
      throw new Error("Isi minimal Nomor WhatsApp atau Email agar kode aktivasi dapat dikirim.");
    }

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch("/api/supabase/license/orders", {
        method: "POST",
        body: JSON.stringify({
          planId: input.planId,
          buyerName,
          buyerWhatsapp,
          buyerEmail,
          paymentMethod,
          paymentNote,
          fallbackConfig: configRef.current,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        order?: ActivationOrder;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.order) {
        throw new Error(json.error || "Gagal membuat pesanan paket di Supabase.");
      }
      const nextIds = [json.order.id, ...myOrderIds.filter((id) => id !== json.order!.id)].slice(
        0,
        15
      );
      saveMyOrderIds(nextIds);
      setMyOrderIds(nextIds);
      setMyOrders((prev) => [json.order!, ...prev.filter((o) => o.id !== json.order!.id)]);
      void logActivity({
        category: "SETTINGS",
        action: "LICENSE_ORDER_CREATED",
        title: `Pesanan Paket Aktivasi (${json.order.orderNumber})`,
        description: `Pemesan: ${json.order.buyerName} | Paket: ${json.order.planName} | Harga: Rp ${json.order.finalPrice.toLocaleString(
          "id-ID"
        )} | Status: ${json.order.status}${
          json.order.issuedCode ? ` | Kode otomatis: ${json.order.issuedCode}` : ""
        }.`,
        targetId: json.order.orderNumber,
      });
      return json.order;
    }

    const isLifetime = plan.durationType === "lifetime";
    const durationUnit: DurationUnit = isLifetime ? "days" : plan.durationUnit || "days";
    const durationValue = isLifetime
      ? 0
      : typeof plan.durationValue === "number" && plan.durationValue > 0
      ? Math.round(plan.durationValue)
      : Math.max(1, Math.round(plan.durationDays || 30));
    const durationDays = calculateDurationDaysApprox(
      plan.durationType,
      durationValue,
      durationUnit
    );

    const nowIso = new Date().toISOString();
    const orderId = `ord-${uuidv4().replace(/-/g, "").slice(0, 12)}`;
    const orderNumber = `ORD-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.random()
      .toString(36)
      .substring(2, 5)
      .toUpperCase()}`;
    const promoNote = [plan.promoLabel, pricing.isPromoApplied ? configRef.current.globalPromo.badge : ""]
      .filter(Boolean)
      .join(" + ")
      .slice(0, 150);

    const autoFulfill = isFreePackage || Boolean(configRef.current.autoFulfillOrders);

    if (autoFulfill) {
      const issuedCode = generateActivationCodeString("AF");
      const codeRecord: ActivationCodeRecord = {
        id: issuedCode,
        code: issuedCode,
        durationType: plan.durationType,
        durationDays,
        durationUnit,
        durationValue,
        planName: plan.name.slice(0, 120),
        basePrice: pricing.basePrice,
        discountPercent: pricing.effectiveDiscountPercent,
        finalPrice: pricing.finalPrice,
        promoNote,
        buyerNote: `${buyerName} (${orderNumber})`.slice(0, 150),
        status: "UNUSED",
        createdAt: nowIso,
        usedAt: null,
        activatedExpiresAt: null,
      };
      const orderRecord: ActivationOrder = {
        id: orderId,
        orderNumber,
        planId: plan.id.slice(0, 64),
        planName: plan.name.slice(0, 120),
        durationType: plan.durationType,
        durationDays,
        durationUnit,
        durationValue,
        basePrice: pricing.basePrice,
        discountPercent: pricing.effectiveDiscountPercent,
        finalPrice: pricing.finalPrice,
        promoNote,
        buyerName,
        buyerWhatsapp,
        buyerEmail,
        paymentMethod,
        paymentNote,
        status: "APPROVED",
        issuedCode,
        adminNote: isFreePackage
          ? "Kode aktivasi sekali pakai diterbitkan otomatis (paket gratis Rp 0 tanpa verifikasi)."
          : "Kode aktivasi sekali pakai diterbitkan otomatis setelah pembelian paket.",
        createdAt: nowIso,
        processedAt: nowIso,
      };

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, ACTIVATION_CODES_COLLECTION, issuedCode), codeRecord);
        batch.set(doc(db, ACTIVATION_ORDERS_COLLECTION, orderId), orderRecord);
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, ACTIVATION_ORDERS_COLLECTION);
      }

      const nextIds = [orderId, ...myOrderIds.filter((id) => id !== orderId)].slice(0, 15);
      saveMyOrderIds(nextIds);
      setMyOrderIds(nextIds);
      void logActivity({
        category: "SETTINGS",
        action: "LICENSE_ORDER_CREATED",
        title: `Pesanan Paket Aktivasi (${orderNumber})`,
        description: `Pemesan: ${buyerName} | Paket: ${plan.name} | Harga: Rp ${pricing.finalPrice.toLocaleString(
          "id-ID"
        )} | Status: APPROVED (Otomatis) | Kode: ${issuedCode}.`,
        targetId: orderNumber,
      });
      return orderRecord;
    }

    const pendingOrder: ActivationOrder = {
      id: orderId,
      orderNumber,
      planId: plan.id.slice(0, 64),
      planName: plan.name.slice(0, 120),
      durationType: plan.durationType,
      durationDays,
      durationUnit,
      durationValue,
      basePrice: pricing.basePrice,
      discountPercent: pricing.effectiveDiscountPercent,
      finalPrice: pricing.finalPrice,
      promoNote,
      buyerName,
      buyerWhatsapp,
      buyerEmail,
      paymentMethod,
      paymentNote,
      status: "PENDING",
      issuedCode: null,
      adminNote: "",
      createdAt: nowIso,
      processedAt: null,
    };

    try {
      await setDoc(doc(db, ACTIVATION_ORDERS_COLLECTION, orderId), pendingOrder);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${ACTIVATION_ORDERS_COLLECTION}/${orderId}`);
    }

    const nextIds = [orderId, ...myOrderIds.filter((id) => id !== orderId)].slice(0, 15);
    saveMyOrderIds(nextIds);
    setMyOrderIds(nextIds);
    void logActivity({
      category: "SETTINGS",
      action: "LICENSE_ORDER_CREATED",
      title: `Pesanan Paket Aktivasi (${orderNumber})`,
      description: `Pemesan: ${buyerName} | Paket: ${plan.name} | Harga: Rp ${pricing.finalPrice.toLocaleString(
        "id-ID"
      )} | Metode: ${paymentMethod} | Status: PENDING.`,
      targetId: orderNumber,
    });
    return pendingOrder;
  };

  const dismissMyOrder = (orderId: string) => {
    const nextIds = myOrderIds.filter((id) => id !== orderId);
    saveMyOrderIds(nextIds);
    setMyOrderIds(nextIds);
    setMyOrders((prev) => prev.filter((o) => o.id !== orderId));
  };

  const assertDev = () => {
    if (!isDeveloperUnlocked) {
      throw new Error("Akses ditolak: Mode Developer belum dibuka.");
    }
  };

  const saveLockSettings = async (
    lockMode: LockMode,
    lockedFeatures: AppFeatureKey[],
    lockMessage: string
  ) => {
    assertDev();
    await persistConfig({
      ...configRef.current,
      lockMode,
      lockedFeatures: lockMode === "partial" ? lockedFeatures : [],
      lockMessage: lockMessage.trim() || DEFAULT_DEVELOPER_LICENSE_CONFIG.lockMessage,
    });
    void logActivity({
      category: "SETTINGS",
      action: "DEV_LOCK_SETTINGS_UPDATED",
      title: `Pengaturan Kunci Fitur Developer (${lockMode.toUpperCase()})`,
      description: `Mode kunci: ${lockMode} | Fitur terkunci (${
        lockMode === "partial" ? lockedFeatures.length : lockMode === "all" ? "semua" : 0
      }): ${
        lockMode === "partial" && lockedFeatures.length > 0
          ? lockedFeatures.slice(0, 12).join(", ") +
            (lockedFeatures.length > 12 ? ` (+${lockedFeatures.length - 12} lagi)` : "")
          : "-"
      }.`,
    });
  };

  const setManualLicenseValidity = async (params: {
    mode: "lifetime" | "timed" | "expired";
    value?: number;
    unit?: DurationUnit;
    customExpiresAt?: string;
    planLabel?: string;
  }) => {
    assertDev();
    const now = new Date();
    const nowIso = now.toISOString();
    let nextStatus: LicenseStatus;
    let nextLockMode = configRef.current.lockMode;

    if (params.mode === "lifetime") {
      nextStatus = {
        isLifetime: true,
        expiresAt: null,
        activatedAt: nowIso,
        lastActivatedCode: configRef.current.licenseStatus.lastActivatedCode,
        planLabel: params.planLabel?.trim() || "Lisensi Permanen (Developer)",
        durationDays: null,
        durationUnit: null,
        durationValue: null,
      };
      if (nextLockMode === "all") {
        nextLockMode = "none";
      }
    } else if (params.mode === "expired") {
      nextStatus = {
        isLifetime: false,
        expiresAt: new Date(now.getTime() - 60000).toISOString(),
        activatedAt: configRef.current.licenseStatus.activatedAt,
        lastActivatedCode: configRef.current.licenseStatus.lastActivatedCode,
        planLabel: params.planLabel?.trim() || "Masa Aktif Berakhir",
        durationDays: 0,
        durationUnit: "seconds",
        durationValue: 0,
      };
    } else {
      const unit: DurationUnit = params.unit || "days";
      const val = Math.max(1, Math.round(params.value || 30));
      let expiryDate: Date;
      let daysApprox: number;
      let effectiveVal = val;
      let effectiveUnit = unit;

      if (params.customExpiresAt) {
        const parsed = new Date(params.customExpiresAt);
        expiryDate = Number.isNaN(parsed.getTime())
          ? new Date(now.getTime() + durationToMs(val, unit))
          : parsed;
        const diffMs = Math.max(1000, expiryDate.getTime() - now.getTime());
        daysApprox = Math.round((diffMs / 86400000) * 10000) / 10000;
        effectiveUnit = "hours";
        effectiveVal = Math.max(1, Math.ceil(diffMs / 3600000));
      } else {
        const ms = durationToMs(val, unit);
        expiryDate = new Date(now.getTime() + ms);
        daysApprox = Math.round((ms / 86400000) * 10000) / 10000;
      }

      const durText = formatDurationLabel("timed", effectiveVal, effectiveUnit, daysApprox);

      nextStatus = {
        isLifetime: false,
        expiresAt: expiryDate.toISOString(),
        activatedAt: nowIso,
        lastActivatedCode: configRef.current.licenseStatus.lastActivatedCode,
        planLabel: params.planLabel?.trim() || `Paket Berjangka (${durText})`,
        durationDays: daysApprox,
        durationUnit: effectiveUnit,
        durationValue: effectiveVal,
      };
      if (nextLockMode === "all" && expiryDate.getTime() > now.getTime()) {
        nextLockMode = "none";
      }
    }

    await persistConfig({
      ...configRef.current,
      lockMode: nextLockMode,
      licenseStatus: nextStatus,
    });
    setNowMs(Date.now());
    void logActivity({
      category: "SETTINGS",
      action: "DEV_VALIDITY_UPDATED",
      title: `Masa Aktif Lisensi Diubah (${nextStatus.planLabel})`,
      description: `Mode: ${params.mode} | Berlaku s/d: ${
        nextStatus.isLifetime ? "Permanen" : nextStatus.expiresAt || "Berakhir"
      }.`,
    });
  };

  const cancelActiveLicense = async (customMessage?: string) => {
    assertDev();
    const nowIso = new Date().toISOString();
    const revokeMsg =
      customMessage?.trim() ||
      "Aktivasi aplikasi yang sedang berjalan telah dibatalkan oleh Developer. Silakan hubungi Developer atau gunakan kode aktivasi baru yang masih berlaku.";

    await persistConfig({
      ...configRef.current,
      lockMode: "all",
      lockedFeatures: [],
      lockMessage: revokeMsg,
      licenseStatus: {
        isLifetime: false,
        expiresAt: null,
        activatedAt: configRef.current.licenseStatus.activatedAt,
        lastActivatedCode: configRef.current.licenseStatus.lastActivatedCode,
        planLabel: "Aktivasi Dibatalkan oleh Developer",
        durationDays: 0,
        durationUnit: null,
        durationValue: null,
      },
      updatedAt: nowIso,
    });
    setNowMs(Date.now());
    void logActivity({
      category: "SETTINGS",
      action: "DEV_LICENSE_REVOKED",
      title: "Aktivasi Aplikasi Dibatalkan oleh Developer",
      description: `Aplikasi dikunci penuh (lockMode: all). Pesan: ${revokeMsg.slice(0, 200)}`,
    });
  };

  const createActivationCodes = async (
    input: CreateActivationCodesInput
  ): Promise<ActivationCodeRecord[]> => {
    assertDev();
    const count = Math.min(20, Math.max(1, Math.round(input.count || 1)));
    const created: ActivationCodeRecord[] = [];
    const nowIso = new Date().toISOString();
    const batch = writeBatch(db);
    const seen = new Set(activationCodes.map((c) => c.id));

    const isLifetime = input.durationType === "lifetime";
    const unit: DurationUnit = input.durationUnit || "days";
    const val = isLifetime ? 0 : Math.max(1, Math.round(input.durationValue || 1));
    const daysApprox = calculateDurationDaysApprox(input.durationType, val, unit);
    const durLabel = formatDurationLabel(input.durationType, val, unit, daysApprox);

    for (let i = 0; i < count; i++) {
      let code = generateActivationCodeString(input.prefix);
      let guard = 0;
      while (seen.has(code) && guard < 10) {
        code = generateActivationCodeString(input.prefix);
        guard++;
      }
      seen.add(code);

      const record: ActivationCodeRecord = {
        id: code,
        code,
        durationType: input.durationType,
        durationDays: daysApprox,
        durationUnit: isLifetime ? "days" : unit,
        durationValue: val,
        planName:
          input.planName.trim().slice(0, 120) ||
          (isLifetime ? "Lisensi Permanen" : `Berjangka ${durLabel}`),
        basePrice: Math.max(0, Math.round(input.basePrice || 0)),
        discountPercent: Math.min(100, Math.max(0, Number(input.discountPercent) || 0)),
        finalPrice: Math.max(0, Math.round(input.finalPrice || 0)),
        promoNote: input.promoNote.trim().slice(0, 150),
        buyerNote: input.buyerNote.trim().slice(0, 150),
        status: "UNUSED",
        createdAt: nowIso,
        usedAt: null,
        activatedExpiresAt: null,
      };
      created.push(record);
      if (activeProviderRef.current !== "supabase") {
        batch.set(doc(db, ACTIVATION_CODES_COLLECTION, record.id), record);
      }
    }

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch("/api/supabase/license/codes", {
        method: "POST",
        preferDeveloperToken: true,
        body: JSON.stringify({ records: created }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal membuat kode aktivasi di Supabase.");
      }
      setActivationCodes((prev) => [...created, ...prev]);
      void logActivity({
        category: "SETTINGS",
        action: "DEV_CODES_CREATED",
        title: `Buat ${created.length} Kode Aktivasi Baru`,
        description: `Paket: ${created[0]?.planName || "-"} (${durLabel}) | Kode: ${created
          .slice(0, 3)
          .map((c) => c.code)
          .join(", ")}${created.length > 3 ? ` (+${created.length - 3} lainnya)` : ""}.`,
        targetId: created[0]?.code || "",
      });
      return created;
    }

    try {
      await batch.commit();
      void logActivity({
        category: "SETTINGS",
        action: "DEV_CODES_CREATED",
        title: `Buat ${created.length} Kode Aktivasi Baru`,
        description: `Paket: ${created[0]?.planName || "-"} (${durLabel}) | Kode: ${created
          .slice(0, 3)
          .map((c) => c.code)
          .join(", ")}${created.length > 3 ? ` (+${created.length - 3} lainnya)` : ""}.`,
        targetId: created[0]?.code || "",
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, ACTIVATION_CODES_COLLECTION);
    }
    return created;
  };

  const setActivationCodeStatus = async (
    codeId: string,
    status: Extract<ActivationCodeStatus, "UNUSED" | "REVOKED">
  ) => {
    assertDev();
    const existing = activationCodes.find((c) => c.id === codeId);
    if (existing?.status === "USED") {
      throw new Error("Kode aktivasi yang sudah dipakai tidak dapat digunakan kembali.");
    }

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch(`/api/supabase/license/codes/${encodeURIComponent(codeId)}`, {
        method: "PATCH",
        preferDeveloperToken: true,
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal memperbarui status kode di Supabase.");
      }
      setActivationCodes((prev) =>
        prev.map((c) => (c.id === codeId ? { ...c, status } : c))
      );
      void logActivity({
        category: "SETTINGS",
        action: "DEV_CODE_STATUS_UPDATED",
        title: `Status Kode ${codeId} Diubah ke ${status}`,
        description: `Kode aktivasi ${codeId} diubah statusnya menjadi ${status}.`,
        targetId: codeId,
      });
      return;
    }

    try {
      await updateDoc(doc(db, ACTIVATION_CODES_COLLECTION, codeId), { status });
      void logActivity({
        category: "SETTINGS",
        action: "DEV_CODE_STATUS_UPDATED",
        title: `Status Kode ${codeId} Diubah ke ${status}`,
        description: `Kode aktivasi ${codeId} diubah statusnya menjadi ${status}.`,
        targetId: codeId,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${ACTIVATION_CODES_COLLECTION}/${codeId}`);
    }
  };

  const deleteActivationCode = async (codeId: string) => {
    assertDev();

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch(`/api/supabase/license/codes/${encodeURIComponent(codeId)}`, {
        method: "DELETE",
        preferDeveloperToken: true,
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal menghapus kode dari Supabase.");
      }
      setActivationCodes((prev) => prev.filter((c) => c.id !== codeId));
      void logActivity({
        category: "DATA",
        action: "DEV_CODE_DELETED",
        title: `Hapus Kode Aktivasi (${codeId})`,
        description: `Developer menghapus kode aktivasi ${codeId}.`,
        targetId: codeId,
      });
      return;
    }

    try {
      await deleteDoc(doc(db, ACTIVATION_CODES_COLLECTION, codeId));
      void logActivity({
        category: "DATA",
        action: "DEV_CODE_DELETED",
        title: `Hapus Kode Aktivasi (${codeId})`,
        description: `Developer menghapus kode aktivasi ${codeId}.`,
        targetId: codeId,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${ACTIVATION_CODES_COLLECTION}/${codeId}`);
    }
  };

  const savePricingPlans = async (plans: ActivationPricingPlan[]) => {
    assertDev();
    const sliced = plans.slice(0, 30);
    await persistConfig({
      ...configRef.current,
      pricingPlans: sliced,
    });
    const activeCount = sliced.filter((p) => p.isActive).length;
    void logActivity({
      category: "SETTINGS",
      action: "DEV_PRICING_UPDATED",
      title: `Daftar Paket Harga Lisensi Diperbarui (${sliced.length} Paket)`,
      description: `Menyimpan ${sliced.length} paket harga (${activeCount} aktif).`,
    });
  };

  const saveGlobalPromo = async (promo: GlobalPromoConfig) => {
    assertDev();
    await persistConfig({
      ...configRef.current,
      globalPromo: {
        active: Boolean(promo.active),
        title: promo.title.trim().slice(0, 120),
        badge: promo.badge.trim().slice(0, 60),
        discountPercent: Math.min(100, Math.max(0, Number(promo.discountPercent) || 0)),
        endDate: promo.endDate.trim().slice(0, 32),
        note: promo.note.trim().slice(0, 300),
      },
    });
    void logActivity({
      category: "SETTINGS",
      action: "DEV_PROMO_UPDATED",
      title: `Pengaturan Promo Global ${promo.active ? "Diaktifkan" : "Dinonaktifkan"}`,
      description: `Promo "${promo.title.trim() || "-"}" | Diskon ${promo.discountPercent || 0}% | S/d ${
        promo.endDate || "-"
      }.`,
    });
  };

  const saveDeveloperContact = async (contact: DeveloperContactConfig) => {
    assertDev();
    await persistConfig({
      ...configRef.current,
      developerContact: {
        displayName: contact.displayName.trim().slice(0, 100) || "Denuda (Developer)",
        email: contact.email.trim().slice(0, 160),
        whatsapp: contact.whatsapp.trim().slice(0, 40),
        paymentNote: contact.paymentNote.trim().slice(0, 400),
      },
    });
    void logActivity({
      category: "SETTINGS",
      action: "DEV_CONTACT_UPDATED",
      title: "Kontak & Info Pembayaran Developer Diperbarui",
      description: `Nama: ${contact.displayName.trim() || "Denuda"} | WA: ${
        contact.whatsapp.trim() || "-"
      } | Email: ${contact.email.trim() || "-"}.`,
    });
  };

  const saveAutoFulfillSetting = async (enabled: boolean) => {
    assertDev();
    await persistConfig({
      ...configRef.current,
      autoFulfillOrders: Boolean(enabled),
    });
    void logActivity({
      category: "SETTINGS",
      action: "DEV_AUTO_FULFILL_UPDATED",
      title: `Auto-Terbit Kode Aktivasi ${enabled ? "Diaktifkan" : "Dinonaktifkan"}`,
      description: enabled
        ? "Pesanan paket baru akan langsung menerbitkan kode aktivasi otomatis."
        : "Pesanan paket berbayar membutuhkan verifikasi manual Developer.",
    });
  };

  const approveActivationOrder = async (
    orderId: string,
    adminNote?: string
  ): Promise<string> => {
    assertDev();

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch(
        `/api/supabase/license/orders/${encodeURIComponent(orderId)}`,
        {
          method: "PATCH",
          preferDeveloperToken: true,
          body: JSON.stringify({ action: "approve", adminNote }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        issuedCode?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.issuedCode) {
        throw new Error(json.error || "Gagal menyetujui pesanan di Supabase.");
      }
      void fetchSupabaseLicenseBundle();
      void logActivity({
        category: "SETTINGS",
        action: "DEV_ORDER_APPROVED",
        title: `Pesanan Aktivasi Disetujui (${orderId})`,
        description: `Kode diterbitkan: ${json.issuedCode}. Catatan: ${adminNote?.trim() || "-"}`,
        targetId: orderId,
      });
      return json.issuedCode;
    }

    const orderRef = doc(db, ACTIVATION_ORDERS_COLLECTION, orderId);

    try {
      const issuedCode = await runTransaction(db, async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists()) {
          throw new Error("Data pesanan tidak ditemukan.");
        }
        const order = orderSnap.data() as ActivationOrder;
        if (order.status !== "PENDING") {
          throw new Error("Pesanan ini sudah diproses sebelumnya.");
        }

        let code = generateActivationCodeString("AF");
        let codeRef = doc(db, ACTIVATION_CODES_COLLECTION, code);
        let existingCodeSnap = await tx.get(codeRef);
        let guard = 0;
        while (existingCodeSnap.exists() && guard < 8) {
          code = generateActivationCodeString("AF");
          codeRef = doc(db, ACTIVATION_CODES_COLLECTION, code);
          existingCodeSnap = await tx.get(codeRef);
          guard++;
        }

        const nowIso = new Date().toISOString();
        const codeRecord: ActivationCodeRecord = {
          id: code,
          code,
          durationType: order.durationType,
          durationDays: order.durationDays,
          durationUnit: order.durationUnit,
          durationValue: order.durationValue,
          planName: order.planName,
          basePrice: order.basePrice,
          discountPercent: order.discountPercent,
          finalPrice: order.finalPrice,
          promoNote: order.promoNote,
          buyerNote: `${order.buyerName} (${order.orderNumber})`.slice(0, 150),
          status: "UNUSED",
          createdAt: nowIso,
          usedAt: null,
          activatedExpiresAt: null,
        };

        tx.set(codeRef, codeRecord);
        tx.update(orderRef, {
          status: "APPROVED",
          issuedCode: code,
          adminNote: (
            adminNote?.trim() ||
            "Pembayaran terverifikasi. Silakan gunakan kode aktivasi di atas."
          ).slice(0, 300),
          processedAt: nowIso,
        });

        return code;
      });
      void logActivity({
        category: "SETTINGS",
        action: "DEV_ORDER_APPROVED",
        title: `Pesanan Aktivasi Disetujui (${orderId})`,
        description: `Kode diterbitkan: ${issuedCode}. Catatan: ${adminNote?.trim() || "-"}`,
        targetId: orderId,
      });
      return issuedCode;
    } catch (error) {
      if (error instanceof Error && (error.message.includes("tidak ditemukan") || error.message.includes("sudah diproses"))) {
        throw error;
      }
      handleFirestoreError(error, OperationType.UPDATE, `${ACTIVATION_ORDERS_COLLECTION}/${orderId}`);
    }
  };

  const rejectActivationOrder = async (orderId: string, adminNote?: string) => {
    assertDev();

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch(
        `/api/supabase/license/orders/${encodeURIComponent(orderId)}`,
        {
          method: "PATCH",
          preferDeveloperToken: true,
          body: JSON.stringify({ action: "reject", adminNote }),
        }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal menolak pesanan di Supabase.");
      }
      void fetchSupabaseLicenseBundle();
      void logActivity({
        category: "SETTINGS",
        action: "DEV_ORDER_REJECTED",
        title: `Pesanan Aktivasi Ditolak (${orderId})`,
        description: `Alasan: ${adminNote?.trim() || "Bukti pembayaran belum sesuai."}`,
        targetId: orderId,
      });
      return;
    }

    try {
      await updateDoc(doc(db, ACTIVATION_ORDERS_COLLECTION, orderId), {
        status: "REJECTED",
        adminNote: (
          adminNote?.trim() || "Pesanan ditolak atau bukti pembayaran belum sesuai."
        ).slice(0, 300),
        processedAt: new Date().toISOString(),
      });
      void logActivity({
        category: "SETTINGS",
        action: "DEV_ORDER_REJECTED",
        title: `Pesanan Aktivasi Ditolak (${orderId})`,
        description: `Alasan: ${adminNote?.trim() || "Bukti pembayaran belum sesuai."}`,
        targetId: orderId,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${ACTIVATION_ORDERS_COLLECTION}/${orderId}`);
    }
  };

  const deleteActivationOrder = async (orderId: string) => {
    assertDev();

    if (activeProviderRef.current === "supabase") {
      const res = await apiFetch(
        `/api/supabase/license/orders/${encodeURIComponent(orderId)}`,
        {
          method: "DELETE",
          preferDeveloperToken: true,
        }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Gagal menghapus pesanan di Supabase.");
      }
      setActivationOrders((prev) => prev.filter((o) => o.id !== orderId));
      void logActivity({
        category: "DATA",
        action: "DEV_ORDER_DELETED",
        title: `Pesanan Aktivasi Dihapus (${orderId})`,
        description: `Developer menghapus data pesanan ${orderId}.`,
        targetId: orderId,
      });
      return;
    }

    try {
      await deleteDoc(doc(db, ACTIVATION_ORDERS_COLLECTION, orderId));
      void logActivity({
        category: "DATA",
        action: "DEV_ORDER_DELETED",
        title: `Pesanan Aktivasi Dihapus (${orderId})`,
        description: `Developer menghapus data pesanan ${orderId}.`,
        targetId: orderId,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${ACTIVATION_ORDERS_COLLECTION}/${orderId}`);
    }
  };

  const changeDeveloperPin = async (newPin: string | null) => {
    assertDev();
    const customPinHash = newPin && newPin.trim() ? await hashDeveloperPin(newPin.trim()) : null;
    await persistConfig({
      ...configRef.current,
      customPinHash,
    });
    void logActivity({
      category: "ACCOUNT",
      action: "DEV_PIN_CHANGED",
      title: customPinHash ? "PIN Mode Developer Diperbarui" : "PIN Mode Developer Direset ke Bawaan",
      description: customPinHash
        ? "Developer menetapkan PIN akses kustom baru."
        : "Developer mereset PIN kembali ke konfigurasi standar.",
    });
  };

  return (
    <LicenseContext.Provider
      value={{
        config,
        nowMs,
        validityInfo,
        isExpired,
        isFullyLocked,
        isFeatureLocked,
        lockedFeatureLabels,
        isLicenseLoading,
        isLicenseModalOpen,
        licenseModalReason,
        openLicenseModal,
        closeLicenseModal,
        isPinModalOpen,
        isDeveloperUnlocked,
        isDeveloperConsoleOpen,
        openDeveloperGate,
        closePinModal,
        closeDeveloperConsole,
        lockDeveloperSession,
        verifyAndUnlockDeveloper,
        redeemActivationCode,
        isCodeUsed,
        getIssuedCodeState,
        myOrders,
        purchaseActivationPackage,
        dismissMyOrder,
        activationCodes,
        isLoadingCodes,
        activationOrders,
        isLoadingOrders,
        saveLockSettings,
        setManualLicenseValidity,
        cancelActiveLicense,
        createActivationCodes,
        setActivationCodeStatus,
        deleteActivationCode,
        savePricingPlans,
        saveGlobalPromo,
        saveAutoFulfillSetting,
        saveDeveloperContact,
        approveActivationOrder,
        rejectActivationOrder,
        deleteActivationOrder,
        changeDeveloperPin,
      }}
    >
      {children}
    </LicenseContext.Provider>
  );
};

export function useLicense(): LicenseContextValue {
  const ctx = useContext(LicenseContext);
  if (!ctx) {
    throw new Error("useLicense must be used within a LicenseProvider");
  }
  return ctx;
}
