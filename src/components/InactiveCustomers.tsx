import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  FileDown,
  FileSpreadsheet,
  Filter,
  HardDrive,
  History,
  Info,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Receipt,
  RotateCcw,
  Search,
  Send,
  Trash2,
  TrendingDown,
  Upload,
  UserX,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { id as idLocale } from "date-fns/locale";
import {
  CompanyProfile,
  Customer,
  CustomerFollowUpRecord,
  CustomerFollowUpStatus,
  CustomerPurchaseSummary,
  InactiveCustomerDataset,
} from "../types";
import {
  formatCurrency,
  getTodayLocalISO,
  parseLocalDate,
  safeFormatDate,
} from "../utils";
import {
  DEFAULT_FOLLOW_UP_TEMPLATE,
  FOLLOW_UP_STATUS_LABELS,
  InactivityMetrics,
  buildFollowUpMessage,
  buildWhatsAppFollowUpUrl,
  calculateInactivityMetrics,
  downloadPurchaseReportTemplate,
  exportInactiveCustomersToExcel,
  isWalkInCustomerName,
  normalizeCustomerKey,
  parseCustomerPurchaseExcel,
} from "../utils/inactiveCustomerParser";
import {
  clearInactiveCustomerDataset,
  loadFollowUpMap,
  loadInactiveCustomerDataset,
  loadMessageTemplate,
  saveFollowUpMap,
  saveInactiveCustomerDataset,
  saveMessageTemplate,
} from "../utils/inactiveCustomerStorage";
import { Pagination } from "./Pagination";
import { InactiveMessageModal } from "./InactiveMessageModal";

interface InactiveCustomersProps {
  customers: Customer[];
  companyProfile?: CompanyProfile;
}

type FilterMode = "MIN" | "EXACT";
type BucketFilterId =
  | "ALL"
  | "active"
  | "m1"
  | "m2"
  | "m3"
  | "m4"
  | "m5"
  | "m6_11"
  | "m12_plus";
type SortOption =
  | "INACTIVE_DESC"
  | "INACTIVE_ASC"
  | "SPEND_DESC"
  | "ORDERS_DESC"
  | "NAME_ASC"
  | "NAME_DESC";
type ReferenceDateMode = "MAX_DATA" | "TODAY" | "CUSTOM";

interface EnrichedCustomerRow {
  customer: CustomerPurchaseSummary;
  metrics: InactivityMetrics;
  master?: Customer;
  followUp?: CustomerFollowUpRecord;
}

const CHART_BUCKETS: {
  id: Exclude<BucketFilterId, "ALL">;
  label: string;
  fullLabel: string;
  color: string;
  minMonths: number;
}[] = [
  { id: "active", label: "< 1 bln", fullLabel: "Aktif (< 1 Bulan)", color: "#10b981", minMonths: 0 },
  { id: "m1", label: "1 bln", fullLabel: "1 Bulan Tidak Order", color: "#f59e0b", minMonths: 1 },
  { id: "m2", label: "2 bln", fullLabel: "2 Bulan Tidak Order", color: "#f97316", minMonths: 2 },
  { id: "m3", label: "3 bln", fullLabel: "3 Bulan Tidak Order", color: "#ef4444", minMonths: 3 },
  { id: "m4", label: "4 bln", fullLabel: "4 Bulan Tidak Order", color: "#e11d48", minMonths: 4 },
  { id: "m5", label: "5 bln", fullLabel: "5 Bulan Tidak Order", color: "#be123c", minMonths: 5 },
  { id: "m6_11", label: "6–11 bln", fullLabel: "6–11 Bulan Tidak Order", color: "#9333ea", minMonths: 6 },
  { id: "m12_plus", label: "≥ 12 bln", fullLabel: "1 Tahun+ Tidak Order", color: "#475569", minMonths: 12 },
];

const FOLLOW_UP_STYLE: Record<CustomerFollowUpStatus, string> = {
  NONE: "bg-slate-100 text-slate-600 border-slate-200",
  CONTACTED: "bg-blue-50 text-blue-700 border-blue-200",
  WAITING_REPLY: "bg-amber-50 text-amber-800 border-amber-200",
  PROMISED_ORDER: "bg-emerald-50 text-emerald-700 border-emerald-200",
  LOST: "bg-rose-50 text-rose-700 border-rose-200",
};

function getInactivityBadgeClass(completedMonths: number): string {
  if (completedMonths >= 12) return "bg-slate-800 text-white border-slate-900";
  if (completedMonths >= 6) return "bg-purple-100 text-purple-800 border-purple-200";
  if (completedMonths >= 3) return "bg-rose-100 text-rose-800 border-rose-200";
  if (completedMonths >= 2) return "bg-orange-100 text-orange-800 border-orange-200";
  if (completedMonths >= 1) return "bg-amber-100 text-amber-900 border-amber-200";
  return "bg-emerald-100 text-emerald-800 border-emerald-200";
}

function formatMonthLabel(monthIso: string): string {
  const [y, m] = monthIso.split("-");
  if (!y || !m) return monthIso;
  const d = new Date(Number(y), Number(m) - 1, 1);
  return safeFormatDate(d, "MMM yy", { locale: idLocale }, monthIso);
}

