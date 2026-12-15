import React, { useEffect, useMemo, useState } from "react";
import {
  ShieldCheck,
  Lock,
  Unlock,
  KeyRound,
  Tag,
  PhoneCall,
  Mail,
  MessageCircle,
  Plus,
  Copy,
  Check,
  Trash2,
  Ban,
  RotateCcw,
  CalendarClock,
  Infinity as InfinityIcon,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Search,
  LogOut,
  X,
  Percent,
  Layers,
  ShieldOff,
  ShoppingBag,
  Zap,
  XCircle,
  ArrowUp,
  ArrowDown,
  Crown,
  Bug,
  ShieldAlert,
} from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { useLicense } from "../context/LicenseContext";
import {
  ActivationCodeRecord,
  ActivationOrder,
  ActivationPricingPlan,
  AppFeatureKey,
  DeveloperContactConfig,
  DurationUnit,
  GlobalPromoConfig,
  LockMode,
  SecurityAuditQuickAction,
} from "../types";
import {
  APP_FEATURE_CATALOG,
  buildEmailPurchaseUrl,
  buildWhatsAppPurchaseUrl,
  calculateDurationDaysApprox,
  calculatePlanPricing,
  FEATURE_CATEGORY_ORDER,
  FEATURE_PARENT_MAP,
  FeatureCategory,
  formatDurationLabel,
  formatIndonesianDateTime,
  formatPackageCategoryBadge,
} from "../utils/licensePricing";
import { normalizeActivationCode } from "../utils/developerCrypto";
import { formatCurrency } from "../utils";
import { DeveloperErrorLogPanel } from "./DeveloperErrorLogPanel";
import { DeveloperSecurityAuditPanel } from "./DeveloperSecurityAuditPanel";
import { fetchAllErrorLogs, onErrorLogsChanged } from "../utils/errorLogger";

type DevTab = "lock" | "orders" | "codes" | "pricing" | "contact" | "errors" | "security";

