import React, { useRef, useState } from "react";
import {
  KeyRound,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Mail,
  Clock,
  Infinity as InfinityIcon,
  ShieldCheck,
  Tag,
  ShoppingCart,
  Copy,
  Check,
  Send,
  Receipt,
  X,
  Zap,
} from "lucide-react";
import { useLicense } from "../context/LicenseContext";
import {
  buildEmailPurchaseUrl,
  buildWhatsAppPurchaseUrl,
  calculatePlanPricing,
  formatDurationLabel,
  formatIndonesianDateTime,
  formatPackageCategoryBadge,
  isGlobalPromoCurrentlyActive,
} from "../utils/licensePricing";
import { ActivationOrder, ActivationPricingPlan } from "../types";
import { formatCurrency } from "../utils";

interface ActivationOfferPanelProps {
  compact?: boolean;
  onActivated?: () => void;
}

const PAYMENT_METHODS = [
  "Transfer Bank",
  "QRIS",
  "E-Wallet (DANA / OVO / GoPay)",
  "Konfirmasi Langsung ke Developer",
];

export function ActivationOfferPanel({
  compact = false,
  onActivated,
}: ActivationOfferPanelProps) {
  const {
    config,
    nowMs,
    validityInfo,
    redeemActivationCode,
    getIssuedCodeState,
    myOrders,
    purchaseActivationPackage,
    dismissMyOrder,
  } = useLicense();

  const [codeInput, setCodeInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [redeemingOrderId, setRedeemingOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Package selection & purchase checkout state
  const activePlans = config.pricingPlans.filter((p) => p.isActive);
  const promoActive = isGlobalPromoCurrentlyActive(config.globalPromo, nowMs);
  const { developerContact } = config;

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [buyerName, setBuyerName] = useState("");
  const [buyerWhatsapp, setBuyerWhatsapp] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [paymentNote, setPaymentNote] = useState("");
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [purchaseFeedback, setPurchaseFeedback] = useState<{
    type: "success" | "error";
    text: string;
    order?: ActivationOrder;
  } | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const checkoutSectionRef = useRef<HTMLDivElement | null>(null);

  const selectedPlan: ActivationPricingPlan | null =
    activePlans.find((p) => p.id === selectedPlanId) || null;

  const triggerActivated = () => {
    if (onActivated) {
      window.setTimeout(onActivated, 900);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await redeemActivationCode(codeInput);
      setFeedback({ type: res.ok ? "success" : "error", text: res.message });
      if (res.ok) {
        setCodeInput("");
        setPurchaseFeedback(null);
        triggerActivated();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRedeemOrderCode = async (order: ActivationOrder) => {
    if (!order.issuedCode || redeemingOrderId) return;
    setRedeemingOrderId(order.id);
    setFeedback(null);
    try {
      const res = await redeemActivationCode(order.issuedCode);
      setFeedback({ type: res.ok ? "success" : "error", text: res.message });
      if (res.ok) {
        setPurchaseFeedback(null);
        triggerActivated();
      }
    } finally {
      setRedeemingOrderId(null);
    }
  };

  const handleSelectPlan = (plan: ActivationPricingPlan) => {
    setSelectedPlanId(plan.id);
    setPurchaseFeedback(null);
    window.setTimeout(() => {
      checkoutSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || isPurchasing) return;
    setIsPurchasing(true);
    setPurchaseFeedback(null);
    try {
      const createdOrder = await purchaseActivationPackage({
        planId: selectedPlan.id,
        buyerName,
        buyerWhatsapp,
        buyerEmail,
        paymentMethod,
        paymentNote,
      });

      setBuyerName("");
      setBuyerWhatsapp("");
      setBuyerEmail("");
      setPaymentNote("");
      setSelectedPlanId(null);

      setPurchaseFeedback({
        type: "success",
        order: createdOrder,
        text:
          createdOrder.status === "APPROVED" && createdOrder.issuedCode
            ? createdOrder.finalPrice === 0
              ? `Paket gratis ${createdOrder.planName} (Rp 0) berhasil diproses! Kode aktivasi otomatis diterbitkan di bawah tanpa perlu verifikasi.`
              : `Pembelian paket ${createdOrder.planName} berhasil! Kode aktivasi Anda sudah terbit di bawah dan siap digunakan.`
            : `Pesanan ${createdOrder.orderNumber} untuk ${createdOrder.planName} berhasil dikirim. Silakan lakukan pembayaran/konfirmasi agar Developer segera menerbitkan kode aktivasi Anda.`,
      });
    } catch (err) {
      setPurchaseFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memproses pembelian paket.",
      });
    } finally {
      setIsPurchasing(false);
    }
  };

  const handleCopyCode = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeId(id);
      window.setTimeout(() => setCopiedCodeId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const buildOrderMessage = (planLabel?: string, priceText?: string, order?: ActivationOrder) => {
    const lines = [
      `Halo ${developerContact.displayName || "Developer"}, saya ingin membeli / mengonfirmasi pembayaran paket aktivasi aplikasi AF Faktur.`,
      order ? `No. Pesanan: ${order.orderNumber}` : "",
      order?.buyerName ? `Nama / Usaha: ${order.buyerName}` : "",
      planLabel ? `Paket pilihan: ${planLabel}${priceText ? ` (${priceText})` : ""}` : "",
      order?.paymentMethod ? `Metode Pembayaran: ${order.paymentMethod}` : "",
      order?.paymentNote ? `Catatan: ${order.paymentNote}` : "",
      "Mohon verifikasi pembayaran dan terbitkan kode aktivasi saya. Terima kasih.",
    ];
    return lines.filter(Boolean).join("\n");
  };

  const defaultWaUrl = buildWhatsAppPurchaseUrl(
    developerContact.whatsapp,
    buildOrderMessage()
  );
  const defaultMailUrl = buildEmailPurchaseUrl(
    developerContact.email,
    "Pembelian Kode Aktivasi AF Faktur",
    buildOrderMessage()
  );

  const selectedPlanPricing = selectedPlan
    ? calculatePlanPricing(selectedPlan, config.globalPromo, nowMs)
    : null;

  return (
    <div className={compact ? "space-y-4" : "space-y-5"}>
      {/* Masa Aktif Summary Strip */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 ${
          validityInfo.tone === "emerald"
            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
            : validityInfo.tone === "amber"
            ? "bg-amber-50 border-amber-200 text-amber-900"
            : "bg-rose-50 border-rose-200 text-rose-900"
        }`}
      >
        <div className="flex items-center gap-2.5">
          {validityInfo.isLifetime ? (
            <InfinityIcon size={18} className="shrink-0" />
          ) : (
            <Clock size={18} className="shrink-0" />
          )}
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wide">
              Masa Aktif Aplikasi: {validityInfo.statusLabel}
            </div>
            <div className="text-[11px] opacity-85">{validityInfo.detailLabel}</div>
          </div>
        </div>
        {config.licenseStatus.planLabel && (
          <span className="px-2.5 py-1 rounded-lg bg-white/80 border border-black/10 text-[11px] font-bold">
            {config.licenseStatus.planLabel}
          </span>
        )}
      </div>

      {/* Activation Code Form */}
      <form
        onSubmit={handleRedeem}
        className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 space-y-3"
      >
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <KeyRound size={16} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">Masukkan Kode Aktivasi</h4>
            <p className="text-[11px] text-slate-500">
              Punya kode aktivasi dari Developer? Masukkan untuk membuka kembali aplikasi (sekali pakai).
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={codeInput}
            onChange={(e) => {
              setFeedback(null);
              setCodeInput(e.target.value.toUpperCase());
            }}
            placeholder="Contoh: AF-XXXX-XXXX-XXXX"
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono font-bold tracking-wider text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={!codeInput.trim() || isSubmitting}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs sm:text-sm font-bold text-white shadow-sm transition-all disabled:opacity-50 whitespace-nowrap"
          >
            {isSubmitting ? "Memverifikasi..." : "Aktifkan Kode"}
          </button>
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold border ${
              feedback.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </form>

      {/* Global Promo Banner */}
      {promoActive && (
        <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
                <Sparkles size={11} />
                {config.globalPromo.badge || "PROMO SPESIAL"}
              </span>
              <span className="text-sm font-extrabold text-amber-950">
                {config.globalPromo.title}
              </span>
            </div>
            {config.globalPromo.note && (
              <p className="text-xs text-amber-900/80">{config.globalPromo.note}</p>
            )}
          </div>
          {config.globalPromo.endDate && (
            <span className="text-[11px] font-bold text-amber-800 bg-white/80 border border-amber-200 px-2.5 py-1 rounded-lg shrink-0">
              s/d {config.globalPromo.endDate}
            </span>
          )}
        </div>
      )}

      {/* Pricing Plans Selection Grid */}
      {activePlans.length > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Tag size={14} className="text-indigo-600" />
              <span>Pilih Paket Aktivasi untuk Dibeli</span>
            </h4>
            {config.autoFulfillOrders && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                <Zap size={11} />
                Kode Terbit Otomatis Setelah Order
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {activePlans.map((plan) => {
              const pricing = calculatePlanPricing(plan, config.globalPromo, nowMs);
              const isSelected = selectedPlanId === plan.id;
              const categoryLabel = formatPackageCategoryBadge(
                plan.durationType,
                plan.durationUnit
              );

              return (
                <div
                  key={plan.id}
                  onClick={() => handleSelectPlan(plan)}
                  className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 cursor-pointer transition-all ${
                    isSelected
                      ? "border-indigo-600 bg-indigo-50/70 shadow-md ring-2 ring-indigo-500/30"
                      : plan.isPopular
                      ? "border-indigo-300 bg-indigo-50/30 hover:border-indigo-500 shadow-xs"
                      : "border-slate-200 bg-white hover:border-indigo-300"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-extrabold uppercase tracking-wider">
                        {categoryLabel}
                      </span>
                      {(plan.promoLabel || plan.isPopular) && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-bold uppercase shrink-0">
                          {plan.promoLabel || "POPULER"}
                        </span>
                      )}
                    </div>

                    <div className="text-sm font-extrabold text-slate-900 leading-snug">
                      {plan.name}
                    </div>

                    <div className="text-[11px] font-semibold text-indigo-700">
                      Masa Aktif:{" "}
                      {formatDurationLabel(
                        plan.durationType,
                        plan.durationValue,
                        plan.durationUnit,
                        plan.durationDays
                      )}
                    </div>

                    <div className="pt-1">
                      {pricing.effectiveDiscountPercent > 0 && (
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="line-through text-slate-400">
                            {formatCurrency(pricing.basePrice)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                            Hemat {pricing.effectiveDiscountPercent}%
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-lg font-black text-slate-900">
                          {pricing.finalPrice === 0 ? "Gratis (Rp 0)" : formatCurrency(pricing.finalPrice)}
                        </span>
                        {pricing.finalPrice === 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                            <Zap size={10} />
                            Kode Otomatis
                          </span>
                        )}
                      </div>
                    </div>

                    {plan.description && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {plan.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectPlan(plan);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all ${
                      isSelected
                        ? "bg-indigo-700 text-white shadow-sm"
                        : "bg-indigo-600 hover:bg-indigo-700 text-white"
                    }`}
                  >
                    <ShoppingCart size={14} />
                    <span>
                      {isSelected
                        ? "Paket Dipilih (Isi Form di Bawah)"
                        : pricing.finalPrice === 0
                        ? "Ambil Paket Gratis (Rp 0)"
                        : "Pilih & Beli Paket"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-xs text-slate-600 text-center">
          Saat ini belum ada paket aktivasi yang ditampilkan. Silakan hubungi Developer di bawah untuk pemesanan kode aktivasi.
        </div>
      )}

      {/* Package Checkout Form */}
      {selectedPlan && selectedPlanPricing && (
        <div
          ref={checkoutSectionRef}
          className="rounded-2xl border-2 border-indigo-500/40 bg-indigo-50/40 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <ShoppingCart size={18} />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  Formulir Pembelian: {selectedPlan.name}
                </h4>
                <p className="text-[11px] text-slate-600">
                  Durasi:{" "}
                  <span className="font-bold text-indigo-700">
                    {formatDurationLabel(
                      selectedPlan.durationType,
                      selectedPlan.durationValue,
                      selectedPlan.durationUnit,
                      selectedPlan.durationDays
                    )}
                  </span>{" "}
                  · Total Tagihan:{" "}
                  <span className="font-extrabold text-slate-900">
                    {formatCurrency(selectedPlanPricing.finalPrice)}
                  </span>
                  {selectedPlanPricing.effectiveDiscountPercent > 0 && (
                    <span className="ml-1.5 text-emerald-700 font-bold">
                      (Hemat {selectedPlanPricing.effectiveDiscountPercent}%)
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlanId(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white"
              title="Batalkan pilihan paket"
            >
              <X size={16} />
            </button>
          </div>

          {selectedPlanPricing.finalPrice === 0 ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-[11px] text-emerald-900 leading-relaxed flex items-start gap-2">
              <Zap size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">Paket Gratis (Rp 0) — Penerbitan Otomatis</span>
                Kode aktivasi akan langsung dibuat secara otomatis setelah Anda mengisi nama dan menekan tombol di bawah, tanpa menunggu verifikasi Developer.
              </div>
            </div>
          ) : (
            developerContact.paymentNote && (
              <div className="rounded-xl bg-white border border-indigo-200 px-3.5 py-2.5 text-[11px] text-slate-700 leading-relaxed">
                <span className="font-bold text-indigo-700 block mb-0.5">
                  Informasi Pembayaran Developer:
                </span>
                {developerContact.paymentNote}
              </div>
            )
          )}

          <form onSubmit={handleSubmitPurchase} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Nama Lengkap / Nama Usaha *
                </label>
                <input
                  type="text"
                  required
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Contoh: Toko Berkah Jaya"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {selectedPlanPricing.finalPrice === 0
                    ? "Nomor WhatsApp (Opsional)"
                    : "Nomor WhatsApp *"}
                </label>
                <input
                  type="text"
                  value={buyerWhatsapp}
                  onChange={(e) => setBuyerWhatsapp(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {selectedPlanPricing.finalPrice === 0
                    ? "Email (Opsional)"
                    : "Email (Opsional jika WA diisi)"}
                </label>
                <input
                  type="email"
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="Contoh: toko@email.com"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {selectedPlanPricing.finalPrice > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {selectedPlanPricing.finalPrice > 0 && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Catatan Pembayaran / Nama Pengirim Transfer (Opsional)
                </label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Contoh: Transfer BCA a.n Budi Santoso / Sudah bayar via QRIS"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSelectedPlanId(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isPurchasing}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs sm:text-sm font-bold text-white shadow-sm disabled:opacity-50"
              >
                {selectedPlanPricing.finalPrice === 0 ? <Zap size={14} /> : <Send size={14} />}
                <span>
                  {isPurchasing
                    ? "Memproses Pesanan..."
                    : selectedPlanPricing.finalPrice === 0
                    ? "Buat & Dapatkan Kode Gratis (Rp 0)"
                    : config.autoFulfillOrders
                    ? `Beli & Dapatkan Kode (${formatCurrency(selectedPlanPricing.finalPrice)})`
                    : `Kirim Pesanan Paket (${formatCurrency(selectedPlanPricing.finalPrice)})`}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Submission Result Banner */}
      {purchaseFeedback && (
        <div
          className={`rounded-2xl border p-4 space-y-2 text-xs ${
            purchaseFeedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <div className="flex items-start gap-2 font-semibold">
            {purchaseFeedback.type === "success" ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{purchaseFeedback.text}</span>
          </div>
        </div>
      )}

      {/* User Orders & Issued Activation Codes */}
      {myOrders.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Receipt size={14} className="text-indigo-600" />
              <span>Pesanan & Kode Aktivasi Saya ({myOrders.length})</span>
            </h4>
            <span className="text-[10px] text-slate-500">
              Status diperbarui otomatis secara real-time
            </span>
          </div>

          <div className="space-y-2.5">
            {myOrders.map((order) => {
              const codeState = order.issuedCode ? getIssuedCodeState(order.issuedCode) : "DELETED";
              const codeUnavailable = order.status === "APPROVED" && codeState !== "READY";
              const waConfirmUrl = buildWhatsAppPurchaseUrl(
                developerContact.whatsapp,
                buildOrderMessage(
                  order.planName,
                  formatCurrency(order.finalPrice),
                  order
                )
              );
              const mailConfirmUrl = buildEmailPurchaseUrl(
                developerContact.email,
                `Konfirmasi Pembayaran ${order.orderNumber} - ${order.planName}`,
                buildOrderMessage(
                  order.planName,
                  formatCurrency(order.finalPrice),
                  order
                )
              );

              return (
                <div
                  key={order.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    order.status === "APPROVED"
                      ? codeUnavailable
                        ? "bg-slate-50 border-slate-200"
                        : "bg-emerald-50/70 border-emerald-200"
                      : order.status === "REJECTED"
                      ? "bg-rose-50/60 border-rose-200"
                      : "bg-amber-50/60 border-amber-200"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-extrabold text-slate-700">
                          {order.orderNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                            order.status === "APPROVED"
                              ? codeUnavailable
                                ? "bg-slate-600 text-white"
                                : "bg-emerald-600 text-white"
                              : order.status === "REJECTED"
                              ? "bg-rose-600 text-white"
                              : "bg-amber-500 text-white"
                          }`}
                        >
                          {order.status === "APPROVED"
                            ? codeState === "USED"
                              ? "Disetujui · Sudah Digunakan"
                              : codeState === "REVOKED"
                              ? "Disetujui · Kode Dinonaktifkan"
                              : codeState === "DELETED"
                              ? "Disetujui · Kode Tidak Tersedia"
                              : "Disetujui · Kode Siap"
                            : order.status === "REJECTED"
                            ? "Ditolak"
                            : "Menunggu Verifikasi"}
                        </span>
                      </div>
                      <div className="text-xs font-extrabold text-slate-900 mt-1">
                        {order.planName} · {formatCurrency(order.finalPrice)}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Pembeli: {order.buyerName} · {order.paymentMethod} ·{" "}
                        {formatIndonesianDateTime(order.createdAt)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => dismissMyOrder(order.id)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80"
                      title="Hapus dari daftar pesanan perangkat ini"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {order.status === "PENDING" && (
                    <div className="space-y-2 pt-1 border-t border-amber-200/70">
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        Pesanan tercatat. Kirim konfirmasi pembayaran ke Developer agar kode aktivasi langsung diterbitkan di sini:
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {waConfirmUrl && (
                          <a
                            href={waConfirmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white"
                          >
                            <MessageCircle size={13} />
                            <span>Konfirmasi via WhatsApp</span>
                          </a>
                        )}
                        {mailConfirmUrl && (
                          <a
                            href={mailConfirmUrl}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-[11px] font-bold text-white"
                          >
                            <Mail size={13} />
                            <span>Konfirmasi via Email</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {order.status === "APPROVED" && order.issuedCode && (
                    codeUnavailable ? (
                      <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600">
                          {codeState === "USED"
                            ? "Kode aktivasi sudah digunakan dan tidak ditampilkan lagi."
                            : "Kode aktivasi ini sudah dinonaktifkan atau dihapus oleh Developer."}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                          {codeState === "USED" ? "Sudah Dipakai" : "Tidak Berlaku"}
                        </span>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-white border border-emerald-300 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                              Kode Aktivasi Anda (Sekali Pakai)
                            </span>
                            <span className="font-mono text-base font-black tracking-wider text-slate-900">
                              {order.issuedCode}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyCode(order.issuedCode!, order.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700"
                            >
                              {copiedCodeId === order.id ? (
                                <Check size={13} className="text-emerald-600" />
                              ) : (
                                <Copy size={13} />
                              )}
                              <span>{copiedCodeId === order.id ? "Tersalin" : "Salin"}</span>
                            </button>
                            <button
                              type="button"
                              disabled={redeemingOrderId === order.id}
                              onClick={() => handleRedeemOrderCode(order)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white shadow-xs disabled:opacity-50"
                            >
                              <KeyRound size={13} />
                              <span>
                                {redeemingOrderId === order.id
                                  ? "Mengaktifkan..."
                                  : "Gunakan & Aktifkan Sekarang"}
                              </span>
                            </button>
                          </div>
                        </div>
                        {order.adminNote && (
                          <p className="text-[11px] text-slate-600">{order.adminNote}</p>
                        )}
                      </div>
                    )
                  )}

                  {order.status === "REJECTED" && order.adminNote && (
                    <p className="text-[11px] text-rose-800 pt-1 border-t border-rose-200">
                      Catatan Developer: {order.adminNote}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Developer Sales Contact Footer Box */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 uppercase tracking-wider">
          <ShieldCheck size={15} className="text-emerald-600" />
          <span>Kontak Resmi Developer untuk Pembelian & Bantuan</span>
        </div>

        {developerContact.paymentNote && (
          <p className="text-xs text-slate-600 leading-relaxed">
            {developerContact.paymentNote}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {defaultWaUrl && (
            <a
              href={defaultWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white shadow-xs transition-all"
            >
              <MessageCircle size={15} />
              <span>WhatsApp: {developerContact.whatsapp}</span>
            </a>
          )}
          {defaultMailUrl && (
            <a
              href={defaultMailUrl}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white shadow-xs transition-all"
            >
              <Mail size={15} />
              <span>Email: {developerContact.email}</span>
            </a>
          )}
          {!defaultWaUrl && !defaultMailUrl && (
            <span className="text-xs text-slate-500">
              Kontak penjual belum diatur oleh Developer ({developerContact.displayName}).
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
