import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Edit3,
  MessageCircle,
  Phone,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { id as idLocale } from "date-fns/locale";
import {
  Customer,
  CustomerFollowUpRecord,
  CustomerFollowUpStatus,
  CustomerPurchaseSummary,
} from "../types";
import { safeFormatDate } from "../utils";
import {
  DEFAULT_FOLLOW_UP_TEMPLATE,
  FOLLOW_UP_STATUS_LABELS,
  FOLLOW_UP_TEMPLATE_PRESETS,
  InactivityMetrics,
  buildFollowUpMessage,
  buildWhatsAppFollowUpUrl,
  normalizeWhatsAppPhone,
} from "../utils/inactiveCustomerParser";

export interface MessageTargetRow {
  customer: CustomerPurchaseSummary;
  metrics: InactivityMetrics;
  master?: Customer;
  followUp?: CustomerFollowUpRecord;
}

interface InactiveMessageModalProps {
  isOpen: boolean;
  mode: "single" | "bulk";
  targets: MessageTargetRow[];
  companyName?: string;
  template: string;
  onTemplateChange: (next: string) => void;
  onSavePhoneOverride: (customerKey: string, phone: string) => void;
  onMarkContacted: (customerKey: string) => void;
  onClose: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}

const VARIABLE_CHIPS = [
  { token: "{nama}", label: "Nama" },
  { token: "{tanggal_terakhir}", label: "Tgl Terakhir" },
  { token: "{lama_tidak_order}", label: "Lama Pasif" },
  { token: "{produk_teratas}", label: "Produk Teratas" },
  { token: "{perusahaan}", label: "Perusahaan" },
];