export function DeveloperModeModal() {
  const {
    config,
    nowMs,
    validityInfo,
    isDeveloperUnlocked,
    isDeveloperConsoleOpen,
    closeDeveloperConsole,
    lockDeveloperSession,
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
    isCodeUsed,
  } = useLicense();

  const [activeTab, setActiveTab] = useState<DevTab>("lock");
  const [openErrorCount, setOpenErrorCount] = useState(0);
  const [securityIssueCount, setSecurityIssueCount] = useState(0);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Tab 1: Lock, Validity & Active License Revocation state
  const [lockMode, setLockMode] = useState<LockMode>(config.lockMode);
  const [lockedFeatures, setLockedFeatures] = useState<AppFeatureKey[]>(config.lockedFeatures);
  const [featureSearch, setFeatureSearch] = useState("");
  const [lockMessage, setLockMessage] = useState(config.lockMessage);
  const [manualDurationValue, setManualDurationValue] = useState("30");
  const [manualDurationUnit, setManualDurationUnit] = useState<DurationUnit>("days");
  const [customExpiryDateInput, setCustomExpiryDateInput] = useState("");
  const [manualPlanLabel, setManualPlanLabel] = useState("");
  const [confirmCancelActive, setConfirmCancelActive] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Tab 2: Activation Code Generator state
  const [selectedPlanId, setSelectedPlanId] = useState<string>("custom");
  const [codeDurationType, setCodeDurationType] = useState<"timed" | "lifetime">("timed");
  const [codeDurationValue, setCodeDurationValue] = useState("30");
  const [codeDurationUnit, setCodeDurationUnit] = useState<DurationUnit>("days");
  const [codePrefix, setCodePrefix] = useState("AF");
  const [codeBatchCount, setCodeBatchCount] = useState("1");
  const [codeBasePrice, setCodeBasePrice] = useState("150000");
  const [codeDiscountPercent, setCodeDiscountPercent] = useState("0");
  const [codePromoNote, setCodePromoNote] = useState("");
  const [codeBuyerNote, setCodeBuyerNote] = useState("");
  const [codePlanName, setCodePlanName] = useState("Paket 30 Hari");
  const [codeFilter, setCodeFilter] = useState<"ALL" | "UNUSED" | "USED" | "REVOKED">("ALL");
  const [codeSearch, setCodeSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Tab 3: Pricing, Promo & Auto-Fulfill state
  const [globalPromo, setGlobalPromo] = useState<GlobalPromoConfig>(config.globalPromo);
  const [pricingPlans, setPricingPlans] = useState<ActivationPricingPlan[]>(config.pricingPlans);
  const [autoFulfillOrders, setAutoFulfillOrders] = useState<boolean>(
    Boolean(config.autoFulfillOrders)
  );

  // Tab Orders: Incoming package purchase orders state
  const [orderFilter, setOrderFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("ALL");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);

  // Tab 4: Contact & PIN rotation state
  const [contact, setContact] = useState<DeveloperContactConfig>(config.developerContact);
  const [newPin1, setNewPin1] = useState("");
  const [newPin2, setNewPin2] = useState("");

  useEffect(() => {
    if (!isDeveloperConsoleOpen) return;
    setLockMode(config.lockMode);
    setLockedFeatures(config.lockedFeatures);
    setLockMessage(config.lockMessage);
    setGlobalPromo(config.globalPromo);
    setPricingPlans(config.pricingPlans);
    setAutoFulfillOrders(Boolean(config.autoFulfillOrders));
    setContact(config.developerContact);
    setConfirmCancelActive(false);

    let cancelled = false;
    const syncErrBadge = async () => {
      try {
        const res = await fetchAllErrorLogs(200);
        if (!cancelled) {
          setOpenErrorCount(res.logs.filter((l) => l.status === "OPEN").length);
        }
      } catch {
        // ignore
      }
    };
    void syncErrBadge();
    const unsubErr = onErrorLogsChanged(() => void syncErrBadge());
    return () => {
      cancelled = true;
      unsubErr();
    };
  }, [isDeveloperConsoleOpen, config]);

  const notify = (type: "success" | "error", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleSecurityQuickAction = (action: SecurityAuditQuickAction) => {
    if (action === "dev-pin") {
      setActiveTab("contact");
      return;
    }
    if (action === "dev-errors") {
      setActiveTab("errors");
      return;
    }
    if (action === "app-security" || action === "database-settings") {
      window.dispatchEvent(new CustomEvent("af_faktur_navigate_view", { detail: "SETTINGS" }));
      closeDeveloperConsole();
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      notify("error", "Gagal menyalin ke clipboard.");
    }
  };

  const isOrderIssuedCodeUsed = (issuedCode: string | null): boolean => {
    if (!issuedCode) return false;
    const norm = normalizeActivationCode(issuedCode);
    const match = activationCodes.find((c) => normalizeActivationCode(c.code) === norm);
    if (match) return match.status === "USED";
    return isCodeUsed(issuedCode);
  };

  const filteredCodes = useMemo(() => {
    const q = codeSearch.trim().toLowerCase();
    return activationCodes.filter((c) => {
      if (codeFilter !== "ALL" && c.status !== codeFilter) return false;
      if (!q) return true;
      return (
        (c.status !== "USED" && c.code.toLowerCase().includes(q)) ||
        c.planName.toLowerCase().includes(q) ||
        c.buyerNote.toLowerCase().includes(q) ||
        c.promoNote.toLowerCase().includes(q)
      );
    });
  }, [activationCodes, codeFilter, codeSearch]);

  const codeStats = useMemo(() => {
    const unused = activationCodes.filter((c) => c.status === "UNUSED").length;
    const used = activationCodes.filter((c) => c.status === "USED").length;
    const revoked = activationCodes.filter((c) => c.status === "REVOKED").length;
    return { total: activationCodes.length, unused, used, revoked };
  }, [activationCodes]);

  const orderStats = useMemo(() => {
    const pending = activationOrders.filter((o) => o.status === "PENDING").length;
    const approved = activationOrders.filter((o) => o.status === "APPROVED").length;
    const rejected = activationOrders.filter((o) => o.status === "REJECTED").length;
    return { total: activationOrders.length, pending, approved, rejected };
  }, [activationOrders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return activationOrders.filter((o) => {
      if (orderFilter !== "ALL" && o.status !== orderFilter) return false;
      if (!q) return true;
      const codeUsed = isOrderIssuedCodeUsed(o.issuedCode);
      const codeMatch =
        o.issuedCode && !codeUsed ? o.issuedCode.toLowerCase().includes(q) : false;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerWhatsapp.toLowerCase().includes(q) ||
        o.buyerEmail.toLowerCase().includes(q) ||
        o.planName.toLowerCase().includes(q) ||
        codeMatch
      );
    });
  }, [activationOrders, orderFilter, orderSearch, activationCodes, config.licenseStatus.lastActivatedCode]);

  if (!isDeveloperUnlocked || !isDeveloperConsoleOpen) return null;

  const isLicenseCurrentlyActive = !validityInfo.isExpired && config.lockMode !== "all";

  const computedCodeFinalPrice = (() => {
    const base = Math.max(0, Number(codeBasePrice) || 0);
    const disc = Math.min(100, Math.max(0, Number(codeDiscountPercent) || 0));
    return Math.round(base * (1 - disc / 100));
  })();

  const applyPlanToGenerator = (planId: string) => {
    setSelectedPlanId(planId);
    const plan = pricingPlans.find((p) => p.id === planId);
    if (!plan) return;
    const pricing = calculatePlanPricing(plan, globalPromo, nowMs);
    const unit: DurationUnit = plan.durationUnit || "days";
    const val =
      typeof plan.durationValue === "number" && plan.durationValue > 0
        ? plan.durationValue
        : plan.durationDays || 30;
    setCodeDurationType(plan.durationType);
    setCodeDurationUnit(unit);
    setCodeDurationValue(plan.durationType === "lifetime" ? "0" : String(val));
    setCodePlanName(plan.name);
    setCodeBasePrice(String(plan.basePrice));
    setCodeDiscountPercent(String(pricing.effectiveDiscountPercent));
    setCodePromoNote(
      [plan.promoLabel, pricing.isPromoApplied ? globalPromo.badge : ""]
        .filter(Boolean)
        .join(" + ")
    );
  };

  const applyGeneratorPreset = (val: number, unit: DurationUnit, label: string) => {
    setSelectedPlanId("custom");
    setCodeDurationType("timed");
    setCodeDurationValue(String(val));
    setCodeDurationUnit(unit);
    setCodePlanName(`Paket ${label}`);
  };

  const toggleFeature = (key: AppFeatureKey) => {
    setLockedFeatures((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const toggleFeatureCategory = (category: FeatureCategory) => {
    const categoryKeys = APP_FEATURE_CATALOG.filter((f) => f.category === category).map(
      (f) => f.key
    );
    const allLocked = categoryKeys.every((k) => lockedFeatures.includes(k));
    if (allLocked) {
      setLockedFeatures((prev) => prev.filter((k) => !categoryKeys.includes(k)));
    } else {
      setLockedFeatures((prev) => Array.from(new Set([...prev, ...categoryKeys])));
    }
  };

  const handleSaveLock = async () => {
    setIsSaving(true);
    try {
      await saveLockSettings(lockMode, lockedFeatures, lockMessage);
      notify("success", "Pengaturan penguncian fitur berhasil disimpan & disinkronkan.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menyimpan pengaturan kunci.");
    } finally {
      setIsSaving(false);
    }
  };

  const isLoginTogglePremium =
    config.lockMode === "all" ||
    (config.lockMode === "partial" &&
      config.lockedFeatures.includes("SETTINGS_LOGIN_TOGGLE"));

  const handleToggleLoginPremium = async () => {
    if (isSaving) return;
    if (config.lockMode === "all") {
      notify(
        "error",
        "Mode saat ini 'Kunci Menyeluruh'. Ubah ke 'Kunci Sebagian' atau 'Terbuka Normal' terlebih dahulu."
      );
      return;
    }

    const currentlyLocked =
      config.lockMode === "partial" &&
      config.lockedFeatures.includes("SETTINGS_LOGIN_TOGGLE");

    const nextFeatures: AppFeatureKey[] = currentlyLocked
      ? config.lockedFeatures.filter((k) => k !== "SETTINGS_LOGIN_TOGGLE")
      : Array.from(new Set([...config.lockedFeatures, "SETTINGS_LOGIN_TOGGLE"]));

    const nextMode: LockMode =
      nextFeatures.length > 0 ? "partial" : "none";

    setIsSaving(true);
    try {
      await saveLockSettings(nextMode, nextFeatures, lockMessage);
      setLockMode(nextMode);
      setLockedFeatures(nextFeatures);
      notify(
        "success",
        currentlyLocked
          ? "Fitur Aktif/Nonaktifkan Login Aplikasi kini dibuka gratis (tidak berbayar)."
          : "Fitur Aktif/Nonaktifkan Login Aplikasi berhasil dijadikan Fitur Premium Berbayar."
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Gagal mengubah status premium fitur login."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleManualValidity = async (
    mode: "lifetime" | "timed" | "expired",
    value?: number,
    unit?: DurationUnit,
    customDate?: string
  ) => {
    setIsSaving(true);
    try {
      await setManualLicenseValidity({
        mode,
        value,
        unit,
        customExpiresAt: customDate,
        planLabel: manualPlanLabel || undefined,
      });
      notify(
        "success",
        mode === "lifetime"
          ? "Masa aktif diset ke Permanen."
          : mode === "expired"
          ? "Masa aktif diatur kadaluarsa (terkunci)."
          : `Masa aktif berjangka (${formatDurationLabel("timed", value, unit)}) berhasil diperbarui.`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal mengubah masa aktif.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmCancelActive = async () => {
    setIsSaving(true);
    try {
      await cancelActiveLicense(cancelReason);
      setConfirmCancelActive(false);
      setCancelReason("");
      notify(
        "success",
        "Aktivasi yang sedang aktif telah dibatalkan & aplikasi langsung dikunci."
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal membatalkan aktivasi.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const created = await createActivationCodes({
        count: Math.min(20, Math.max(1, Number(codeBatchCount) || 1)),
        prefix: codePrefix,
        durationType: codeDurationType,
        durationValue:
          codeDurationType === "lifetime"
            ? 0
            : Math.max(1, Number(codeDurationValue) || 1),
        durationUnit: codeDurationUnit,
        planName: codePlanName,
        basePrice: Number(codeBasePrice) || 0,
        discountPercent: Number(codeDiscountPercent) || 0,
        finalPrice: computedCodeFinalPrice,
        promoNote: codePromoNote,
        buyerNote: codeBuyerNote,
      });
      notify("success", `Berhasil membuat ${created.length} kode aktivasi sekali pakai.`);
      setCodeBuyerNote("");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal membuat kode aktivasi.");
    } finally {
      setIsSaving(false);
    }
  };

  const buildSalesMessage = (rec: ActivationCodeRecord) => {
    const durText = formatDurationLabel(
      rec.durationType,
      rec.durationValue,
      rec.durationUnit,
      rec.durationDays
    );
    const priceLine =
      rec.discountPercent > 0
        ? `Harga: ${formatCurrency(rec.finalPrice)} (Hemat ${rec.discountPercent}% dari ${formatCurrency(rec.basePrice)})`
        : `Harga: ${formatCurrency(rec.finalPrice)}`;
    return [
      `Halo${rec.buyerNote ? ` ${rec.buyerNote}` : ""}, terima kasih telah memesan lisensi *AF Faktur*.`,
      ``,
      `Paket: *${rec.planName}* (${durText})`,
      priceLine,
      rec.promoNote ? `Promo: ${rec.promoNote}` : "",
      `Kode Aktivasi Anda (Sekali Pakai):`,
      `*${rec.code}*`,
      ``,
      `Cara Aktivasi:`,
      `1. Buka aplikasi di https://fa-invoice.vercel.app`,
      `2. Masukkan kode aktivasi di atas pada layar aktivasi / menu Status Lisensi.`,
    ]
      .filter(Boolean)
      .join("\n");
  };

  const handleAddPresetPlan = (preset?: {
    name: string;
    durationType: "timed" | "lifetime";
    durationValue: number;
    durationUnit: DurationUnit;
    basePrice: number;
    discountPercent: number;
    promoLabel: string;
    description: string;
  }) => {
    if (pricingPlans.length >= 30) {
      notify("error", "Maksimal 30 paket aktivasi dapat disimpan.");
      return;
    }
    const p = preset || {
      name: "Paket Bulanan (1 Bulan)",
      durationType: "timed" as const,
      durationValue: 1,
      durationUnit: "months" as DurationUnit,
      basePrice: 150000,
      discountPercent: 0,
      promoLabel: "",
      description: "Akses seluruh fitur manajemen faktur, pembayaran, dan laporan.",
    };
    const daysApprox = calculateDurationDaysApprox(
      p.durationType,
      p.durationValue,
      p.durationUnit
    );
    setPricingPlans((prev) => [
      ...prev,
      {
        id: `plan-${uuidv4().slice(0, 8)}`,
        name: p.name,
        durationType: p.durationType,
        durationDays: daysApprox,
        durationUnit: p.durationUnit,
        durationValue: p.durationType === "lifetime" ? 0 : p.durationValue,
        basePrice: p.basePrice,
        discountPercent: p.discountPercent,
        promoLabel: p.promoLabel,
        description: p.description,
        isPopular: false,
        isActive: true,
      },
    ]);
  };

  const movePricingPlan = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pricingPlans.length) return;
    setPricingPlans((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const buildOrderIssuedMessage = (order: ActivationOrder) => {
    const durText = formatDurationLabel(
      order.durationType,
      order.durationValue,
      order.durationUnit,
      order.durationDays
    );
    return [
      `Halo *${order.buyerName}*, pesanan Anda (*${order.orderNumber}*) telah disetujui!`,
      ``,
      `Paket: *${order.planName}* (${durText})`,
      `Total: ${formatCurrency(order.finalPrice)}`,
      `Kode Aktivasi Anda (Sekali Pakai):`,
      `*${order.issuedCode || "-"}*`,
      ``,
      `Cara Aktivasi:`,
      `1. Buka aplikasi di https://fa-invoice.vercel.app`,
      `2. Masukkan kode aktivasi di atas atau klik tombol "Gunakan & Aktifkan Sekarang" pada daftar Pesanan Saya.`,
    ].join("\n");
  };

  const handleApproveOrder = async (order: ActivationOrder) => {
    setProcessingOrderId(order.id);
    try {
      const code = await approveActivationOrder(order.id, orderNotes[order.id]);
      notify(
        "success",
        `Pesanan ${order.orderNumber} disetujui! Kode sekali pakai diterbitkan: ${code}`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menyetujui pesanan.");
    } finally {
      setProcessingOrderId(null);
    }
  };

  const handleRejectOrder = async (order: ActivationOrder) => {
    setProcessingOrderId(order.id);
    try {
      await rejectActivationOrder(order.id, orderNotes[order.id]);
      notify("success", `Pesanan ${order.orderNumber} telah ditolak.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menolak pesanan.");
    } finally {
      setProcessingOrderId(null);
    }
  };

  const handleToggleAutoFulfillQuick = async (enabled: boolean) => {
    setAutoFulfillOrders(enabled);
    setIsSaving(true);
    try {
      await saveAutoFulfillSetting(enabled);
      notify(
        "success",
        enabled
          ? "Mode Auto-Terbit Aktif: pembeli langsung mendapat kode aktivasi saat memesan paket."
          : "Mode Verifikasi Manual Aktif: pesanan perlu disetujui Developer sebelum kode terbit."
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal mengubah mode penerbitan kode.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSavePricingAndPromo = async () => {
    setIsSaving(true);
    try {
      await saveGlobalPromo(globalPromo);
      await savePricingPlans(pricingPlans);
      await saveAutoFulfillSetting(autoFulfillOrders);
      notify("success", "Daftar harga, diskon, promo & pengaturan order berhasil disimpan.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menyimpan harga & promo.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await saveDeveloperContact(contact);
      notify("success", "Kontak penjualan Developer (Email & WhatsApp) berhasil disimpan.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menyimpan kontak.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin1.trim().length < 4) {
      notify("error", "PIN baru minimal 4 karakter.");
      return;
    }
    if (newPin1.trim() !== newPin2.trim()) {
      notify("error", "Konfirmasi PIN baru tidak cocok.");
      return;
    }
    setIsSaving(true);
    try {
      await changeDeveloperPin(newPin1.trim());
      setNewPin1("");
      setNewPin2("");
      notify("success", "PIN Developer berhasil diperbarui secara terenkripsi.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal memperbarui PIN.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaultPin = async () => {
    setIsSaving(true);
    try {
      await changeDeveloperPin(null);
      setNewPin1("");
      setNewPin2("");
      notify("success", "PIN Developer dikembalikan ke konfigurasi standar.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal mereset PIN.");
    } finally {
      setIsSaving(false);
    }
  };

  const previewWa = buildWhatsAppPurchaseUrl(
    contact.whatsapp,
    "Halo Developer AF Faktur, saya ingin membeli kode aktivasi."
  );
  const previewMail = buildEmailPurchaseUrl(
    contact.email,
    "Pembelian Kode Aktivasi AF Faktur",
    "Halo Developer, saya ingin memesan kode aktivasi."
  );

  return (
    <div className="fixed inset-0 z-90 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-6xl max-h-[94vh] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                  Mode Developer Tersembunyi
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-bold text-emerald-300 uppercase">
                  Terotentikasi
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Kontrol penguncian, pembatalan aktivasi aktif, kode sekali pakai (detik/menit/jam/hari/permanen), harga & kontak.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={lockDeveloperSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-bold text-rose-200 transition-colors"
              title="Kunci sesi Developer dan tutup panel"
            >
              <LogOut size={14} />
              <span>Kunci & Keluar</span>
            </button>
            <button
              type="button"
              onClick={closeDeveloperConsole}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Tutup console sementara"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Status Summary Strip */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-900/90 border-b border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs shrink-0">
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Mode Penguncian
            </span>
            <span className="font-bold text-white">
              {config.lockMode === "all"
                ? "Terkunci Menyeluruh"
                : config.lockMode === "partial"
                ? `Sebagian (${config.lockedFeatures.length} Fitur)`
                : "Terbuka Normal"}
            </span>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Masa Aktif Aplikasi
            </span>
            <span
              className={`font-bold ${
                validityInfo.tone === "emerald"
                  ? "text-emerald-300"
                  : validityInfo.tone === "amber"
                  ? "text-amber-300"
                  : "text-rose-300"
              }`}
            >
              {validityInfo.statusLabel}
            </span>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Stok Kode Aktivasi
            </span>
            <span className="font-bold text-indigo-300">
              {codeStats.unused} Tersedia · {codeStats.used} Hangus
            </span>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Kontak Penjualan
            </span>
            <span className="font-bold text-slate-200 truncate block">
              {contact.whatsapp || contact.email || "Belum diatur"}
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 pt-3 border-b border-slate-800 bg-slate-900 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {[
            { id: "lock" as DevTab, label: "Kunci Fitur & Masa Aktif", icon: Lock, badge: 0 },
            {
              id: "orders" as DevTab,
              label: "Pesanan Masuk",
              icon: ShoppingBag,
              badge: orderStats.pending,
            },
            { id: "codes" as DevTab, label: "Kode Aktivasi", icon: KeyRound, badge: 0 },
            { id: "pricing" as DevTab, label: "Harga, Diskon & Promo", icon: Tag, badge: 0 },
            { id: "contact" as DevTab, label: "Kontak & Keamanan", icon: PhoneCall, badge: 0 },
            {
              id: "errors" as DevTab,
              label: "Log Error & Bug",
              icon: Bug,
              badge: openErrorCount,
            },
            {
              id: "security" as DevTab,
              label: "Audit Keamanan",
              icon: ShieldAlert,
              badge: securityIssueCount,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs sm:text-sm font-bold border-b-2 transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-slate-800/80 text-white border-indigo-400"
                    : "text-slate-400 hover:text-slate-200 border-transparent hover:bg-slate-800/40"
                }`}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                      tab.id === "errors" || tab.id === "security"
                        ? "bg-rose-500 text-white"
                        : "bg-amber-500 text-slate-950"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Toast Feedback */}
        {toast && (
          <div className="px-4 sm:px-6 pt-3 shrink-0">
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
                toast.type === "success"
                  ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-200"
                  : "bg-rose-950/70 border-rose-500/40 text-rose-200"
              }`}
            >
              {toast.type === "success" ? (
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle size={15} className="text-rose-400 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* TAB 1: LOCK, REVOCATION & VALIDITY */}
          {activeTab === "lock" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Lock Controls */}
              <div className="lg:col-span-7 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Layers size={16} className="text-indigo-400" />
                      <span>Pengaturan Kunci Fitur Aplikasi</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Pilih mengunci seluruh aplikasi, sebagian fitur tertentu, atau buka normal.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      mode: "none" as LockMode,
                      title: "Terbuka Normal",
                      desc: "Semua fitur aktif & dapat digunakan.",
                      icon: Unlock,
                      activeCls: "border-emerald-500 bg-emerald-500/15 text-emerald-200",
                    },
                    {
                      mode: "partial" as LockMode,
                      title: "Kunci Sebagian",
                      desc: "Nonaktifkan fitur yang dipilih saja.",
                      icon: Layers,
                      activeCls: "border-amber-500 bg-amber-500/15 text-amber-200",
                    },
                    {
                      mode: "all" as LockMode,
                      title: "Kunci Menyeluruh",
                      desc: "Tutup seluruh aplikasi dgn layar aktivasi.",
                      icon: Lock,
                      activeCls: "border-rose-500 bg-rose-500/15 text-rose-200",
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    const isSelected = lockMode === item.mode;
                    return (
                      <button
                        key={item.mode}
                        type="button"
                        onClick={() => setLockMode(item.mode)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          isSelected
                            ? item.activeCls
                            : "border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-xs mb-1">
                          <Icon size={14} />
                          <span>{item.title}</span>
                        </div>
                        <p className="text-[11px] opacity-80 leading-snug">{item.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Dedicated 1-Click Paid Premium Toggle for App Login Feature */}
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isLoginTogglePremium
                      ? "border-amber-500/50 bg-amber-500/12"
                      : "border-slate-800 bg-slate-900/70"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Crown
                          size={14}
                          className={
                            isLoginTogglePremium ? "text-amber-400" : "text-slate-400"
                          }
                        />
                        <span className="text-xs font-extrabold text-white">
                          Monetisasi Fitur Login Aplikasi (Premium Berbayar)
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isLoginTogglePremium
                              ? "bg-amber-500/25 text-amber-200 border border-amber-400/40"
                              : "bg-slate-800 text-slate-300 border border-slate-700"
                          }`}
                        >
                          {isLoginTogglePremium ? "Premium Berbayar (Terkunci)" : "Gratis / Terbuka"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Jadikan tombol aktifkan & nonaktifkan login aplikasi di Pengaturan sebagai fitur premium berbayar yang hanya terbuka setelah aktivasi paket.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={handleToggleLoginPremium}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
                        isLoginTogglePremium
                          ? "bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                          : "bg-amber-500 hover:bg-amber-400 text-slate-950"
                      }`}
                    >
                      {isLoginTogglePremium
                        ? "Buka Gratis Kembali"
                        : "Jadikan Premium Berbayar"}
                    </button>
                  </div>
                </div>

                {lockMode === "partial" && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-300">
                        Pilih Fitur & Sub-Fitur yang Dikunci ({lockedFeatures.length} /{" "}
                        {APP_FEATURE_CATALOG.length})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setLockedFeatures(APP_FEATURE_CATALOG.map((f) => f.key))}
                          className="text-[11px] font-semibold text-indigo-300 hover:underline"
                        >
                          Pilih Semua
                        </button>
                        <span className="text-slate-600">·</span>
                        <button
                          type="button"
                          onClick={() => setLockedFeatures([])}
                          className="text-[11px] font-semibold text-slate-400 hover:underline"
                        >
                          Kosongkan
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <Search
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                      />
                      <input
                        type="text"
                        value={featureSearch}
                        onChange={(e) => setFeatureSearch(e.target.value)}
                        placeholder="Cari modul atau fitur kecil (misal: Edit Faktur, Export PDF, Reset Data)..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                      />
                    </div>

                    <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                      {FEATURE_CATEGORY_ORDER.map((category) => {
                        const q = featureSearch.trim().toLowerCase();
                        const catFeatures = APP_FEATURE_CATALOG.filter(
                          (f) =>
                            f.category === category &&
                            (!q ||
                              f.label.toLowerCase().includes(q) ||
                              f.description.toLowerCase().includes(q) ||
                              f.category.toLowerCase().includes(q))
                        );
                        if (catFeatures.length === 0) return null;

                        const allCatKeys = APP_FEATURE_CATALOG.filter(
                          (f) => f.category === category
                        ).map((f) => f.key);
                        const lockedInCatCount = allCatKeys.filter((k) =>
                          lockedFeatures.includes(k)
                        ).length;
                        const allCatLocked = lockedInCatCount === allCatKeys.length;

                        return (
                          <div
                            key={category}
                            className="rounded-xl border border-slate-800 bg-slate-900/50 p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 px-1">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-300">
                                  {category}
                                </span>
                                <span className="text-[10px] font-bold text-slate-400">
                                  ({lockedInCatCount}/{allCatKeys.length} dikunci)
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleFeatureCategory(category)}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors ${
                                  allCatLocked
                                    ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                                    : "bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25"
                                }`}
                              >
                                {allCatLocked ? "Buka Kategori" : "Kunci Kategori"}
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {catFeatures.map((feat) => {
                                const checked = lockedFeatures.includes(feat.key);
                                const parentKey = FEATURE_PARENT_MAP[feat.key];
                                const lockedByParent = Boolean(
                                  !checked && parentKey && lockedFeatures.includes(parentKey)
                                );
                                return (
                                  <label
                                    key={feat.key}
                                    className={`flex items-start gap-2.5 p-2 rounded-xl border cursor-pointer transition-colors ${
                                      checked
                                        ? "bg-amber-500/15 border-amber-500/50 text-amber-100"
                                        : lockedByParent
                                        ? "bg-amber-500/5 border-amber-500/25 text-amber-200/80"
                                        : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-700"
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleFeature(feat.key)}
                                      className="mt-0.5 rounded accent-amber-500"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-[11px] font-bold leading-tight">
                                          {feat.label}
                                        </span>
                                        {feat.isModuleRoot && (
                                          <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/30 text-[9px] font-extrabold text-indigo-300 uppercase">
                                            Induk
                                          </span>
                                        )}
                                        {lockedByParent && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[9px] font-bold text-amber-300">
                                            Ikut Induk
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                                        {feat.description}
                                      </div>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Pesan Pemberitahuan Saat Terkunci
                  </label>
                  <textarea
                    rows={2}
                    value={lockMessage}
                    onChange={(e) => setLockMessage(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="Pesan yang tampil saat aplikasi atau fitur dikunci..."
                  />
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveLock}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs sm:text-sm font-bold text-white transition-all disabled:opacity-50"
                >
                  {isSaving ? "Menyimpan..." : "Simpan & Terapkan Kunci Fitur"}
                </button>
              </div>

              {/* Manual License Validity & Cancel Active License Controls */}
              <div className="lg:col-span-5 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <CalendarClock size={16} className="text-emerald-400" />
                    <span>Kelola Masa Aktif & Pembatalan</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Pantau sisa waktu aktif, batalkan aktivasi berjalan, atau atur masa berlaku manual.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Status Saat Ini:</span>
                    <span className="font-bold text-white">{validityInfo.statusLabel}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 text-right">
                    {validityInfo.detailLabel}
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">Paket / Label:</span>
                    <span className="font-semibold text-indigo-300">
                      {config.licenseStatus.planLabel || "-"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Berakhir Pada:</span>
                    <span className="font-semibold text-slate-200">
                      {validityInfo.expiryFormatted}
                    </span>
                  </div>
                  {config.licenseStatus.lastActivatedCode && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Kode Terakhir Dipakai:</span>
                      <span className="text-[11px] font-semibold text-slate-400 italic">
                        Sudah digunakan (disembunyikan)
                      </span>
                    </div>
                  )}
                </div>

                {/* Cancel Active Activation Section */}
                {isLicenseCurrentlyActive && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                      <ShieldOff size={15} className="text-rose-400 shrink-0" />
                      <span>Batalkan Aktivasi yang Sedang Aktif</span>
                    </div>
                    {!confirmCancelActive ? (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setConfirmCancelActive(true)}
                        className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white transition-colors"
                      >
                        Batalkan Aktivasi Saat Ini & Kunci Aplikasi
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Alasan pembatalan (opsional)..."
                          className="w-full rounded-lg bg-slate-950 border border-rose-500/40 px-2.5 py-1.5 text-xs text-white"
                        />
                        <p className="text-[11px] text-rose-200/90 leading-snug">
                          Aplikasi akan langsung terkunci dan kode sebelumnya tetap hangus (tidak bisa dipakai ulang).
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmCancelActive(false)}
                            className="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={handleConfirmCancelActive}
                            className="flex-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
                          >
                            Ya, Batalkan Sekarang
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Label Paket (Opsional)
                  </label>
                  <input
                    type="text"
                    value={manualPlanLabel}
                    onChange={(e) => setManualPlanLabel(e.target.value)}
                    placeholder="Contoh: Uji Coba 5 Menit / Lisensi Toko A"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleManualValidity("lifetime")}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200"
                  >
                    <InfinityIcon size={14} />
                    <span>Set Permanen</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleManualValidity("expired")}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-xs font-bold text-rose-200"
                  >
                    <Ban size={14} />
                    <span>Kadaluarsakan</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Set Berjangka (Detik / Menit / Jam / Hari / Minggu / Bulan / Tahun)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      value={manualDurationValue}
                      onChange={(e) => setManualDurationValue(e.target.value)}
                      className="w-20 rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-xs text-white"
                    />
                    <select
                      value={manualDurationUnit}
                      onChange={(e) => setManualDurationUnit(e.target.value as DurationUnit)}
                      className="rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-xs text-white"
                    >
                      <option value="seconds">Detik</option>
                      <option value="minutes">Menit</option>
                      <option value="hours">Jam</option>
                      <option value="days">Hari (Harian)</option>
                      <option value="weeks">Minggu (Mingguan)</option>
                      <option value="months">Bulan (Bulanan)</option>
                      <option value="years">Tahun (Tahunan)</option>
                    </select>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() =>
                        handleManualValidity(
                          "timed",
                          Math.max(1, Number(manualDurationValue) || 1),
                          manualDurationUnit
                        )
                      }
                      className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white"
                    >
                      Terapkan
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { v: 30, u: "seconds", label: "30 Detik" },
                        { v: 5, u: "minutes", label: "5 Menit" },
                        { v: 1, u: "hours", label: "1 Jam" },
                        { v: 1, u: "days", label: "1 Hari" },
                        { v: 1, u: "weeks", label: "1 Minggu" },
                        { v: 1, u: "months", label: "1 Bulan" },
                        { v: 1, u: "years", label: "1 Tahun" },
                      ] as { v: number; u: DurationUnit; label: string }[]
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleManualValidity("timed", preset.v, preset.u)}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-300"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <label className="block text-xs font-semibold text-slate-300">
                    Atau Pilih Tanggal Berakhir Spesifik
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="datetime-local"
                      value={customExpiryDateInput}
                      onChange={(e) => setCustomExpiryDateInput(e.target.value)}
                      className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={isSaving || !customExpiryDateInput}
                      onClick={() =>
                        handleManualValidity("timed", undefined, undefined, customExpiryDateInput)
                      }
                      className="py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Set
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB ORDERS: INCOMING PACKAGE ORDERS FROM USERS */}
          {activeTab === "orders" && (
            <div className="space-y-4">
              {/* Auto-fulfill quick toggle & stats */}
              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <ShoppingBag size={16} className="text-amber-400" />
                    <span>Pesanan Pembelian Paket Aktivasi ({orderStats.total})</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Setujui pesanan masuk untuk menerbitkan kode aktivasi sekali pakai secara otomatis ke halaman pengguna.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 cursor-pointer px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold shrink-0">
                  <input
                    type="checkbox"
                    disabled={isSaving}
                    checked={autoFulfillOrders}
                    onChange={(e) => handleToggleAutoFulfillQuick(e.target.checked)}
                    className="rounded accent-emerald-500"
                  />
                  <Zap
                    size={14}
                    className={autoFulfillOrders ? "text-emerald-400" : "text-slate-500"}
                  />
                  <span className={autoFulfillOrders ? "text-emerald-300" : "text-slate-300"}>
                    {autoFulfillOrders
                      ? "Auto-Terbit Kode: AKTIF"
                      : "Verifikasi Manual Sebelum Terbit"}
                  </span>
                </label>
              </div>

              {/* Filter & Search Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "ALL", label: `Semua (${orderStats.total})` },
                      { id: "PENDING", label: `Menunggu (${orderStats.pending})` },
                      { id: "APPROVED", label: `Disetujui (${orderStats.approved})` },
                      { id: "REJECTED", label: `Ditolak (${orderStats.rejected})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        orderFilter === f.id
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="relative sm:w-72">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Cari no. order, pembeli, paket, kode..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Orders List */}
              <div className="space-y-3">
                {isLoadingOrders ? (
                  <div className="py-12 text-center text-xs text-slate-400 rounded-2xl border border-slate-800 bg-slate-950/40">
                    Memuat daftar pesanan masuk...
                  </div>
                ) : filteredOrders.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 rounded-2xl border border-slate-800 bg-slate-950/40">
                    Belum ada pesanan paket aktivasi yang sesuai dengan filter.
                  </div>
                ) : (
                  filteredOrders.map((order) => {
                    const durText = formatDurationLabel(
                      order.durationType,
                      order.durationValue,
                      order.durationUnit,
                      order.durationDays
                    );
                    const isBusy = processingOrderId === order.id;
                    const issuedCodeUsed = isOrderIssuedCodeUsed(order.issuedCode);
                    const replyWaUrl = buildWhatsAppPurchaseUrl(
                      order.buyerWhatsapp,
                      buildOrderIssuedMessage(order)
                    );

                    return (
                      <div
                        key={order.id}
                        className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-extrabold text-indigo-300">
                                {order.orderNumber}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase ${
                                  order.status === "PENDING"
                                    ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                                    : order.status === "APPROVED"
                                    ? issuedCodeUsed
                                      ? "bg-slate-700/40 border-slate-600 text-slate-300"
                                      : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                                    : "bg-rose-500/15 border-rose-500/40 text-rose-300"
                                }`}
                              >
                                {order.status === "PENDING"
                                  ? "MENUNGGU VERIFIKASI"
                                  : order.status === "APPROVED"
                                  ? issuedCodeUsed
                                    ? "DISETUJUI · SUDAH DIPAKAI"
                                    : "DISETUJUI · KODE TERBIT"
                                  : "DITOLAK"}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {formatIndonesianDateTime(order.createdAt)}
                              </span>
                            </div>

                            <div className="text-sm font-bold text-white">
                              {order.planName}{" "}
                              <span className="text-xs font-semibold text-indigo-300">
                                ({durText})
                              </span>
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="text-sm font-black text-emerald-300">
                              {formatCurrency(order.finalPrice)}
                            </div>
                            {order.discountPercent > 0 && (
                              <div className="text-[10px] text-slate-400">
                                Diskon {order.discountPercent}% dari {formatCurrency(order.basePrice)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-slate-900/90 border border-slate-800 p-3 text-[11px]">
                          <div>
                            <span className="text-slate-500 block">Pembeli / Usaha:</span>
                            <span className="font-bold text-slate-200">{order.buyerName}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Kontak Pembeli:</span>
                            <span className="text-slate-200">
                              {order.buyerWhatsapp || "-"}
                              {order.buyerEmail ? ` · ${order.buyerEmail}` : ""}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Metode & Catatan Bayar:</span>
                            <span className="text-slate-200">
                              {order.paymentMethod}
                              {order.paymentNote ? ` — ${order.paymentNote}` : ""}
                            </span>
                          </div>
                        </div>

                        {order.status === "PENDING" && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={orderNotes[order.id] || ""}
                              onChange={(e) =>
                                setOrderNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                              }
                              placeholder="Catatan untuk pembeli (opsional, mis: Pembayaran diterima)..."
                              className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApproveOrder(order)}
                                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white disabled:opacity-50"
                              >
                                <CheckCircle2 size={14} />
                                <span>
                                  {isBusy ? "Memproses..." : "Setujui & Terbitkan Kode"}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRejectOrder(order)}
                                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-xs font-bold text-rose-200 disabled:opacity-50"
                              >
                                <XCircle size={14} />
                                <span>Tolak</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {order.status === "APPROVED" && order.issuedCode && (
                          issuedCodeUsed ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/90 border border-slate-700 px-3.5 py-2.5">
                              <div>
                                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                                  Status Kode Aktivasi
                                </span>
                                <span className="text-xs font-semibold text-slate-300">
                                  Sudah digunakan pengguna (kode disembunyikan)
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => deleteActivationOrder(order.id)}
                                className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                                title="Hapus riwayat pesanan"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-950/40 border border-emerald-500/30 px-3.5 py-2.5">
                              <div>
                                <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold block">
                                  Kode Aktivasi Diterbitkan (Sekali Pakai)
                                </span>
                                <span className="font-mono text-sm font-black tracking-wider text-white">
                                  {order.issuedCode}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => copyText(order.issuedCode!, `ord-code-${order.id}`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200"
                                >
                                  {copiedId === `ord-code-${order.id}` ? (
                                    <Check size={12} className="text-emerald-400" />
                                  ) : (
                                    <Copy size={12} />
                                  )}
                                  <span>Salin Kode</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(buildOrderIssuedMessage(order), `ord-msg-${order.id}`)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/30 text-[11px] font-semibold text-indigo-200"
                                >
                                  {copiedId === `ord-msg-${order.id}` ? (
                                    <Check size={12} className="text-emerald-400" />
                                  ) : (
                                    <MessageCircle size={12} />
                                  )}
                                  <span>Salin Pesan</span>
                                </button>
                                {replyWaUrl && (
                                  <a
                                    href={replyWaUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white"
                                  >
                                    <MessageCircle size={12} />
                                    <span>Kirim ke WA Pembeli</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deleteActivationOrder(order.id)}
                                  className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                                  title="Hapus riwayat pesanan"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          )
                        )}

                        {order.status === "REJECTED" && (
                          <div className="flex items-center justify-between gap-2 text-[11px] text-rose-300 pt-1 border-t border-slate-800">
                            <span>Alasan: {order.adminNote || "Ditolak oleh Developer"}</span>
                            <button
                              type="button"
                              onClick={() => deleteActivationOrder(order.id)}
                              className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                              title="Hapus riwayat pesanan"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: ACTIVATION CODE GENERATOR & LIST */}
          {activeTab === "codes" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Generator Form */}
              <form
                onSubmit={handleGenerateCodes}
                className="lg:col-span-5 space-y-3.5 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5 h-fit"
              >
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <KeyRound size={16} className="text-indigo-400" />
                    <span>Buat Kode Aktivasi Baru</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Kode bersifat <strong>sekali pakai</strong> (hangus setelah dipakai) dan mendukung durasi detik, menit, jam, hari, atau permanen.
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Ambil Template dari Paket Harga
                  </label>
                  <select
                    value={selectedPlanId}
                    onChange={(e) => applyPlanToGenerator(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                  >
                    <option value="custom">-- Pengaturan Manual (Custom) --</option>
                    {pricingPlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (
                        {formatDurationLabel(
                          p.durationType,
                          p.durationValue,
                          p.durationUnit,
                          p.durationDays
                        )}
                        )
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCodeDurationType("timed")}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      codeDurationType === "timed"
                        ? "bg-indigo-600/20 border-indigo-400 text-indigo-200"
                        : "bg-slate-900 border-slate-800 text-slate-400"
                    }`}
                  >
                    Berjangka (Detik - Tahun)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeDurationType("lifetime")}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      codeDurationType === "lifetime"
                        ? "bg-emerald-600/20 border-emerald-400 text-emerald-200"
                        : "bg-slate-900 border-slate-800 text-slate-400"
                    }`}
                  >
                    Permanen
                  </button>
                </div>

                {codeDurationType === "timed" && (
                  <div className="space-y-2 rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                          Jumlah Durasi
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={1000000}
                          value={codeDurationValue}
                          onChange={(e) => setCodeDurationValue(e.target.value)}
                          className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                          Satuan Waktu
                        </label>
                        <select
                          value={codeDurationUnit}
                          onChange={(e) => setCodeDurationUnit(e.target.value as DurationUnit)}
                          className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
                        >
                          <option value="seconds">Detik (Per Detik)</option>
                          <option value="minutes">Menit (Per Menit)</option>
                          <option value="hours">Jam (Per Jam)</option>
                          <option value="days">Hari (Harian)</option>
                          <option value="weeks">Minggu (Mingguan)</option>
                          <option value="months">Bulan (Bulanan)</option>
                          <option value="years">Tahun (Tahunan)</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(
                        [
                          { v: 30, u: "seconds", label: "30 Detik" },
                          { v: 5, u: "minutes", label: "5 Menit" },
                          { v: 1, u: "hours", label: "1 Jam" },
                          { v: 1, u: "days", label: "1 Hari" },
                          { v: 1, u: "weeks", label: "1 Minggu" },
                          { v: 1, u: "months", label: "1 Bulan" },
                          { v: 1, u: "years", label: "1 Tahun" },
                        ] as { v: number; u: DurationUnit; label: string }[]
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyGeneratorPreset(preset.v, preset.u, preset.label)}
                          className="px-2 py-0.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[10px] font-semibold text-slate-300"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Jumlah Kode
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={codeBatchCount}
                      onChange={(e) => setCodeBatchCount(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Prefix
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={codePrefix}
                      onChange={(e) => setCodePrefix(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Nama Paket
                    </label>
                    <input
                      type="text"
                      value={codePlanName}
                      onChange={(e) => setCodePlanName(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Harga Normal (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={codeBasePrice}
                      onChange={(e) => setCodeBasePrice(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Diskon (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={codeDiscountPercent}
                      onChange={(e) => setCodeDiscountPercent(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-indigo-950/50 border border-indigo-500/30 px-3 py-2 flex items-center justify-between text-xs">
                  <span className="text-indigo-200">Harga Jual Setelah Diskon:</span>
                  <span className="font-extrabold text-white text-sm">
                    {formatCurrency(computedCodeFinalPrice)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Catatan Promo (Opsional)
                    </label>
                    <input
                      type="text"
                      value={codePromoNote}
                      onChange={(e) => setCodePromoNote(e.target.value)}
                      placeholder="Contoh: Promo Akhir Tahun"
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Nama Pembeli / Toko
                    </label>
                    <input
                      type="text"
                      value={codeBuyerNote}
                      onChange={(e) => setCodeBuyerNote(e.target.value)}
                      placeholder="Contoh: Apotek Sehat"
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs sm:text-sm font-bold text-white flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <Plus size={16} />
                  <span>Generate Kode Sekali Pakai</span>
                </button>
              </form>

              {/* Generated Codes List */}
              <div className="lg:col-span-7 space-y-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    Daftar Kode Aktivasi ({filteredCodes.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "ALL", label: `Semua (${codeStats.total})` },
                        { id: "UNUSED", label: `Tersedia (${codeStats.unused})` },
                        { id: "USED", label: `Terpakai/Hangus (${codeStats.used})` },
                        { id: "REVOKED", label: `Dicabut (${codeStats.revoked})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCodeFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          codeFilter === f.id
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={codeSearch}
                    onChange={(e) => setCodeSearch(e.target.value)}
                    placeholder="Cari kode, nama pembeli, paket, atau promo..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
                  {isLoadingCodes ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      Memuat daftar kode aktivasi...
                    </div>
                  ) : filteredCodes.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      Belum ada kode aktivasi yang cocok dengan filter.
                    </div>
                  ) : (
                    filteredCodes.map((rec) => {
                      const statusCls =
                        rec.status === "UNUSED"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : rec.status === "USED"
                          ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                          : "bg-rose-500/15 text-rose-300 border-rose-500/30";
                      const isCurrentlyActiveCode =
                        rec.status === "USED" &&
                        isLicenseCurrentlyActive &&
                        config.licenseStatus.lastActivatedCode === rec.code;
                      const durText = formatDurationLabel(
                        rec.durationType,
                        rec.durationValue,
                        rec.durationUnit,
                        rec.durationDays
                      );

                      return (
                        <div
                          key={rec.id}
                          className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              {rec.status === "USED" ? (
                                <span className="font-mono text-xs font-bold text-slate-400 tracking-wider italic">
                                  •••••••••••• (Disembunyikan)
                                </span>
                              ) : (
                                <span className="font-mono text-sm font-extrabold text-white tracking-wider">
                                  {rec.code}
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusCls}`}
                              >
                                {rec.status === "UNUSED"
                                  ? "TERSEDIA"
                                  : rec.status === "USED"
                                  ? "TERPAKAI (HANGUS)"
                                  : "DICABUT"}
                              </span>
                              {isCurrentlyActiveCode && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-600/25 border border-emerald-400/50 text-[10px] font-bold text-emerald-200">
                                  SEDANG AKTIF
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-indigo-300">{durText}</span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                            <div>
                              <span className="text-slate-200 font-semibold">{rec.planName}</span>
                              {rec.buyerNote && (
                                <span className="ml-2 text-amber-300">· Pembeli: {rec.buyerNote}</span>
                              )}
                              {rec.promoNote && (
                                <span className="ml-2 text-emerald-300">· {rec.promoNote}</span>
                              )}
                            </div>
                            <div className="font-semibold text-slate-200">
                              {formatCurrency(rec.finalPrice)}
                              {rec.discountPercent > 0 && (
                                <span className="ml-1 text-[10px] text-emerald-400">
                                  (-{rec.discountPercent}%)
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[10px] text-slate-500">
                            <div>
                              Dibuat: {formatIndonesianDateTime(rec.createdAt)}
                              {rec.usedAt && ` · Dipakai: ${formatIndonesianDateTime(rec.usedAt)}`}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {rec.status !== "USED" && (
                                <button
                                  type="button"
                                  onClick={() => copyText(rec.code, `code-${rec.id}`)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                                >
                                  {copiedId === `code-${rec.id}` ? (
                                    <Check size={12} className="text-emerald-400" />
                                  ) : (
                                    <Copy size={12} />
                                  )}
                                  <span>Salin</span>
                                </button>
                              )}
                              {rec.status === "UNUSED" && (
                                <button
                                  type="button"
                                  onClick={() => copyText(buildSalesMessage(rec), `msg-${rec.id}`)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-200 font-semibold"
                                >
                                  {copiedId === `msg-${rec.id}` ? (
                                    <Check size={12} className="text-emerald-400" />
                                  ) : (
                                    <MessageCircle size={12} />
                                  )}
                                  <span>Salin Pesan WA</span>
                                </button>
                              )}
                              {isCurrentlyActiveCode && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => {
                                    setActiveTab("lock");
                                    setConfirmCancelActive(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
                                >
                                  <ShieldOff size={12} />
                                  <span>Batalkan Aktivasi</span>
                                </button>
                              )}
                              {rec.status !== "USED" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActivationCodeStatus(
                                      rec.id,
                                      rec.status === "UNUSED" ? "REVOKED" : "UNUSED"
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-semibold"
                                  title={
                                    rec.status === "UNUSED"
                                      ? "Cabut / nonaktifkan kode"
                                      : "Aktifkan kembali kode"
                                  }
                                >
                                  {rec.status === "UNUSED" ? (
                                    <Ban size={12} />
                                  ) : (
                                    <RotateCcw size={12} />
                                  )}
                                  <span>{rec.status === "UNUSED" ? "Cabut" : "Aktifkan"}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => deleteActivationCode(rec.id)}
                                className="p-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                                title="Hapus kode"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PRICING, DISCOUNTS & PROMOS */}
          {activeTab === "pricing" && (
            <div className="space-y-5">
              {/* Global Promo Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Sparkles size={16} className="text-amber-400" />
                      <span>Promo Global & Diskon Tambahan</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Promo aktif otomatis muncul di layar aktivasi & memberi potongan tambahan pada seluruh paket.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold">
                    <input
                      type="checkbox"
                      checked={globalPromo.active}
                      onChange={(e) =>
                        setGlobalPromo((p) => ({ ...p, active: e.target.checked }))
                      }
                      className="rounded accent-amber-500"
                    />
                    <span className={globalPromo.active ? "text-amber-300" : "text-slate-400"}>
                      {globalPromo.active ? "Promo Aktif" : "Promo Nonaktif"}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Judul Promo
                    </label>
                    <input
                      type="text"
                      value={globalPromo.title}
                      onChange={(e) => setGlobalPromo((p) => ({ ...p, title: e.target.value }))}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Badge Promo
                    </label>
                    <input
                      type="text"
                      value={globalPromo.badge}
                      onChange={(e) => setGlobalPromo((p) => ({ ...p, badge: e.target.value }))}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Ekstra Diskon Promo (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={globalPromo.discountPercent}
                      onChange={(e) =>
                        setGlobalPromo((p) => ({
                          ...p,
                          discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Berlaku Sampai (Opsional)
                    </label>
                    <input
                      type="date"
                      value={globalPromo.endDate}
                      onChange={(e) => setGlobalPromo((p) => ({ ...p, endDate: e.target.value }))}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Keterangan Promo
                  </label>
                  <input
                    type="text"
                    value={globalPromo.note}
                    onChange={(e) => setGlobalPromo((p) => ({ ...p, note: e.target.value }))}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {/* Auto-Fulfill Order Mode Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <Zap size={16} className="text-emerald-400" />
                    <span>Penerbitan Kode Saat Pengguna Membeli Paket</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Pilih apakah pembelian paket berbayar langsung menerbitkan kode aktivasi otomatis atau menunggu persetujuan Anda di tab Pesanan Masuk. Khusus paket dengan harga Rp 0, kode aktivasi selalu dibuat otomatis tanpa verifikasi.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold shrink-0">
                  <input
                    type="checkbox"
                    checked={autoFulfillOrders}
                    onChange={(e) => setAutoFulfillOrders(e.target.checked)}
                    className="rounded accent-emerald-500"
                  />
                  <span className={autoFulfillOrders ? "text-emerald-300" : "text-slate-300"}>
                    {autoFulfillOrders ? "Terbit Otomatis" : "Verifikasi Manual"}
                  </span>
                </label>
              </div>

              {/* Pricing Packages */}
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Percent size={16} className="text-emerald-400" />
                      <span>Pengaturan Pilihan Paket & Harga untuk Pengguna</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Tambah, urutkan, atau nonaktifkan paket (per detik, menit, jam, harian, mingguan, bulanan, tahunan, maupun permanen) beserta harga dan diskonnya.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddPresetPlan()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white shrink-0"
                  >
                    <Plus size={14} />
                    <span>Tambah Paket Baru</span>
                  </button>
                </div>

                {/* Quick Add Templates for All Duration Categories */}
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-2">
                  <span className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                    Tambah Cepat Template Jenis Paket:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      {
                        label: "+ Per Detik (30 Detik)",
                        preset: {
                          name: "Paket Trial 30 Detik",
                          durationType: "timed" as const,
                          durationValue: 30,
                          durationUnit: "seconds" as DurationUnit,
                          basePrice: 5000,
                          discountPercent: 0,
                          promoLabel: "TRIAL KILAT",
                          description: "Akses uji coba super singkat selama 30 detik.",
                        },
                      },
                      {
                        label: "+ Per Menit (5 Menit)",
                        preset: {
                          name: "Paket Ekspres 5 Menit",
                          durationType: "timed" as const,
                          durationValue: 5,
                          durationUnit: "minutes" as DurationUnit,
                          basePrice: 10000,
                          discountPercent: 0,
                          promoLabel: "EKSPRES",
                          description: "Akses cepat seluruh fitur selama 5 menit.",
                        },
                      },
                      {
                        label: "+ Per Jam (1 Jam)",
                        preset: {
                          name: "Paket Per Jam (1 Jam)",
                          durationType: "timed" as const,
                          durationValue: 1,
                          durationUnit: "hours" as DurationUnit,
                          basePrice: 15000,
                          discountPercent: 0,
                          promoLabel: "PER JAM",
                          description: "Akses fleksibel penuh selama 1 jam.",
                        },
                      },
                      {
                        label: "+ Harian (1 Hari)",
                        preset: {
                          name: "Paket Harian (1 Hari)",
                          durationType: "timed" as const,
                          durationValue: 1,
                          durationUnit: "days" as DurationUnit,
                          basePrice: 25000,
                          discountPercent: 0,
                          promoLabel: "HARIAN",
                          description: "Akses penuh seluruh fitur selama 1 hari (24 jam).",
                        },
                      },
                      {
                        label: "+ Mingguan (1 Minggu)",
                        preset: {
                          name: "Paket Mingguan (1 Minggu)",
                          durationType: "timed" as const,
                          durationValue: 1,
                          durationUnit: "weeks" as DurationUnit,
                          basePrice: 60000,
                          discountPercent: 10,
                          promoLabel: "MINGGUAN",
                          description: "Akses penuh manajemen faktur & laporan selama 1 minggu.",
                        },
                      },
                      {
                        label: "+ Bulanan (1 Bulan)",
                        preset: {
                          name: "Paket Bulanan (1 Bulan)",
                          durationType: "timed" as const,
                          durationValue: 1,
                          durationUnit: "months" as DurationUnit,
                          basePrice: 150000,
                          discountPercent: 20,
                          promoLabel: "BULANAN",
                          description: "Langganan bulanan penuh untuk operasional usaha.",
                        },
                      },
                      {
                        label: "+ Tahunan (1 Tahun)",
                        preset: {
                          name: "Paket Tahunan (1 Tahun)",
                          durationType: "timed" as const,
                          durationValue: 1,
                          durationUnit: "years" as DurationUnit,
                          basePrice: 1200000,
                          discountPercent: 25,
                          promoLabel: "TAHUNAN HEMAT",
                          description: "Langganan 1 tahun penuh dengan harga paling hemat.",
                        },
                      },
                      {
                        label: "+ Permanen",
                        preset: {
                          name: "Paket Permanen (Seumur Hidup)",
                          durationType: "lifetime" as const,
                          durationValue: 0,
                          durationUnit: "days" as DurationUnit,
                          basePrice: 2500000,
                          discountPercent: 20,
                          promoLabel: "PERMANEN",
                          description: "Aktivasi permanen seumur hidup cukup bayar sekali.",
                        },
                      },
                    ].map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => handleAddPresetPlan(tpl.preset)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-indigo-600/25 border border-slate-700 hover:border-indigo-400/50 text-[11px] font-semibold text-slate-200 transition-colors"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                {pricingPlans.length === 0 ? (
                  <div className="py-10 text-center rounded-xl border border-dashed border-slate-700 text-xs text-slate-400">
                    Belum ada paket yang dibuat. Gunakan tombol tambah cepat di atas untuk membuat paket pilihan pengguna.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {pricingPlans.map((plan, idx) => {
                      const computed = calculatePlanPricing(plan, globalPromo, nowMs);
                      const planUnit: DurationUnit = plan.durationUnit || "days";
                      const planVal =
                        typeof plan.durationValue === "number" && plan.durationValue > 0
                          ? plan.durationValue
                          : plan.durationDays || 30;
                      const categoryBadge = formatPackageCategoryBadge(plan.durationType, planUnit);
                      const updatePlan = (patch: Partial<ActivationPricingPlan>) => {
                        setPricingPlans((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                        );
                      };

                      return (
                        <div
                          key={plan.id}
                          className={`rounded-xl border p-4 space-y-3 transition-colors ${
                            plan.isActive
                              ? "border-slate-700 bg-slate-900/90"
                              : "border-slate-800/70 bg-slate-900/40 opacity-75"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-[10px] font-extrabold uppercase tracking-wider text-indigo-200 shrink-0">
                              {categoryBadge}
                            </span>
                            <input
                              type="text"
                              value={plan.name}
                              onChange={(e) => updatePlan({ name: e.target.value })}
                              className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-bold text-white"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => movePricingPlan(idx, -1)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
                                title="Geser naik"
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === pricingPlans.length - 1}
                                onClick={() => movePricingPlan(idx, 1)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
                                title="Geser turun"
                              >
                                <ArrowDown size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPricingPlans((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                                title="Hapus paket"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Tipe</label>
                              <select
                                value={plan.durationType}
                                onChange={(e) => {
                                  const nextType = e.target.value as "timed" | "lifetime";
                                  updatePlan({
                                    durationType: nextType,
                                    durationDays:
                                      nextType === "lifetime"
                                        ? 0
                                        : calculateDurationDaysApprox("timed", planVal, planUnit),
                                    durationValue: nextType === "lifetime" ? 0 : planVal,
                                    durationUnit: planUnit,
                                  });
                                }}
                                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-white"
                              >
                                <option value="timed">Berjangka</option>
                                <option value="lifetime">Permanen</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Durasi
                              </label>
                              <input
                                type="number"
                                disabled={plan.durationType === "lifetime"}
                                min={0}
                                value={plan.durationType === "lifetime" ? 0 : planVal}
                                onChange={(e) => {
                                  const val = Math.max(1, Number(e.target.value) || 1);
                                  const approxDays = calculateDurationDaysApprox(
                                    "timed",
                                    val,
                                    planUnit
                                  );
                                  updatePlan({ durationValue: val, durationDays: approxDays });
                                }}
                                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-white disabled:opacity-40"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Satuan</label>
                              <select
                                disabled={plan.durationType === "lifetime"}
                                value={planUnit}
                                onChange={(e) => {
                                  const nextUnit = e.target.value as DurationUnit;
                                  const approxDays = calculateDurationDaysApprox(
                                    "timed",
                                    planVal,
                                    nextUnit
                                  );
                                  updatePlan({
                                    durationUnit: nextUnit,
                                    durationValue: planVal,
                                    durationDays: approxDays,
                                  });
                                }}
                                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-white disabled:opacity-40"
                              >
                                <option value="seconds">Detik</option>
                                <option value="minutes">Menit</option>
                                <option value="hours">Jam</option>
                                <option value="days">Hari (Harian)</option>
                                <option value="weeks">Minggu (Mingguan)</option>
                                <option value="months">Bulan (Bulanan)</option>
                                <option value="years">Tahun (Tahunan)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Harga Normal (Rp)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={plan.basePrice}
                                onChange={(e) =>
                                  updatePlan({ basePrice: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Diskon (%)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={plan.discountPercent}
                                onChange={(e) =>
                                  updatePlan({
                                    discountPercent: Math.min(
                                      100,
                                      Math.max(0, Number(e.target.value) || 0)
                                    ),
                                  })
                                }
                                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-white"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={plan.promoLabel}
                              onChange={(e) => updatePlan({ promoLabel: e.target.value })}
                              placeholder="Label promo (mis: HEMAT 25%)"
                              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                            />
                            <input
                              type="text"
                              value={plan.description}
                              onChange={(e) => updatePlan({ description: e.target.value })}
                              placeholder="Deskripsi singkat paket"
                              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={plan.isActive}
                                  onChange={(e) => updatePlan({ isActive: e.target.checked })}
                                  className="accent-emerald-500"
                                />
                                <span>Tampil ke Pengguna</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-amber-300">
                                <input
                                  type="checkbox"
                                  checked={plan.isPopular}
                                  onChange={(e) => updatePlan({ isPopular: e.target.checked })}
                                  className="accent-amber-500"
                                />
                                <span>Populer</span>
                              </label>
                            </div>
                            <div className="text-right">
                              <span className="text-[11px] text-slate-400 mr-1.5">Harga Final:</span>
                              <span className="font-extrabold text-emerald-300">
                                {formatCurrency(computed.finalPrice)}
                              </span>
                              {computed.effectiveDiscountPercent > 0 && (
                                <span className="ml-1.5 text-[10px] text-amber-300">
                                  (-{computed.effectiveDiscountPercent}%)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSavePricingAndPromo}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs sm:text-sm font-bold text-white transition-all disabled:opacity-50"
                >
                  {isSaving ? "Menyimpan..." : "Simpan Semua Pengaturan Paket, Harga, Diskon & Promo"}
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: CONTACT & SECURITY */}
          {activeTab === "contact" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Developer Contact Form */}
              <form
                onSubmit={handleSaveContact}
                className="lg:col-span-7 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5"
              >
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <PhoneCall size={16} className="text-emerald-400" />
                    <span>Kontak Resmi Pembelian Kode Aktivasi</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Email dan Nomor WhatsApp ini tampil pada layar kunci/lisensi agar pengguna mudah membeli kode aktivasi.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Nama Pengembang / Penjual
                    </label>
                    <input
                      type="text"
                      value={contact.displayName}
                      onChange={(e) =>
                        setContact((c) => ({ ...c, displayName: e.target.value }))
                      }
                      placeholder="Denuda (Developer)"
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Nomor WhatsApp
                    </label>
                    <input
                      type="text"
                      value={contact.whatsapp}
                      onChange={(e) => setContact((c) => ({ ...c, whatsapp: e.target.value }))}
                      placeholder="Contoh: 081234567890 atau 62812..."
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Email Pembelian Kode Aktivasi
                  </label>
                  <input
                    type="email"
                    value={contact.email}
                    onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
                    placeholder="Contoh: developer@domain.com"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Catatan / Instruksi Pembayaran
                  </label>
                  <textarea
                    rows={3}
                    value={contact.paymentNote}
                    onChange={(e) =>
                      setContact((c) => ({ ...c, paymentNote: e.target.value }))
                    }
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    placeholder="Instruksi metode transfer, QRIS, atau jam operasional layanan..."
                  />
                </div>

                {/* Live Contact Preview */}
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2">
                  <span className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Pratinjau Tombol untuk Pengguna
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {previewWa ? (
                      <a
                        href={previewWa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
                      >
                        <MessageCircle size={14} />
                        <span>Tes WhatsApp ({contact.whatsapp})</span>
                      </a>
                    ) : (
                      <span className="text-xs text-slate-500">Nomor WA belum diisi</span>
                    )}
                    {previewMail ? (
                      <a
                        href={previewMail}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white"
                      >
                        <Mail size={14} />
                        <span>Tes Email ({contact.email})</span>
                      </a>
                    ) : (
                      <span className="text-xs text-slate-500">Email belum diisi</span>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs sm:text-sm font-bold text-white transition-all disabled:opacity-50"
                >
                  {isSaving ? "Menyimpan..." : "Simpan Kontak Developer"}
                </button>
              </form>

              {/* Security PIN Update */}
              <form
                onSubmit={handleChangePin}
                className="lg:col-span-5 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5 h-fit"
              >
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <ShieldCheck size={16} className="text-indigo-400" />
                    <span>Keamanan PIN Developer</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    PIN selalu diverifikasi secara kriptografis (PBKDF2-SHA256) dan tidak pernah disimpan dalam teks biasa.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      PIN Baru (Minimal 4 Digit/Karakter)
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPin1}
                      onChange={(e) => setNewPin1(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Ulangi PIN Baru
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPin2}
                      onChange={(e) => setNewPin2(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSaving || !newPin1 || !newPin2}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white disabled:opacity-50"
                >
                  Perbarui PIN Developer
                </button>

                {config.customPinHash && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleResetDefaultPin}
                    className="w-full py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-semibold text-amber-200"
                  >
                    Kembalikan ke PIN Bawaan Sistem
                  </button>
                )}
              </form>
            </div>
          )}

          {/* TAB 6: ERROR & BUG DIAGNOSTIC LOG */}
          {activeTab === "errors" && (
            <DeveloperErrorLogPanel
              onNotify={notify}
              onOpenCountChange={setOpenErrorCount}
            />
          )}

          {/* TAB 7: COMPREHENSIVE SECURITY VULNERABILITY AUDIT */}
          {activeTab === "security" && (
            <DeveloperSecurityAuditPanel
              onNotify={notify}
              onQuickAction={handleSecurityQuickAction}
              onIssueCountChange={setSecurityIssueCount}
            />
          )}
        </div>
      </div>
    </div>
  );
}