function buildMonthlySeries(
  customer: CustomerPurchaseSummary,
  referenceDate: string
): { month: string; label: string; amount: number; orders: number }[] {
  const start = parseLocalDate(customer.firstOrderDate);
  const end = parseLocalDate(referenceDate);
  if (!start || !end) return [];

  const result: { month: string; label: string; amount: number; orders: number }[] = [];
  const startCursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const endCursor = new Date(end.getFullYear(), end.getMonth(), 1);

  // Limit span to last 18 months so chart stays legible
  const monthsDiff =
    (endCursor.getFullYear() - startCursor.getFullYear()) * 12 +
    (endCursor.getMonth() - startCursor.getMonth());
  if (monthsDiff > 17) {
    startCursor.setMonth(endCursor.getMonth() - 17);
    startCursor.setFullYear(endCursor.getFullYear() - (endCursor.getMonth() < 17 ? 0 : 0));
  }
  const safeStart =
    monthsDiff > 17
      ? new Date(endCursor.getFullYear(), endCursor.getMonth() - 17, 1)
      : startCursor;

  const cursor = new Date(safeStart.getFullYear(), safeStart.getMonth(), 1);
  while (cursor.getTime() <= endCursor.getTime() && result.length < 24) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
    const entry = customer.monthlyTotals?.[key] || { orders: 0, amount: 0 };
    result.push({
      month: key,
      label: formatMonthLabel(key),
      amount: Math.round(entry.amount),
      orders: entry.orders,
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
}

export function InactiveCustomers({
  customers,
  companyProfile,
}: InactiveCustomersProps) {
  const [dataset, setDataset] = useState<InactiveCustomerDataset | null>(null);
  const [followUps, setFollowUps] = useState<Record<string, CustomerFollowUpRecord>>({});
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);

  const [uploadMode, setUploadMode] = useState<"merge" | "replace">("merge");
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [showUploadHistory, setShowUploadHistory] = useState(false);
  const [showUploadPanel, setShowUploadPanel] = useState(false);

  const [refDateMode, setRefDateMode] = useState<ReferenceDateMode>("MAX_DATA");
  const [customRefDate, setCustomRefDate] = useState<string>(getTodayLocalISO());
  const [hideWalkIn, setHideWalkIn] = useState(true);

  const [filterMode, setFilterMode] = useState<FilterMode>("MIN");
  const [minMonthsFilter, setMinMonthsFilter] = useState<number>(1);
  const [bucketFilter, setBucketFilter] = useState<BucketFilterId>("ALL");
  const [followUpFilter, setFollowUpFilter] = useState<CustomerFollowUpStatus | "ALL">("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("INACTIVE_DESC");

  const [pageSize, setPageSize] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState<CustomerFollowUpStatus>("NONE");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [quickLookupQuery, setQuickLookupQuery] = useState("");
  const [quickLookupSelectedKey, setQuickLookupSelectedKey] = useState<string | null>(null);
  const [quickLookupOpen, setQuickLookupOpen] = useState(false);
  const quickLookupBoxRef = useRef<HTMLDivElement>(null);

  const [messageTemplate, setMessageTemplate] = useState<string>(DEFAULT_FOLLOW_UP_TEMPLATE);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [messageModal, setMessageModal] = useState<{
    isOpen: boolean;
    mode: "single" | "bulk";
    targets: EnrichedCustomerRow[];
  }>({ isOpen: false, mode: "bulk", targets: [] });

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedDataset, loadedFollowUps] = await Promise.all([
          loadInactiveCustomerDataset(),
          Promise.resolve(loadFollowUpMap()),
        ]);
        if (!cancelled) {
          setDataset(loadedDataset);
          setFollowUps(loadedFollowUps);
          const savedTpl = loadMessageTemplate();
          if (savedTpl) setMessageTemplate(savedTpl);
        }
      } catch (err) {
        console.error("Failed loading inactive customer dataset:", err);
      } finally {
        if (!cancelled) setIsLoadingInitial(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        quickLookupBoxRef.current &&
        !quickLookupBoxRef.current.contains(e.target as Node)
      ) {
        setQuickLookupOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const masterCustomerMap = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((c) => {
      map.set(normalizeCustomerKey(c.name), c);
    });
    return map;
  }, [customers]);

  const effectiveRefDate = useMemo(() => {
    if (refDateMode === "TODAY") return getTodayLocalISO();
    if (refDateMode === "CUSTOM" && customRefDate) return customRefDate;
    return dataset?.maxDate || getTodayLocalISO();
  }, [refDateMode, customRefDate, dataset?.maxDate]);

  const allDatasetRows = useMemo<EnrichedCustomerRow[]>(() => {
    if (!dataset) return [];
    return dataset.customers.map((c) => ({
      customer: c,
      metrics: calculateInactivityMetrics(c.lastOrderDate, effectiveRefDate),
      master: masterCustomerMap.get(c.key),
      followUp: followUps[c.key],
    }));
  }, [dataset, effectiveRefDate, masterCustomerMap, followUps]);

  const enrichedAllRows = useMemo<EnrichedCustomerRow[]>(() => {
    return allDatasetRows.filter(
      (row) => !(hideWalkIn && isWalkInCustomerName(row.customer.name))
    );
  }, [allDatasetRows, hideWalkIn]);

  const quickLookupMatches = useMemo(() => {
    const q = quickLookupQuery.trim().toLowerCase();
    const base = [...allDatasetRows].sort((a, b) =>
      b.customer.lastOrderDate.localeCompare(a.customer.lastOrderDate)
    );
    if (!q) return base.slice(0, 8);
    return base
      .filter((r) => {
        if (r.customer.name.toLowerCase().includes(q)) return true;
        if (r.master?.phone && r.master.phone.toLowerCase().includes(q)) return true;
        if (r.customer.invoices.some((i) => i.invoiceNumber.toLowerCase().includes(q))) return true;
        return false;
      })
      .slice(0, 12);
  }, [allDatasetRows, quickLookupQuery]);

  const quickLookupRow = useMemo(() => {
    if (!quickLookupSelectedKey) return null;
    return allDatasetRows.find((r) => r.customer.key === quickLookupSelectedKey) || null;
  }, [allDatasetRows, quickLookupSelectedKey]);

  const walkInExcludedCount = useMemo(() => {
    if (!dataset) return 0;
    return dataset.customers.filter((c) => isWalkInCustomerName(c.name)).length;
  }, [dataset]);

  const bucketStats = useMemo(() => {
    const counts: Record<Exclude<BucketFilterId, "ALL">, { count: number; totalAmount: number }> = {
      active: { count: 0, totalAmount: 0 },
      m1: { count: 0, totalAmount: 0 },
      m2: { count: 0, totalAmount: 0 },
      m3: { count: 0, totalAmount: 0 },
      m4: { count: 0, totalAmount: 0 },
      m5: { count: 0, totalAmount: 0 },
      m6_11: { count: 0, totalAmount: 0 },
      m12_plus: { count: 0, totalAmount: 0 },
    };

    for (const row of enrichedAllRows) {
      const b = row.metrics.bucketKey;
      counts[b].count += 1;
      counts[b].totalAmount += row.customer.totalAmount;
    }

    return CHART_BUCKETS.map((meta) => ({
      ...meta,
      count: counts[meta.id].count,
      totalAmount: counts[meta.id].totalAmount,
    }));
  }, [enrichedAllRows]);

  const cumulativeCounts = useMemo(() => {
    const thresholds = [1, 2, 3, 4, 5, 6, 12];
    const map: Record<number, number> = {};
    for (const t of thresholds) {
      map[t] = enrichedAllRows.filter((r) => r.metrics.completedMonths >= t).length;
    }
    return map;
  }, [enrichedAllRows]);

  const filteredRows = useMemo(() => {
    let list = enrichedAllRows;

    if (filterMode === "MIN") {
      if (minMonthsFilter > 0) {
        list = list.filter((r) => r.metrics.completedMonths >= minMonthsFilter);
      }
    } else if (bucketFilter !== "ALL") {
      list = list.filter((r) => r.metrics.bucketKey === bucketFilter);
    }

    if (followUpFilter !== "ALL") {
      list = list.filter((r) => (r.followUp?.status || "NONE") === followUpFilter);
    }

    const q = searchTerm.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        if (r.customer.name.toLowerCase().includes(q)) return true;
        if (r.master?.phone && r.master.phone.toLowerCase().includes(q)) return true;
        if (r.master?.address && r.master.address.toLowerCase().includes(q)) return true;
        if (r.customer.topProducts.some((p) => p.name.toLowerCase().includes(q))) return true;
        if (r.customer.invoices.some((i) => i.invoiceNumber.toLowerCase().includes(q))) return true;
        return false;
      });
    }

    const sorted = [...list].sort((a, b) => {
      if (sortBy === "INACTIVE_DESC") {
        return (
          b.metrics.daysInactive - a.metrics.daysInactive ||
          b.customer.totalAmount - a.customer.totalAmount
        );
      }
      if (sortBy === "INACTIVE_ASC") {
        return (
          a.metrics.daysInactive - b.metrics.daysInactive ||
          b.customer.totalAmount - a.customer.totalAmount
        );
      }
      if (sortBy === "SPEND_DESC") {
        return b.customer.totalAmount - a.customer.totalAmount;
      }
      if (sortBy === "ORDERS_DESC") {
        return b.customer.totalInvoices - a.customer.totalInvoices;
      }
      if (sortBy === "NAME_DESC") {
        return b.customer.name.localeCompare(a.customer.name, "id");
      }
      return a.customer.name.localeCompare(b.customer.name, "id");
    });

    return sorted;
  }, [enrichedAllRows, filterMode, minMonthsFilter, bucketFilter, followUpFilter, searchTerm, sortBy]);

  const hiddenSearchMatchesCount = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return 0;
    const isFilterNarrowed =
      (filterMode === "MIN" && minMonthsFilter > 0) ||
      (filterMode === "EXACT" && bucketFilter !== "ALL") ||
      followUpFilter !== "ALL";
    if (!isFilterNarrowed) return 0;

    const totalMatching = enrichedAllRows.filter((r) => {
      if (r.customer.name.toLowerCase().includes(q)) return true;
      if (r.master?.phone && r.master.phone.toLowerCase().includes(q)) return true;
      if (r.master?.address && r.master.address.toLowerCase().includes(q)) return true;
      if (r.customer.topProducts.some((p) => p.name.toLowerCase().includes(q))) return true;
      if (r.customer.invoices.some((i) => i.invoiceNumber.toLowerCase().includes(q))) return true;
      return false;
    }).length;
    return Math.max(0, totalMatching - filteredRows.length);
  }, [enrichedAllRows, filteredRows.length, searchTerm, filterMode, minMonthsFilter, bucketFilter, followUpFilter]);

  const filterLabel = useMemo(() => {
    if (filterMode === "MIN") {
      if (minMonthsFilter <= 0) return "Semua Konsumen";
      return `≥ ${minMonthsFilter} Bulan Tidak Order`;
    }
    if (bucketFilter === "ALL") return "Semua Konsumen";
    return CHART_BUCKETS.find((b) => b.id === bucketFilter)?.fullLabel || "Semua Konsumen";
  }, [filterMode, minMonthsFilter, bucketFilter]);

  const summaryKpi = useMemo(() => {
    const totalCustomers = enrichedAllRows.length;
    const filteredCount = filteredRows.length;
    const percent =
      totalCustomers > 0 ? Math.round((filteredCount / totalCustomers) * 100) : 0;
    const filteredSpend = filteredRows.reduce((s, r) => s + r.customer.totalAmount, 0);
    const avgDays =
      filteredCount > 0
        ? Math.round(
            filteredRows.reduce((s, r) => s + r.metrics.daysInactive, 0) / filteredCount
          )
        : 0;
    const avgMonths = Math.round((avgDays / 30.4375) * 10) / 10;
    return {
      totalCustomers,
      filteredCount,
      percent,
      filteredSpend,
      avgDays,
      avgMonths,
    };
  }, [enrichedAllRows, filteredRows]);

  const totalPages = pageSize > 0 ? Math.ceil(filteredRows.length / pageSize) : 1;
  const safeCurrentPage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));
  const paginatedRows =
    pageSize === 0
      ? filteredRows
      : filteredRows.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize);

  const selectedRow = useMemo(() => {
    if (!selectedRowKey) return null;
    return allDatasetRows.find((r) => r.customer.key === selectedRowKey) || null;
  }, [selectedRowKey, allDatasetRows]);

  useEffect(() => {
    if (!selectedRow) return;
    setStatusDraft(selectedRow.followUp?.status || "NONE");
    setNoteDraft(selectedRow.followUp?.note || "");
  }, [selectedRow?.customer.key]);

  const processExcelFile = async (file: File) => {
    if (isProcessingFile) return;
    const ext = file.name.toLowerCase();
    if (!ext.endsWith(".xlsx") && !ext.endsWith(".xls") && !ext.endsWith(".csv")) {
      showNotice("error", "Format file tidak didukung. Gunakan file Excel (.xlsx, .xls) atau .csv.");
      return;
    }

    setIsProcessingFile(true);
    try {
      const effectiveMode = dataset ? uploadMode : "replace";
      const parsed = await parseCustomerPurchaseExcel(file, effectiveMode, dataset);
      await saveInactiveCustomerDataset(parsed.dataset);
      setDataset(parsed.dataset);
      setShowUploadPanel(false);
      setCurrentPage(1);
      if (refDateMode === "MAX_DATA") {
        // automatically reflects new maxDate via memo
      }

      const skippedMsg =
        parsed.skippedRows > 0 ? ` (${parsed.skippedRows} baris non-transaksi dilewati)` : "";
      showNotice(
        "success",
        `Berhasil memproses "${file.name}" (sheet: ${parsed.sheetName}) — ${parsed.uploadLog.rowCount.toLocaleString(
          "id-ID"
        )} baris item, ${parsed.uploadLog.invoiceCount.toLocaleString(
          "id-ID"
        )} invoice, ${parsed.uploadLog.customerCount.toLocaleString(
          "id-ID"
        )} konsumen${skippedMsg}.`
      );
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error ? err.message : "Gagal membaca file Excel pembelanjaan konsumen."
      );
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processExcelFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processExcelFile(file);
  };

  const resolveRowPhone = (row: EnrichedCustomerRow): string =>
    row.followUp?.phoneOverride ?? row.master?.phone ?? "";

  const handleTemplateChange = (nextTemplate: string) => {
    setMessageTemplate(nextTemplate);
    saveMessageTemplate(nextTemplate);
  };

  const handleSavePhoneOverride = (customerKey: string, phone: string) => {
    const cleanPhone = phone.trim().slice(0, 30);
    setFollowUps((prev) => {
      const existing = prev[customerKey];
      const next: Record<string, CustomerFollowUpRecord> = {
        ...prev,
        [customerKey]: {
          status: existing?.status || "NONE",
          note: existing?.note || "",
          phoneOverride: cleanPhone || undefined,
          updatedAt: new Date().toISOString(),
        },
      };
      saveFollowUpMap(next);
      return next;
    });
  };

  const handleQuickStatusChange = (customerKey: string, status: CustomerFollowUpStatus) => {
    setFollowUps((prev) => {
      const existing = prev[customerKey];
      const next: Record<string, CustomerFollowUpRecord> = {
        ...prev,
        [customerKey]: {
          status,
          note: existing?.note || "",
          phoneOverride: existing?.phoneOverride,
          updatedAt: new Date().toISOString(),
        },
      };
      saveFollowUpMap(next);
      return next;
    });
  };

  const handleSaveDetailFollowUp = () => {
    if (!selectedRow) return;
    const key = selectedRow.customer.key;
    setFollowUps((prev) => {
      const existing = prev[key];
      const next: Record<string, CustomerFollowUpRecord> = {
        ...prev,
        [key]: {
          status: statusDraft,
          note: noteDraft.trim().slice(0, 500),
          phoneOverride: existing?.phoneOverride,
          updatedAt: new Date().toISOString(),
        },
      };
      saveFollowUpMap(next);
      return next;
    });
    showNotice("success", `Status & catatan follow-up untuk "${selectedRow.customer.name}" disimpan.`);
  };

  const handleCopyFollowUpMessage = async (row: EnrichedCustomerRow) => {
    const msg = buildFollowUpMessage({
      customerName: row.customer.name,
      lastOrderDate: row.customer.lastOrderDate,
      durationText: row.metrics.labelFull,
      companyName: companyProfile?.name,
      topProduct: row.customer.topProducts[0]?.name,
      template: messageTemplate,
    });
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedKey(row.customer.key);
      window.setTimeout(() => setCopiedKey(null), 2200);
      showNotice("success", "Pesan follow-up berhasil disalin ke clipboard.");
    } catch {
      showNotice("error", "Gagal menyalin pesan ke clipboard.");
    }
  };

  const toggleRowSelection = (customerKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(customerKey)) next.delete(customerKey);
      else next.add(customerKey);
      return next;
    });
  };

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedKeys.has(r.customer.key));

  const toggleSelectAllFiltered = () => {
    setSelectedKeys((prev) => {
      if (allFilteredSelected) {
        const next = new Set(prev);
        filteredRows.forEach((r) => next.delete(r.customer.key));
        return next;
      }
      const next = new Set(prev);
      filteredRows.forEach((r) => next.add(r.customer.key));
      return next;
    });
  };

  const openSingleMessageModal = (row: EnrichedCustomerRow) => {
    setMessageModal({ isOpen: true, mode: "single", targets: [row] });
  };

  const openBulkMessageModal = (onlySelected = false) => {
    const targets = onlySelected
      ? filteredRows.filter((r) => selectedKeys.has(r.customer.key))
      : filteredRows;
    if (targets.length === 0) {
      showNotice("error", "Tidak ada konsumen yang dipilih untuk dikirimi pesan.");
      return;
    }
    setMessageModal({ isOpen: true, mode: "bulk", targets });
  };

  const handleExportExcel = () => {
    if (filteredRows.length === 0) {
      showNotice("error", "Tidak ada data konsumen pada filter aktif untuk diekspor.");
      return;
    }
    const res = exportInactiveCustomersToExcel({
      rows: filteredRows,
      referenceDate: effectiveRefDate,
      filterLabel,
      bucketSummary: bucketStats.map((b) => ({
        label: b.fullLabel,
        count: b.count,
        totalAmount: b.totalAmount,
      })),
      companyName: companyProfile?.name,
    });
    showNotice("success", `Berhasil mengekspor ${filteredRows.length} konsumen ke "${res.filename}".`);
  };

  const handleDownloadTemplate = () => {
    downloadPurchaseReportTemplate();
    showNotice("success", "Template Excel data pembelanjaan konsumen berhasil diunduh.");
  };

  const handleClearDataset = async () => {
    await clearInactiveCustomerDataset();
    setDataset(null);
    setSelectedRowKey(null);
    setQuickLookupSelectedKey(null);
    setQuickLookupQuery("");
    setQuickLookupOpen(false);
    setSelectedKeys(new Set());
    setMessageModal({ isOpen: false, mode: "bulk", targets: [] });
    setConfirmClearOpen(false);
    setShowUploadPanel(false);
    showNotice("success", "Seluruh data laporan pembelanjaan Excel telah dihapus dari perangkat ini.");
  };

  const handleSelectChartBucket = (id: Exclude<BucketFilterId, "ALL">) => {
    setFilterMode("EXACT");
    setBucketFilter((prev) => (prev === id ? "ALL" : id));
    setCurrentPage(1);
  };

  const resetFilters = () => {
    setFilterMode("MIN");
    setMinMonthsFilter(1);
    setBucketFilter("ALL");
    setFollowUpFilter("ALL");
    setSearchTerm("");
    setSortBy("INACTIVE_DESC");
    setCurrentPage(1);
  };

  const hasActiveDataset = Boolean(dataset && dataset.customers.length > 0);

  if (isLoadingInitial) {
    return (
      <div className="min-h-[40vh] flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 size={24} className="animate-spin text-blue-600" />
        <p className="text-sm font-medium">Memuat data analisis konsumen...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 md:space-y-6">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-rose-500 to-orange-600 text-white flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#9a3412]">
            <UserX size={23} />
          </div>
          <div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">
              Konsumen Lama Tidak Order
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 max-w-2xl">
              Upload file Excel data pembelanjaan konsumen (sheet{" "}
              <span className="font-semibold text-slate-700">Data Source</span>) untuk memantau siapa saja yang belum order kembali dalam 1 bulan, 2 bulan, 3 bulan, hingga 1 tahun lebih.
            </p>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 mt-1.5">
              <HardDrive size={13} className="shrink-0" />
              <span>Disimpan lokal di perangkat ini saja (tidak dikirim ke database)</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors"
          >
            <FileSpreadsheet size={15} className="text-emerald-600" />
            <span>Template Excel</span>
          </button>

          {hasActiveDataset && (
            <>
              <button
                type="button"
                onClick={() => setShowUploadPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-colors"
              >
                <Upload size={15} />
                <span>Upload Excel Baru</span>
              </button>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() => openBulkMessageModal(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors disabled:opacity-50"
                title="Kirim pesan WhatsApp ke semua konsumen pada filter aktif"
              >
                <Send size={15} />
                <span>Kirim Semua ({filteredRows.length})</span>
              </button>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <FileDown size={15} />
                <span>Export Excel ({filteredRows.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors"
                title="Hapus data Excel tersimpan"
              >
                <Trash2 size={15} />
                <span className="hidden sm:inline">Hapus Data</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
            notice.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {notice.type === "success" ? (
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle size={18} className="text-rose-600 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Upload Dropzone (always shown when empty, toggleable when data loaded) */}
      {(!hasActiveDataset || showUploadPanel) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {hasActiveDataset
                  ? "Tambah atau Perbarui Data Pembelanjaan Excel"
                  : "Upload File Excel Data Pembelanjaan Konsumen"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung langsung format ekspor <code className="font-mono font-semibold text-slate-700">customer-purchase-report</code> (sheet{" "}
                <span className="font-semibold">Data Source</span>) dengan kolom Tanggal Transaksi, No. Invoice, Customer, Produk, Qty, dan Nominal (Rp).
              </p>
            </div>

            {hasActiveDataset && (
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => setUploadMode("merge")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    uploadMode === "merge"
                      ? "bg-white text-blue-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Gabungkan (Merge)
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode("replace")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    uploadMode === "replace"
                      ? "bg-white text-rose-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Ganti Semua
                </button>
              </div>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isProcessingFile && fileInputRef.current?.click()}
            className={`relative rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center cursor-pointer transition-all ${
              isDragging
                ? "border-blue-500 bg-blue-50/70"
                : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/30"
            }`}
          >
            {isProcessingFile ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 size={32} className="animate-spin text-blue-600" />
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Sedang membaca &amp; menganalisis file Excel...
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Mengelompokkan invoice per konsumen, produk teratas, dan jarak order terakhir.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center">
                  <Upload size={26} />
                </div>
                <div>
                  <p className="text-sm sm:text-base font-extrabold text-slate-900">
                    Seret &amp; lepas file Excel di sini, atau klik untuk memilih file
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Format: <span className="font-semibold">.xlsx, .xls, .csv</span> · Data diproses aman di perangkat &amp; tersimpan otomatis sehingga tidak perlu upload ulang saat membuka kembali aplikasi.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-500 pt-1">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold">
                    Sheet: Data Source
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold">
                    Otomatis deteksi duplikat No. Invoice
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold">
                    Cocokkan No. WA dari Master Konsumen
                  </span>
                </div>
              </div>
            )}
          </div>

          {hasActiveDataset && (
            <div className="flex items-start justify-between gap-3 flex-wrap text-xs text-slate-500">
              <p className="flex items-center gap-1.5">
                <Info size={14} className="text-blue-500 shrink-0" />
                <span>
                  {uploadMode === "merge"
                    ? "Mode Gabungkan: transaksi baru akan ditambahkan tanpa menggandakan No. Invoice yang sudah ada."
                    : "Mode Ganti Semua: seluruh data pembelanjaan lama akan diganti dengan isi file Excel baru ini."}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setShowUploadPanel(false)}
                className="font-bold text-slate-600 hover:text-slate-900"
              >
                Tutup Panel Upload
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Analytics Content (Shown Once Excel Uploaded) */}
      {hasActiveDataset && dataset && (
        <>
          {/* Source Metadata & Reference Date Strip */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <FileSpreadsheet size={15} className="text-emerald-600" />
                  <span>
                    Periode Data:{" "}
                    {safeFormatDate(dataset.minDate, "dd MMM yyyy", { locale: idLocale })} –{" "}
                    {safeFormatDate(dataset.maxDate, "dd MMM yyyy", { locale: idLocale })}
                  </span>
                </span>
                <span className="text-slate-300 hidden sm:inline">|</span>
                <span>
                  <strong className="text-slate-900">{dataset.totalInvoices.toLocaleString("id-ID")}</strong> invoice
                </span>
                <span>
                  <strong className="text-slate-900">{dataset.totalRows.toLocaleString("id-ID")}</strong> baris item
                </span>
                <span>
                  <strong className="text-slate-900">{dataset.uploads.length}</strong> file diupload
                </span>
                <button
                  type="button"
                  onClick={() => setShowUploadHistory((v) => !v)}
                  className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-700"
                >
                  <History size={13} />
                  <span>Riwayat File</span>
                  {showUploadHistory ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              {/* Reference Date Selector & Walk-in Toggle */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                  <Calendar size={13} className="text-slate-500 ml-1.5 shrink-0" />
                  <span className="text-[11px] font-semibold text-slate-500 mr-0.5 hidden sm:inline">
                    Acuan:
                  </span>
                  <button
                    type="button"
                    onClick={() => setRefDateMode("MAX_DATA")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap ${
                      refDateMode === "MAX_DATA"
                        ? "bg-white text-blue-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Data Terbaru ({safeFormatDate(dataset.maxDate, "dd MMM yy", { locale: idLocale })})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefDateMode("TODAY")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap ${
                      refDateMode === "TODAY"
                        ? "bg-white text-blue-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefDateMode("CUSTOM")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap ${
                      refDateMode === "CUSTOM"
                        ? "bg-white text-blue-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Pilih Tanggal
                  </button>
                </div>

                {refDateMode === "CUSTOM" && (
                  <input
                    type="date"
                    value={customRefDate}
                    onChange={(e) => setCustomRefDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  />
                )}

                {walkInExcludedCount > 0 && (
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={hideWalkIn}
                      onChange={(e) => {
                        setHideWalkIn(e.target.checked);
                        setCurrentPage(1);
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Sembunyikan Umum / Masyarakat Biasa ({walkInExcludedCount})</span>
                  </label>
                )}
              </div>
            </div>

            {showUploadHistory && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Riwayat Upload File Excel
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {dataset.uploads.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate" title={u.fileName}>
                          {u.fileName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Sheet: {u.sheetName} · {u.rowCount.toLocaleString("id-ID")} baris ·{" "}
                          {u.invoiceCount.toLocaleString("id-ID")} invoice ·{" "}
                          {u.customerCount.toLocaleString("id-ID")} konsumen
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Periode {u.minDate} s/d {u.maxDate} ·{" "}
                          {safeFormatDate(u.uploadedAt, "dd MMM yyyy HH:mm", { locale: idLocale })}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          u.mode === "merge"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {u.mode === "merge" ? "Gabung" : "Ganti"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-500">Total Konsumen Terdata</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {summaryKpi.totalCustomers.toLocaleString("id-ID")}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Acuan tgl {safeFormatDate(effectiveRefDate, "dd MMM yyyy", { locale: idLocale })}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Users size={20} />
              </div>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 shadow-sm flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-rose-700">Sesuai Filter ({filterLabel})</p>
                <p className="text-2xl font-extrabold text-rose-900 mt-1 tabular-nums">
                  {summaryKpi.filteredCount.toLocaleString("id-ID")}
                </p>
                <p className="text-[11px] font-semibold text-rose-600 mt-0.5">
                  {summaryKpi.percent}% dari seluruh konsumen
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <UserX size={20} />
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-amber-800">Riwayat Belanja Konsumen</p>
                <p className="text-xl font-extrabold text-amber-950 mt-1 tabular-nums">
                  {formatCurrency(summaryKpi.filteredSpend)}
                </p>
                <p className="text-[11px] text-amber-700 mt-0.5">
                  Total nilai order dari daftar terfilter
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <TrendingDown size={20} />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-500">Rata-rata Tidak Order</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {summaryKpi.avgDays.toLocaleString("id-ID")}{" "}
                  <span className="text-sm font-bold text-slate-500">hari</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  ≈ {summaryKpi.avgMonths.toLocaleString("id-ID")} bulan rata-rata
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Clock size={20} />
              </div>
            </div>
          </div>

          {/* Quick Lookup: Cek Kapan Terakhir Order */}
          <div className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/50 p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Calendar size={18} />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Cek Kapan Terakhir Order
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Cari nama konsumen mana saja (termasuk yang masih aktif) untuk langsung melihat tanggal, invoice, dan nominal order terakhir.
                  </p>
                </div>
              </div>
              {quickLookupRow && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickLookupSelectedKey(null);
                    setQuickLookupQuery("");
                  }}
                  className="inline-flex items-center gap-1 self-start sm:self-center px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-600"
                >
                  <X size={13} />
                  <span>Tutup Hasil</span>
                </button>
              )}
            </div>

            <div ref={quickLookupBoxRef} className="relative">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-blue-500 pointer-events-none"
              />
              <input
                type="text"
                value={quickLookupQuery}
                onFocus={() => setQuickLookupOpen(true)}
                onChange={(e) => {
                  setQuickLookupQuery(e.target.value);
                  setQuickLookupOpen(true);
                }}
                placeholder="Ketik nama konsumen, nomor HP, atau nomor invoice..."
                className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-blue-200 bg-white text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
              />
              {quickLookupQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickLookupQuery("");
                    setQuickLookupOpen(true);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="Hapus pencarian cepat"
                >
                  <X size={15} />
                </button>
              )}

              {quickLookupOpen && (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl border border-slate-200 bg-white shadow-xl max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {quickLookupMatches.length === 0 ? (
                    <div className="px-4 py-5 text-center text-xs text-slate-500">
                      Konsumen &ldquo;{quickLookupQuery}&rdquo; tidak ditemukan pada data Excel yang diunggah.
                    </div>
                  ) : (
                    quickLookupMatches.map((row) => (
                      <button
                        key={row.customer.key}
                        type="button"
                        onClick={() => {
                          setQuickLookupSelectedKey(row.customer.key);
                          setQuickLookupQuery(row.customer.name);
                          setQuickLookupOpen(false);
                        }}
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-blue-50/60 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {row.customer.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Terakhir:{" "}
                            <span className="font-semibold text-slate-700">
                              {safeFormatDate(row.customer.lastOrderDate, "dd MMM yyyy", {
                                locale: idLocale,
                              })}
                            </span>
                            {row.customer.invoices[0]?.invoiceNumber
                              ? ` · ${row.customer.invoices[0].invoiceNumber}`
                              : ""}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-extrabold whitespace-nowrap shrink-0 ${getInactivityBadgeClass(
                            row.metrics.completedMonths
                          )}`}
                        >
                          {row.metrics.labelShort}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {quickLookupRow && (() => {
              const lastInv = quickLookupRow.customer.invoices[0];
              const lookupPhone = resolveRowPhone(quickLookupRow);
              const waUrl = buildWhatsAppFollowUpUrl({
                phone: lookupPhone,
                customerName: quickLookupRow.customer.name,
                lastOrderDate: quickLookupRow.customer.lastOrderDate,
                durationText: quickLookupRow.metrics.labelFull,
                companyName: companyProfile?.name,
                topProduct: quickLookupRow.customer.topProducts[0]?.name,
                template: messageTemplate,
              });
              return (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-extrabold text-slate-900 truncate">
                          {quickLookupRow.customer.name}
                        </p>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-extrabold ${getInactivityBadgeClass(
                            quickLookupRow.metrics.completedMonths
                          )}`}
                        >
                          {quickLookupRow.metrics.labelFull}
                        </span>
                      </div>
                      {lookupPhone && (
                        <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1 mt-0.5">
                          <Phone size={12} />
                          <span>{lookupPhone}</span>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openSingleMessageModal(quickLookupRow)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                      >
                        <MessageCircle size={14} />
                        <span>{waUrl ? "Kirim Pesan" : "Isi WA & Kirim"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedRowKey(quickLookupRow.customer.key)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                      >
                        <Receipt size={14} />
                        <span>Lihat Riwayat</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3">
                      <span className="text-[10px] font-bold uppercase text-blue-600 block">
                        Tanggal Terakhir Order
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 block mt-0.5">
                        {safeFormatDate(quickLookupRow.customer.lastOrderDate, "EEEE, dd MMM yyyy", {
                          locale: idLocale,
                        })}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Invoice Terakhir
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 font-mono block mt-0.5 truncate">
                        {lastInv ? lastInv.invoiceNumber : "-"}
                      </span>
                      {lastInv && (
                        <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                          {formatCurrency(lastInv.amount)} · {lastInv.itemCount} item
                        </span>
                      )}
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Total Belanja &amp; Order
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums block mt-0.5">
                        {formatCurrency(quickLookupRow.customer.totalAmount)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {quickLookupRow.customer.totalInvoices} invoice
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Pola Order Biasanya
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 block mt-0.5">
                        {quickLookupRow.customer.avgOrderIntervalDays
                          ? `Tiap ~${quickLookupRow.customer.avgOrderIntervalDays} hari`
                          : "Baru 1x order"}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Order awal:{" "}
                        {safeFormatDate(quickLookupRow.customer.firstOrderDate, "dd MMM yy", {
                          locale: idLocale,
                        })}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Interactive Duration Filter & Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Filter Chips */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Filter size={16} className="text-blue-600" />
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Filter Lama Tidak Order
                  </h3>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs self-start">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMode("MIN");
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                      filterMode === "MIN"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Minimal (≥ X Bln)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMode("EXACT");
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                      filterMode === "EXACT"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Per Rentang Bulan
                  </button>
                </div>
              </div>

              {filterMode === "MIN" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMinMonthsFilter(0);
                        setCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        minMonthsFilter === 0
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      Semua ({enrichedAllRows.length})
                    </button>
                    {[1, 2, 3, 4, 5, 6, 12].map((m) => {
                      const active = minMonthsFilter === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setMinMonthsFilter(m);
                            setCurrentPage(1);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            active
                              ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                              : "bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50/50"
                          }`}
                        >
                          {m === 12 ? "≥ 1 Thn" : `≥ ${m} Bln`} ({cumulativeCounts[m] || 0})
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Month Threshold Input */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 text-xs">
                    <span className="font-semibold text-slate-600">
                      Atau pilih bulan kustom:
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      <span className="text-slate-500">Tidak order minimal</span>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={minMonthsFilter}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(60, Math.trunc(Number(e.target.value) || 0)));
                          setMinMonthsFilter(val);
                          setCurrentPage(1);
                        }}
                        className="w-16 px-2.5 py-1 rounded-lg border border-slate-300 text-center font-bold text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-slate-500">bulan terakhir</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBucketFilter("ALL");
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      bucketFilter === "ALL"
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Semua ({enrichedAllRows.length})
                  </button>
                  {bucketStats.map((b) => {
                    const active = bucketFilter === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setBucketFilter(b.id);
                          setCurrentPage(1);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                          active
                            ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: b.color }}
                        />
                        <span>
                          {b.label} ({b.count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                {filterMode === "MIN"
                  ? "Mode Minimal menampilkan seluruh konsumen yang sudah tidak order selama paling sedikit bulan yang dipilih."
                  : "Mode Per Rentang Bulan menampilkan kelompok konsumen tepat pada jarak bulan tersebut (klik batang grafik untuk memilih cepat)."}
              </p>
            </div>

            {/* Right: Distribution Bar Chart */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <BarChart3 size={16} className="text-indigo-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Sebaran Lama Tidak Order
                  </h3>
                </div>
                <span className="text-[10px] font-semibold text-slate-400">
                  Klik batang untuk filter
                </span>
              </div>
              <div className="h-44 w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={bucketStats}
                    margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: "#64748b" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 10, fill: "#64748b" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "#f1f5f9" }}
                      contentStyle={{
                        borderRadius: "12px",
                        border: "1px solid #e2e8f0",
                        fontSize: "12px",
                      }}
                      formatter={(value: unknown) => [`${value} konsumen`, "Jumlah"]}
                      labelFormatter={(label) =>
                        CHART_BUCKETS.find((b) => b.label === label)?.fullLabel || String(label)
                      }
                    />
                    <Bar
                      dataKey="count"
                      radius={[6, 6, 0, 0]}
                      className="cursor-pointer"
                      onClick={(data) => {
                        if (data && data.id) {
                          handleSelectChartBucket(data.id as Exclude<BucketFilterId, "ALL">);
                        }
                      }}
                    >
                      {bucketStats.map((entry) => {
                        const isSelected = filterMode === "EXACT" && bucketFilter === entry.id;
                        return (
                          <Cell
                            key={entry.id}
                            fill={entry.color}
                            opacity={
                              filterMode === "EXACT" && bucketFilter !== "ALL" && !isSelected
                                ? 0.35
                                : 1
                            }
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Search, Follow-Up Filter & Sort Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm flex flex-col lg:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Cari nama konsumen, produk, nomor invoice, atau nomor HP..."
                className="w-full pl-10 pr-8 py-2 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setCurrentPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <select
                value={followUpFilter}
                onChange={(e) => {
                  setFollowUpFilter(e.target.value as CustomerFollowUpStatus | "ALL");
                  setCurrentPage(1);
                }}
                className="flex-1 sm:flex-none px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
              >
                <option value="ALL">Semua Status Follow-Up</option>
                {(Object.keys(FOLLOW_UP_STATUS_LABELS) as CustomerFollowUpStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {FOLLOW_UP_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as SortOption);
                  setCurrentPage(1);
                }}
                className="flex-1 sm:flex-none px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
              >
                <option value="INACTIVE_DESC">Paling Lama Tidak Order</option>
                <option value="INACTIVE_ASC">Baru Berhenti Order</option>
                <option value="SPEND_DESC">Total Belanja Tertinggi</option>
                <option value="ORDERS_DESC">Frekuensi Order Terbanyak</option>
                <option value="NAME_ASC">Nama A–Z</option>
                <option value="NAME_DESC">Nama Z–A</option>
              </select>

              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 whitespace-nowrap"
                title="Reset filter"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Hidden matches hint banner */}
          {hiddenSearchMatchesCount > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <Info size={15} className="text-amber-600 shrink-0" />
                <span>
                  Ditemukan <strong>{hiddenSearchMatchesCount}</strong> konsumen lain yang cocok dengan &ldquo;{searchTerm}&rdquo;, namun sedang disembunyikan oleh filter <strong>{filterLabel}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilterMode("MIN");
                  setMinMonthsFilter(0);
                  setBucketFilter("ALL");
                  setFollowUpFilter("ALL");
                  setCurrentPage(1);
                }}
                className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold transition-colors whitespace-nowrap"
              >
                Tampilkan Semua
              </button>
            </div>
          )}

          {/* Selection Action Bar for Bulk Messaging */}
          {filteredRows.length > 0 && selectedKeys.size > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-emerald-900 font-bold">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                <span>
                  {filteredRows.filter((r) => selectedKeys.has(r.customer.key)).length} konsumen dipilih
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openBulkMessageModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs transition-colors"
                >
                  <Send size={13} />
                  <span>Kirim Pesan ke Pilihan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(new Set())}
                  className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100/50 text-emerald-800 font-bold"
                >
                  Batal Pilih
                </button>
              </div>
            </div>
          )}

          {/* Results Table (Desktop) */}
          <div className="hidden md:block rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            {filteredRows.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <Users size={28} className="mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-700">
                  Tidak ada konsumen yang sesuai filter ({filterLabel})
                </p>
                <p className="text-xs text-slate-500">
                  Coba ubah rentang bulan, tanggal acuan, atau kata kunci pencarian Anda.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          title="Pilih semua konsumen pada filter aktif"
                        />
                      </th>
                      <th className="py-3 px-2 w-10">#</th>
                      <th className="py-3 px-4">Konsumen</th>
                      <th className="py-3 px-4">Order Terakhir</th>
                      <th className="py-3 px-4">Lama Tidak Order</th>
                      <th className="py-3 px-4 text-right">Total Belanja &amp; Order</th>
                      <th className="py-3 px-4">Produk Teratas</th>
                      <th className="py-3 px-4">Status Follow-Up</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedRows.map((row, idx) => {
                      const rank =
                        pageSize === 0 ? idx + 1 : (safeCurrentPage - 1) * pageSize + idx + 1;
                      const currentStatus: CustomerFollowUpStatus =
                        row.followUp?.status || "NONE";
                      const rowPhone = resolveRowPhone(row);
                      const isChecked = selectedKeys.has(row.customer.key);
                      const isOverdueCycle =
                        row.customer.avgOrderIntervalDays !== null &&
                        row.metrics.daysInactive >= row.customer.avgOrderIntervalDays * 2;

                      return (
                        <tr
                          key={row.customer.key}
                          className={`transition-colors align-middle ${
                            isChecked ? "bg-emerald-50/40" : "hover:bg-blue-50/30"
                          }`}
                        >
                          <td className="py-3 pl-4 pr-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleRowSelection(row.customer.key)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                              aria-label={`Pilih ${row.customer.name}`}
                            />
                          </td>
                          <td className="py-3 px-2 text-slate-400 font-semibold tabular-nums">
                            {rank}
                          </td>
                          <td className="py-3 px-4 min-w-[200px]">
                            <button
                              type="button"
                              onClick={() => setSelectedRowKey(row.customer.key)}
                              className="text-left group"
                            >
                              <p className="font-extrabold text-slate-900 group-hover:text-blue-600 transition-colors">
                                {row.customer.name}
                              </p>
                              {rowPhone ? (
                                <p className="text-[11px] text-emerald-700 flex items-center gap-1 mt-0.5">
                                  <Phone size={10} />
                                  <span>{rowPhone}</span>
                                </p>
                              ) : (
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  Belum ada nomor WA
                                </p>
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-bold text-slate-800">
                              {safeFormatDate(
                                row.customer.lastOrderDate,
                                "dd MMM yyyy",
                                { locale: idLocale }
                              )}
                            </p>
                            {row.customer.invoices[0] && (
                              <p
                                className="text-[10px] font-mono text-slate-500 mt-0.5 truncate max-w-[165px]"
                                title={`${row.customer.invoices[0].invoiceNumber} · ${formatCurrency(row.customer.invoices[0].amount)}`}
                              >
                                {row.customer.invoices[0].invoiceNumber}
                              </p>
                            )}
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Awal:{" "}
                              {safeFormatDate(
                                row.customer.firstOrderDate,
                                "dd MMM yy",
                                { locale: idLocale }
                              )}
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${getInactivityBadgeClass(
                                row.metrics.completedMonths
                              )}`}
                            >
                              {row.metrics.labelShort}
                            </span>
                            <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                              {row.metrics.daysInactive} hari
                              {isOverdueCycle && (
                                <span className="text-rose-600 font-bold ml-1">
                                  · Melewati pola {row.customer.avgOrderIntervalDays} hr
                                </span>
                              )}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <p className="font-extrabold text-slate-900 tabular-nums">
                              {formatCurrency(row.customer.totalAmount)}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                              {row.customer.totalInvoices} invoice · avg{" "}
                              {formatCurrency(row.customer.avgOrderValue)}
                            </p>
                          </td>
                          <td className="py-3 px-4 max-w-[200px]">
                            {row.customer.topProducts.length > 0 ? (
                              <div className="space-y-0.5">
                                <p
                                  className="font-semibold text-slate-700 truncate"
                                  title={row.customer.topProducts[0].name}
                                >
                                  {row.customer.topProducts[0].name}
                                </p>
                                {row.customer.topProducts[1] && (
                                  <p
                                    className="text-[10px] text-slate-400 truncate"
                                    title={row.customer.topProducts[1].name}
                                  >
                                    +{row.customer.topProducts[1].name}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={currentStatus}
                              onChange={(e) =>
                                handleQuickStatusChange(
                                  row.customer.key,
                                  e.target.value as CustomerFollowUpStatus
                                )
                              }
                              className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer focus:outline-none ${FOLLOW_UP_STYLE[currentStatus]}`}
                            >
                              {(
                                Object.keys(FOLLOW_UP_STATUS_LABELS) as CustomerFollowUpStatus[]
                              ).map((s) => (
                                <option key={s} value={s} className="bg-white text-slate-800">
                                  {FOLLOW_UP_STATUS_LABELS[s]}
                                </option>
                              ))}
                            </select>
                            {row.followUp?.note && (
                              <p
                                className="text-[10px] text-slate-400 truncate max-w-[150px] mt-0.5"
                                title={row.followUp.note}
                              >
                                {row.followUp.note}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openSingleMessageModal(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 border border-emerald-200 text-[11px] font-bold transition-colors"
                                title={`Kirim pesan WhatsApp ke ${row.customer.name}`}
                              >
                                <MessageCircle size={13} />
                                <span>Pesan</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedRowKey(row.customer.key)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 text-[11px] font-bold transition-colors"
                              >
                                Detail
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-2.5">
            {filteredRows.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-1.5">
                <Users size={24} className="mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-700">
                  Tidak ada konsumen yang sesuai filter
                </p>
              </div>
            ) : (
              paginatedRows.map((row) => {
                const currentStatus: CustomerFollowUpStatus =
                  row.followUp?.status || "NONE";
                const isChecked = selectedKeys.has(row.customer.key);
                return (
                  <div
                    key={row.customer.key}
                    className={`rounded-2xl border p-4 shadow-sm space-y-2.5 ${
                      isChecked
                        ? "border-emerald-300 bg-emerald-50/30"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleRowSelection(row.customer.key)}
                          className="mt-1 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                          aria-label={`Pilih ${row.customer.name}`}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-slate-900 truncate">
                            {row.customer.name}
                          </p>
                        <p className="text-[11px] text-slate-500">
                          Terakhir order:{" "}
                          <strong className="text-slate-700">
                            {safeFormatDate(row.customer.lastOrderDate, "EEEE, dd MMM yyyy", {
                              locale: idLocale,
                            })}
                          </strong>
                        </p>
                        {row.customer.invoices[0] && (
                          <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                            {row.customer.invoices[0].invoiceNumber} ·{" "}
                            {formatCurrency(row.customer.invoices[0].amount)}
                          </p>
                        )}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[11px] font-extrabold shrink-0 ${getInactivityBadgeClass(
                          row.metrics.completedMonths
                        )}`}
                      >
                        {row.metrics.labelShort}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-xl p-2.5">
                      <div>
                        <span className="text-[10px] text-slate-400 block">Total Belanja</span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {formatCurrency(row.customer.totalAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">Frekuensi Order</span>
                        <span className="font-bold text-slate-800">
                          {row.customer.totalInvoices} invoice
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <select
                        value={currentStatus}
                        onChange={(e) =>
                          handleQuickStatusChange(
                            row.customer.key,
                            e.target.value as CustomerFollowUpStatus
                          )
                        }
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex-1 min-w-0 ${FOLLOW_UP_STYLE[currentStatus]}`}
                      >
                        {(Object.keys(FOLLOW_UP_STATUS_LABELS) as CustomerFollowUpStatus[]).map(
                          (s) => (
                            <option key={s} value={s} className="bg-white text-slate-800">
                              {FOLLOW_UP_STATUS_LABELS[s]}
                            </option>
                          )
                        )}
                      </select>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openSingleMessageModal(row)}
                          className="p-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200"
                          aria-label="Kirim Pesan WhatsApp"
                        >
                          <MessageCircle size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedRowKey(row.customer.key)}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                        >
                          Detail
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {filteredRows.length > 0 && (
            <Pagination
              currentPage={safeCurrentPage}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
              pageSizeOptions={[10, 20, 50, 100]}
              itemName="konsumen"
            />
          )}
        </>
      )}

      {/* Customer Detail Modal */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setSelectedRowKey(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-extrabold text-slate-900 truncate">
                    {selectedRow.customer.name}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg border text-xs font-extrabold ${getInactivityBadgeClass(
                      selectedRow.metrics.completedMonths
                    )}`}
                  >
                    Tidak order {selectedRow.metrics.labelFull}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                  {selectedRow.master?.phone && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <Phone size={12} /> {selectedRow.master.phone}
                    </span>
                  )}
                  {selectedRow.master?.address && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} /> {selectedRow.master.address}
                    </span>
                  )}
                  {!selectedRow.master && (
                    <span className="text-slate-400">
                      Nama belum terhubung dengan kontak di Master Konsumen
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRowKey(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                aria-label="Tutup detail"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Order Terakhir
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 block">
                    {safeFormatDate(selectedRow.customer.lastOrderDate, "EEEE, dd MMM yyyy", {
                      locale: idLocale,
                    })}
                  </span>
                  {selectedRow.customer.invoices[0] && (
                    <span className="text-[10px] font-mono text-slate-500 block mt-0.5 truncate">
                      {selectedRow.customer.invoices[0].invoiceNumber}
                    </span>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Total Belanja
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {formatCurrency(selectedRow.customer.totalAmount)}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Total Invoice
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {selectedRow.customer.totalInvoices}x ({selectedRow.customer.totalQty} qty)
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Pola Order Biasanya
                  </span>
                  <span className="text-sm font-extrabold text-slate-900">
                    {selectedRow.customer.avgOrderIntervalDays
                      ? `Tiap ~${selectedRow.customer.avgOrderIntervalDays} hari`
                      : "Baru 1x order"}
                  </span>
                </div>
              </div>

              {/* Monthly Trend Chart */}
              {(() => {
                const series = buildMonthlySeries(selectedRow.customer, effectiveRefDate);
                if (series.length === 0) return null;
                return (
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Riwayat Nilai Order Bulanan
                    </h4>
                    <div className="h-40 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={series}
                          margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fontSize: 10, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v) =>
                              v >= 1000000
                                ? `${(v / 1000000).toFixed(1)}jt`
                                : v >= 1000
                                ? `${Math.round(v / 1000)}rb`
                                : String(v)
                            }
                          />
                          <Tooltip
                            formatter={(val: unknown) => [formatCurrency(Number(val) || 0), "Belanja"]}
                            contentStyle={{ borderRadius: "10px", fontSize: "12px" }}
                          />
                          <Bar dataKey="amount" fill="#3b82f6" radius={[5, 5, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                );
              })()}

              {/* Follow-Up & WhatsApp Action Panel */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                    Tindak Lanjut &amp; Catatan Follow-Up
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyFollowUpMessage(selectedRow)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-bold"
                    >
                      {copiedKey === selectedRow.customer.key ? (
                        <Check size={13} />
                      ) : (
                        <ClipboardCopy size={13} />
                      )}
                      <span>
                        {copiedKey === selectedRow.customer.key
                          ? "Pesan Disalin"
                          : "Salin Pesan"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openSingleMessageModal(selectedRow)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      <MessageCircle size={13} />
                      <span>Kirim WhatsApp</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Status Follow-Up
                    </label>
                    <select
                      value={statusDraft}
                      onChange={(e) => setStatusDraft(e.target.value as CustomerFollowUpStatus)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
                    >
                      {(Object.keys(FOLLOW_UP_STATUS_LABELS) as CustomerFollowUpStatus[]).map(
                        (s) => (
                          <option key={s} value={s}>
                            {FOLLOW_UP_STATUS_LABELS[s]}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Catatan Tindak Lanjut
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={500}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Misal: Sudah ditelepon, stok masih ada, rencana order awal bulan..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={handleSaveDetailFollowUp}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0"
                      >
                        Simpan
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Two-column: Top Products & Recent Invoices */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Package size={14} className="text-blue-600" />
                    Produk Teratas yang Sering Dibeli
                  </h4>
                  {selectedRow.customer.topProducts.length === 0 ? (
                    <p className="text-xs text-slate-400">Tidak ada detail produk di file Excel.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {selectedRow.customer.topProducts.map((p) => (
                        <div
                          key={p.key}
                          className="flex items-center justify-between gap-2 text-xs rounded-lg bg-slate-50 px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 truncate">{p.name}</p>
                            <p className="text-[10px] text-slate-400">
                              {p.qty} {p.unit || "item"} · {p.orderCount}x beli
                            </p>
                          </div>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                            {formatCurrency(p.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Receipt size={14} className="text-emerald-600" />
                    Riwayat Invoice Terakhir
                  </h4>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {selectedRow.customer.invoices.slice(0, 15).map((inv) => (
                      <div
                        key={inv.invoiceKey}
                        className="flex items-center justify-between gap-2 text-xs rounded-lg bg-slate-50 px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-slate-800 truncate">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {safeFormatDate(inv.date, "dd MMM yyyy", { locale: idLocale })} ·{" "}
                            {inv.itemCount} item ({inv.qty} qty)
                          </p>
                        </div>
                        <span className="font-bold text-slate-900 tabular-nums shrink-0">
                          {formatCurrency(inv.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear Dataset Modal */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900">
                  Hapus Data Laporan Excel?
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Seluruh data pembelanjaan konsumen yang telah diupload dari file Excel akan dihapus dari browser perangkat ini. Data faktur utama di aplikasi tidak akan terpengaruh.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleClearDataset()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-sm font-bold text-white"
              >
                Ya, Hapus Data
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Single & Bulk WhatsApp Message Modal */}
      <InactiveMessageModal
        isOpen={messageModal.isOpen}
        mode={messageModal.mode}
        targets={messageModal.targets}
        companyName={companyProfile?.name}
        template={messageTemplate}
        onTemplateChange={handleTemplateChange}
        onSavePhoneOverride={handleSavePhoneOverride}
        onMarkContacted={(customerKey) => handleQuickStatusChange(customerKey, "CONTACTED")}
        onClose={() => setMessageModal((prev) => ({ ...prev, isOpen: false }))}
        onNotify={showNotice}
      />
    </div>
  );
}