export function InactiveMessageModal({
  isOpen,
  mode,
  targets,
  companyName,
  template,
  onTemplateChange,
  onSavePhoneOverride,
  onMarkContacted,
  onClose,
  onNotify,
}: InactiveMessageModalProps) {
  const [autoMarkContacted, setAutoMarkContacted] = useState(true);
  const [onlyUncontacted, setOnlyUncontacted] = useState(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState(mode === "bulk");
  const [singleMessageDraft, setSingleMessageDraft] = useState("");
  const [phoneDrafts, setPhoneDrafts] = useState<Record<string, string>>({});
  const [sentKeys, setSentKeys] = useState<Set<string>>(() => new Set());
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const resolvePhone = (row: MessageTargetRow): string => {
    const key = row.customer.key;
    if (key in phoneDrafts) return phoneDrafts[key];
    return row.followUp?.phoneOverride ?? row.master?.phone ?? "";
  };

  useEffect(() => {
    if (!isOpen) return;
    setSentKeys(new Set());
    setSkippedKeys(new Set());
    setActiveIndex(0);
    setPhoneDrafts({});
    setOnlyUncontacted(false);
    setShowTemplateEditor(false);

    if (mode === "single" && targets[0]) {
      const r = targets[0];
      setSingleMessageDraft(
        buildFollowUpMessage({
          customerName: r.customer.name,
          lastOrderDate: r.customer.lastOrderDate,
          durationText: r.metrics.labelFull,
          companyName,
          topProduct: r.customer.topProducts[0]?.name,
          template,
        })
      );
    }
  }, [isOpen, mode, targets.length, targets[0]?.customer.key]);

  const effectiveTargets = useMemo(() => {
    if (mode === "single") return targets.slice(0, 1);
    if (!onlyUncontacted) return targets;
    return targets.filter((r) => {
      const st: CustomerFollowUpStatus = r.followUp?.status || "NONE";
      return st === "NONE";
    });
  }, [mode, targets, onlyUncontacted]);

  const withPhoneTargets = useMemo(
    () =>
      effectiveTargets.filter((r) =>
        Boolean(normalizeWhatsAppPhone(resolvePhone(r)))
      ),
    [effectiveTargets, phoneDrafts]
  );

  const missingPhoneCount = effectiveTargets.length - withPhoneTargets.length;
  const sentCount = effectiveTargets.filter((r) => sentKeys.has(r.customer.key)).length;
  const safeIndex = Math.min(
    Math.max(0, activeIndex),
    Math.max(0, effectiveTargets.length - 1)
  );
  const currentRow = effectiveTargets[safeIndex] || null;

  const progressPct =
    withPhoneTargets.length > 0
      ? Math.min(100, Math.round((sentCount / withPhoneTargets.length) * 100))
      : 0;

  if (!isOpen || targets.length === 0) return null;

  const buildRenderedMessage = (row: MessageTargetRow) =>
    buildFollowUpMessage({
      customerName: row.customer.name,
      lastOrderDate: row.customer.lastOrderDate,
      durationText: row.metrics.labelFull,
      companyName,
      topProduct: row.customer.topProducts[0]?.name,
      template,
    });

  const handleCopyText = async (text: string, id: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      onNotify("success", successLabel);
    } catch {
      onNotify("error", "Gagal menyalin teks ke clipboard.");
    }
  };

  const handlePhoneInputChange = (customerKey: string, val: string) => {
    setPhoneDrafts((prev) => ({ ...prev, [customerKey]: val }));
  };

  const handleSavePhone = (customerKey: string) => {
    const raw = (phoneDrafts[customerKey] ?? "").trim();
    onSavePhoneOverride(customerKey, raw);
    if (raw && !normalizeWhatsAppPhone(raw)) {
      onNotify("error", "Nomor WhatsApp minimal 8 digit angka.");
      return;
    }
    onNotify("success", raw ? "Nomor WhatsApp disimpan lokal di perangkat ini." : "Nomor WhatsApp lokal dihapus.");
  };

  const handleMarkSentAndAdvance = (row: MessageTargetRow, advance: boolean) => {
    const key = row.customer.key;
    setSentKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setSkippedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (autoMarkContacted) {
      onMarkContacted(key);
    }

    if (advance && mode === "bulk") {
      // Move to the next unsent row that has a valid phone, or just next row
      const nextWithPhoneIdx = effectiveTargets.findIndex(
        (r, i) =>
          i > safeIndex &&
          !sentKeys.has(r.customer.key) &&
          r.customer.key !== key &&
          Boolean(normalizeWhatsAppPhone(resolvePhone(r)))
      );
      if (nextWithPhoneIdx !== -1) {
        setActiveIndex(nextWithPhoneIdx);
      } else if (safeIndex < effectiveTargets.length - 1) {
        setActiveIndex(safeIndex + 1);
      }
    }
  };

  const handleSkipCurrent = () => {
    if (!currentRow) return;
    setSkippedKeys((prev) => {
      const next = new Set(prev);
      next.add(currentRow.customer.key);
      return next;
    });
    if (safeIndex < effectiveTargets.length - 1) {
      setActiveIndex(safeIndex + 1);
    }
  };

  const handleInsertVariable = (token: string) => {
    const next = template ? `${template} ${token}` : token;
    onTemplateChange(next);
    if (mode === "single" && currentRow) {
      setSingleMessageDraft(
        buildFollowUpMessage({
          customerName: currentRow.customer.name,
          lastOrderDate: currentRow.customer.lastOrderDate,
          durationText: currentRow.metrics.labelFull,
          companyName,
          topProduct: currentRow.customer.topProducts[0]?.name,
          template: next,
        })
      );
    }
  };

  const handleApplyPreset = (presetTemplate: string) => {
    onTemplateChange(presetTemplate);
    if (mode === "single" && currentRow) {
      setSingleMessageDraft(
        buildFollowUpMessage({
          customerName: currentRow.customer.name,
          lastOrderDate: currentRow.customer.lastOrderDate,
          durationText: currentRow.metrics.labelFull,
          companyName,
          topProduct: currentRow.customer.topProducts[0]?.name,
          template: presetTemplate,
        })
      );
    }
  };

  const handleCopyAllMessages = () => {
    if (effectiveTargets.length === 0) return;
    const text = effectiveTargets
      .map((r, i) => {
        const phone = normalizeWhatsAppPhone(resolvePhone(r));
        const phoneLine = phone ? `+${phone}` : "(Belum ada No. WA)";
        return `${i + 1}. ${r.customer.name} — ${phoneLine}\n${buildRenderedMessage(r)}`;
      })
      .join("\n\n----------------------------------------\n\n");
    void handleCopyText(
      text,
      "ALL_MESSAGES",
      `Berhasil menyalin ${effectiveTargets.length} pesan personalisasi ke clipboard.`
    );
  };

  const handleCopyAllPhones = () => {
    const uniquePhones = Array.from(
      new Set(
        withPhoneTargets
          .map((r) => normalizeWhatsAppPhone(resolvePhone(r)))
          .filter((p): p is string => Boolean(p))
      )
    );
    if (uniquePhones.length === 0) {
      onNotify("error", "Belum ada nomor WhatsApp valid pada daftar target.");
      return;
    }
    void handleCopyText(
      uniquePhones.join("\n"),
      "ALL_PHONES",
      `Berhasil menyalin ${uniquePhones.length} nomor WhatsApp.`
    );
  };

  const activePhone = currentRow ? resolvePhone(currentRow) : "";
  const activeWaUrl = currentRow
    ? buildWhatsAppFollowUpUrl({
        phone: activePhone,
        customerName: currentRow.customer.name,
        lastOrderDate: currentRow.customer.lastOrderDate,
        durationText: currentRow.metrics.labelFull,
        companyName,
        topProduct: currentRow.customer.topProducts[0]?.name,
        template,
        customMessage: mode === "single" ? singleMessageDraft : undefined,
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              {mode === "bulk" ? <Users size={20} /> : <MessageCircle size={20} />}
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                {mode === "bulk"
                  ? `Kirim Pesan ke Semua (${effectiveTargets.length} Konsumen)`
                  : `Kirim Pesan ke ${currentRow?.customer.name || "Konsumen"}`}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                {mode === "bulk"
                  ? "Gunakan antrean kirim cepat WhatsApp satu per satu tanpa terblokir browser, atau salin semua pesan sekaligus. Data tetap lokal di perangkat ini."
                  : "Ubah isi pesan bila perlu lalu kirim langsung via WhatsApp."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
            aria-label="Tutup jendela pesan"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Template Controls & Toggle */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowTemplateEditor((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 hover:text-blue-600 transition-colors"
              >
                <Edit3 size={14} />
                <span>{showTemplateEditor ? "Sembunyikan Template Pesan" : "Ubah Template Pesan"}</span>
              </button>

              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoMarkContacted}
                  onChange={(e) => setAutoMarkContacted(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Otomatis tandai &ldquo;Sudah Dihubungi&rdquo;</span>
              </label>
            </div>

            {showTemplateEditor && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200/80">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1 mr-1">
                    <Sparkles size={11} /> Preset:
                  </span>
                  {FOLLOW_UP_TEMPLATE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleApplyPreset(p.template)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        template.trim() === p.template.trim()
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-emerald-50"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(DEFAULT_FOLLOW_UP_TEMPLATE)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-slate-800 ml-auto"
                    title="Reset ke template bawaan"
                  >
                    <RotateCcw size={11} />
                    <span>Default</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={template}
                  onChange={(e) => {
                    const next = e.target.value;
                    onTemplateChange(next);
                    if (mode === "single" && currentRow) {
                      setSingleMessageDraft(
                        buildFollowUpMessage({
                          customerName: currentRow.customer.name,
                          lastOrderDate: currentRow.customer.lastOrderDate,
                          durationText: currentRow.metrics.labelFull,
                          companyName,
                          topProduct: currentRow.customer.topProducts[0]?.name,
                          template: next,
                        })
                      );
                    }
                  }}
                  placeholder="Tulis template pesan follow-up Anda..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 mr-0.5">
                    Sisipkan:
                  </span>
                  {VARIABLE_CHIPS.map((chip) => (
                    <button
                      key={chip.token}
                      type="button"
                      onClick={() => handleInsertVariable(chip.token)}
                      className="px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[10px] font-bold text-blue-700"
                    >
                      + {chip.label}
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-400 ml-auto">
                    Template tersimpan lokal di browser
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* SINGLE MODE */}
          {mode === "single" && currentRow && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold uppercase">
                      Order Terakhir
                    </span>
                    <span className="font-bold text-slate-800">
                      {safeFormatDate(currentRow.customer.lastOrderDate, "EEEE, dd MMM yyyy", {
                        locale: idLocale,
                      })}{" "}
                      <span className="text-rose-600">({currentRow.metrics.labelFull})</span>
                    </span>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">
                    Status: {FOLLOW_UP_STATUS_LABELS[currentRow.followUp?.status || "NONE"]}
                  </span>
                </div>

                {/* Local Phone Number Input */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600">
                    Nomor WhatsApp Tujuan{" "}
                    <span className="font-normal text-slate-400">
                      (tersimpan lokal jika diisi/diubah)
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Phone
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="tel"
                        value={activePhone}
                        onChange={(e) =>
                          handlePhoneInputChange(currentRow.customer.key, e.target.value)
                        }
                        placeholder="Contoh: 081234567890"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSavePhone(currentRow.customer.key)}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 shrink-0"
                    >
                      Simpan No.
                    </button>
                  </div>
                </div>

                {/* Editable Message Text */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-600">
                      Isi Pesan WhatsApp
                    </label>
                    <button
                      type="button"
                      onClick={() => setSingleMessageDraft(buildRenderedMessage(currentRow))}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Isi ulang dari template
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={singleMessageDraft}
                    onChange={(e) => setSingleMessageDraft(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      singleMessageDraft,
                      "SINGLE_MSG",
                      "Pesan berhasil disalin ke clipboard."
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                >
                  {copiedId === "SINGLE_MSG" ? <Check size={15} /> : <ClipboardCopy size={15} />}
                  <span>{copiedId === "SINGLE_MSG" ? "Tersalin" : "Salin Pesan"}</span>
                </button>
                {activeWaUrl ? (
                  <a
                    href={activeWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleMarkSentAndAdvance(currentRow, false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
                  >
                    <Send size={15} />
                    <span>Kirim via WhatsApp</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs sm:text-sm font-bold cursor-not-allowed"
                  >
                    <Send size={15} />
                    <span>Isi Nomor WA Terlebih Dahulu</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* BULK / BROADCAST QUEUE MODE */}
          {mode === "bulk" && (
            <div className="space-y-4">
              {/* Summary Bar & Bulk Copy Buttons */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    Siap Kirim: {withPhoneTargets.length}
                  </span>
                  {missingPhoneCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                      Belum Ada WA: {missingPhoneCount}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-bold">
                    Terkirim: {sentCount}
                  </span>
                </div>

                <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyUncontacted}
                    onChange={(e) => {
                      setOnlyUncontacted(e.target.checked);
                      setActiveIndex(0);
                    }}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Hanya yang belum dihubungi</span>
                </label>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                  <span>Progres Kirim Sesi Ini</span>
                  <span className="tabular-nums">
                    {sentCount} / {withPhoneTargets.length} ({progressPct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {effectiveTargets.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  Semua konsumen pada daftar ini sudah ditandai sudah dihubungi. Nonaktifkan filter{" "}
                  <strong>Hanya yang belum dihubungi</strong> untuk mengirim ulang.
                </div>
              ) : (
                <>
                  {/* Active Sequential Queue Card */}
                  {currentRow && (
                    <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                            Antrean #{safeIndex + 1} dari {effectiveTargets.length}
                          </span>
                          <h4 className="text-base font-extrabold text-slate-900 truncate">
                            {currentRow.customer.name}
                          </h4>
                          <p className="text-[11px] text-slate-600">
                            Order terakhir:{" "}
                            <strong>
                              {safeFormatDate(currentRow.customer.lastOrderDate, "dd MMM yyyy", {
                                locale: idLocale,
                              })}
                            </strong>{" "}
                            · {currentRow.metrics.labelFull}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={safeIndex === 0}
                            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40"
                            title="Sebelumnya"
                          >
                            <ChevronLeft size={15} />
                          </button>
                          <button
                            type="button"
                            disabled={safeIndex >= effectiveTargets.length - 1}
                            onClick={() =>
                              setActiveIndex((i) => Math.min(effectiveTargets.length - 1, i + 1))
                            }
                            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40"
                            title="Berikutnya"
                          >
                            <ChevronRight size={15} />
                          </button>
                        </div>
                      </div>

                      {/* Quick Local Phone Input */}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Phone
                            size={14}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                          />
                          <input
                            type="tel"
                            value={activePhone}
                            onChange={(e) =>
                              handlePhoneInputChange(currentRow.customer.key, e.target.value)
                            }
                            placeholder="Belum ada nomor WA — ketik 08xxxxxxxxxx"
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSavePhone(currentRow.customer.key)}
                          className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 shrink-0"
                        >
                          Simpan No.
                        </button>
                      </div>

                      {/* Message Preview */}
                      <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {buildRenderedMessage(currentRow)}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                buildRenderedMessage(currentRow),
                                `CUR_${currentRow.customer.key}`,
                                `Pesan untuk ${currentRow.customer.name} disalin.`
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                          >
                            <ClipboardCopy size={14} />
                            <span>Salin</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleSkipCurrent}
                            disabled={safeIndex >= effectiveTargets.length - 1}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 disabled:opacity-40"
                          >
                            <SkipForward size={14} />
                            <span>Lewati</span>
                          </button>
                        </div>

                        {activeWaUrl ? (
                          <a
                            href={activeWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleMarkSentAndAdvance(currentRow, true)}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
                          >
                            <Send size={15} />
                            <span>
                              {safeIndex < effectiveTargets.length - 1
                                ? "Kirim WA & Lanjut"
                                : "Kirim WhatsApp"}
                            </span>
                          </a>
                        ) : (
                          <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl">
                            Isi nomor WA terlebih dahulu atau klik Lewati
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Bulk Utility Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-xs font-extrabold text-slate-700">
                      Daftar Semua Penerima ({effectiveTargets.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAllPhones}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700"
                      >
                        {copiedId === "ALL_PHONES" ? <Check size={13} /> : <Phone size={13} />}
                        <span>Salin Semua No. WA ({withPhoneTargets.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyAllMessages}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-700"
                      >
                        {copiedId === "ALL_MESSAGES" ? (
                          <Check size={13} />
                        ) : (
                          <ClipboardCopy size={13} />
                        )}
                        <span>Salin Semua Pesan</span>
                      </button>
                    </div>
                  </div>

                  {/* Full Queue Table */}
                  <div className="rounded-xl border border-slate-200 overflow-hidden max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {effectiveTargets.map((row, idx) => {
                      const phone = resolvePhone(row);
                      const validPhone = normalizeWhatsAppPhone(phone);
                      const isSent = sentKeys.has(row.customer.key);
                      const isSkipped = skippedKeys.has(row.customer.key);
                      const isCurrent = idx === safeIndex;
                      const waUrl = validPhone
                        ? buildWhatsAppFollowUpUrl({
                            phone,
                            customerName: row.customer.name,
                            lastOrderDate: row.customer.lastOrderDate,
                            durationText: row.metrics.labelFull,
                            companyName,
                            topProduct: row.customer.topProducts[0]?.name,
                            template,
                          })
                        : null;

                      return (
                        <div
                          key={row.customer.key}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs transition-colors ${
                            isCurrent
                              ? "bg-emerald-50/70"
                              : isSent
                              ? "bg-slate-50/70 opacity-80"
                              : "bg-white hover:bg-slate-50"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveIndex(idx)}
                            className="min-w-0 flex-1 text-left flex items-center gap-2.5"
                          >
                            <span className="text-[11px] font-bold text-slate-400 w-6 shrink-0 tabular-nums">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {row.customer.name}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {validPhone ? `+${validPhone}` : "Belum ada No. WA"} ·{" "}
                                {row.metrics.labelShort}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSent ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 size={11} /> Terkirim
                              </span>
                            ) : isSkipped ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 text-[10px] font-bold">
                                Dilewati
                              </span>
                            ) : !validPhone ? (
                              <button
                                type="button"
                                onClick={() => setActiveIndex(idx)}
                                className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold hover:bg-amber-200"
                              >
                                + Isi No. WA
                              </button>
                            ) : null}

                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleMarkSentAndAdvance(row, false)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                title={`Kirim WA ke ${row.customer.name}`}
                              >
                                <MessageCircle size={12} />
                                <span>WA</span>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
