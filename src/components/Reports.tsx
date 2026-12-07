import React, { useState, useRef } from "react";
import { Invoice, Customer, CompanyProfile } from "../types";
import {
  formatCurrency,
  cn,
  diffCalendarDays,
  getTodayLocalISO,
  normalizeExcelDateToISO,
  parseLocalDate,
  safeFormatDate,
  toLocalISODate,
} from "../utils";
import { id } from "date-fns/locale";
import {
  FileDown,
  FileText,
  Search,
  Filter,
  CheckSquare,
  Square,
  Check,
  Upload,
  Calendar,
  RotateCcw,
  X,
  Banknote,
  Lock,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import * as XLSX from "xlsx-js-style";
import jsPDF from "jspdf";
import "jspdf-autotable";
import { Pagination } from "./Pagination";
import { useFeatureAccess } from "../hooks/useFeatureAccess";
import {
  downloadBlobAndMeasure,
  formatFileSize,
  logActivity,
  writeXlsxAndMeasure,
} from "../utils/activityLogger";

interface ReportsProps {
  invoices: Invoice[];
  customers?: Customer[];
  companyProfile?: CompanyProfile;
  onPayFaktur?: (invoice: Invoice) => void;
  onBulkPay?: (payments: {invoiceId: string, amount: number, date: string}[]) => void;
}

export function Reports({ invoices, customers = [], companyProfile, onPayFaktur, onBulkPay }: ReportsProps) {
  const { isBlocked, getBlockReason, requestFeatureAccess } = useFeatureAccess();
  const advFilterLocked = isBlocked("REPORTS_ADVANCED_FILTER");
  const singlePayLocked = isBlocked("REPORT_SINGLE_PAY");
  const bulkPayLocked = isBlocked("REPORT_BULK_PAY");
  const importPayLocked = isBlocked("REPORT_IMPORT_PAYMENT");
  const exportExcelLocked = isBlocked("EXPORT_EXCEL");
  const exportPdfLocked = isBlocked("EXPORT_PDF");
  const exportTxtLocked = isBlocked("EXPORT_TXT");

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("UNPAID");
  const [dueDateFilter, setDueDateFilter] = useState("ALL");
  const [customAgeFilter, setCustomAgeFilter] = useState("");
  const [invoiceStartDate, setInvoiceStartDate] = useState("");
  const [invoiceEndDate, setInvoiceEndDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [amountScope, setAmountScope] = useState<"INVOICE" | "CUSTOMER">("INVOICE");
  const [amountTarget, setAmountTarget] = useState<"REMAINING" | "TOTAL">("REMAINING");
  const [amountOperator, setAmountOperator] = useState<"GT" | "GTE" | "LT" | "LTE" | "RANGE">("GT");
  const [amountValue, setAmountValue] = useState("");
  const [amountMaxValue, setAmountMaxValue] = useState("");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState(new Set<string>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  let filteredInvoices = invoices;

  // Status Filter
  if (statusFilter === "PAID") {
    filteredInvoices = filteredInvoices.filter((inv) => inv.status === "PAID");
  } else if (statusFilter === "UNPAID") {
    filteredInvoices = filteredInvoices.filter((inv) => inv.status !== "PAID");
  } else if (statusFilter === "OVERDUE") {
    filteredInvoices = filteredInvoices.filter((inv) => {
      if (inv.status === "PAID") return false;
      const totalPaid = inv.payments.reduce((s, p) => s + p.amount, 0);
      if (Math.max(0, inv.totalAmount - totalPaid) <= 0) return false;
      const d = diffCalendarDays(inv.dueDate);
      return d !== null && d < 0;
    });
  }

  // Filter Tanggal Faktur (Invoice Date)
  if (invoiceStartDate) {
    const start = parseLocalDate(invoiceStartDate);
    if (start) {
      const startTime = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
      filteredInvoices = filteredInvoices.filter((inv) => {
        const invDate = parseLocalDate(inv.date);
        if (!invDate) return false;
        const invTime = new Date(invDate.getFullYear(), invDate.getMonth(), invDate.getDate()).getTime();
        return invTime >= startTime;
      });
    }
  }

  if (invoiceEndDate) {
    const end = parseLocalDate(invoiceEndDate);
    if (end) {
      const endTime = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999).getTime();
      filteredInvoices = filteredInvoices.filter((inv) => {
        const invDate = parseLocalDate(inv.date);
        if (!invDate) return false;
        const invTime = new Date(invDate.getFullYear(), invDate.getMonth(), invDate.getDate()).getTime();
        return invTime <= endTime;
      });
    }
  }

  // Filter Tanggal Jatuh Tempo (Due Date)
  if (startDate) {
    const start = parseLocalDate(startDate);
    if (start) {
      const startTime = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
      filteredInvoices = filteredInvoices.filter((inv) => {
        const dueDate = parseLocalDate(inv.dueDate);
        if (!dueDate) return false;
        const dueTime = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
        return dueTime >= startTime;
      });
    }
  }

  if (endDate) {
    const end = parseLocalDate(endDate);
    if (end) {
      const endTime = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999).getTime();
      filteredInvoices = filteredInvoices.filter((inv) => {
        const dueDate = parseLocalDate(inv.dueDate);
        if (!dueDate) return false;
        const dueTime = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
        return dueTime <= endTime;
      });
    }
  }

  if (searchTerm) {
    filteredInvoices = filteredInvoices.filter((inv) =>
      inv.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }

  if (customAgeFilter) {
    const filterAge = parseInt(customAgeFilter, 10);
    if (!isNaN(filterAge)) {
      filteredInvoices = filteredInvoices.filter((inv) => {
        const diffDays = diffCalendarDays(inv.dueDate);
        return diffDays !== null && diffDays >= 0 && diffDays <= filterAge;
      });
    }
  }

  filteredInvoices = filteredInvoices.filter((inv) => {
    if (customAgeFilter) return true; // skip this filter if custom age is used
    if (dueDateFilter === "ALL") return true;

    const diffDays = diffCalendarDays(inv.dueDate);
    if (diffDays === null) return false;

    switch (dueDateFilter) {
      case "OVERDUE":
        return diffDays < 0;
      case "TODAY":
        return diffDays === 0;
      case "7DAYS":
        return diffDays > 0 && diffDays <= 7;
      case "30DAYS":
        return diffDays > 7 && diffDays <= 30;
      case "MORE30DAYS":
        return diffDays > 30;
      default:
        return true;
    }
  });

  // Filter Nominal Tagihan (Per Faktur atau Total per Konsumen)
  const parsedAmount = amountValue.trim() !== "" ? parseFloat(amountValue) : NaN;
  const parsedMaxAmount = amountMaxValue.trim() !== "" ? parseFloat(amountMaxValue) : NaN;

  if (!isNaN(parsedAmount) || (amountOperator === "RANGE" && !isNaN(parsedMaxAmount))) {
    const matchesNominalCondition = (targetNominal: number) => {
      switch (amountOperator) {
        case "GT":
          return !isNaN(parsedAmount) ? targetNominal > parsedAmount : true;
        case "GTE":
          return !isNaN(parsedAmount) ? targetNominal >= parsedAmount : true;
        case "LT":
          return !isNaN(parsedAmount) ? targetNominal < parsedAmount : true;
        case "LTE":
          return !isNaN(parsedAmount) ? targetNominal <= parsedAmount : true;
        case "RANGE": {
          const minOk = !isNaN(parsedAmount) ? targetNominal >= parsedAmount : true;
          const maxOk = !isNaN(parsedMaxAmount) ? targetNominal <= parsedMaxAmount : true;
          return minOk && maxOk;
        }
        default:
          return true;
      }
    };

    if (amountScope === "CUSTOMER") {
      const customerTotals = new Map<string, number>();
      filteredInvoices.forEach((inv) => {
        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const val =
          amountTarget === "TOTAL"
            ? inv.totalAmount
            : Math.max(0, inv.totalAmount - totalPaid);
        customerTotals.set(
          inv.customerName,
          (customerTotals.get(inv.customerName) || 0) + val
        );
      });

      filteredInvoices = filteredInvoices.filter((inv) =>
        matchesNominalCondition(customerTotals.get(inv.customerName) ?? 0)
      );
    } else {
      filteredInvoices = filteredInvoices.filter((inv) => {
        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const targetNominal =
          amountTarget === "TOTAL"
            ? inv.totalAmount
            : Math.max(0, inv.totalAmount - totalPaid);
        return matchesNominalCondition(targetNominal);
      });
    }
  }

  // Group by customer
  const groupedInvoices = filteredInvoices.reduce((acc, inv) => {
    if (!acc[inv.customerName]) {
      acc[inv.customerName] = [];
    }
    acc[inv.customerName].push(inv);
    return acc;
  }, {} as Record<string, Invoice[]>);

  const customerEntries = Object.entries(groupedInvoices);
  const totalPages = pageSize > 0 ? Math.ceil(customerEntries.length / pageSize) : 1;
  const safeCurrentPage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));

  const paginatedGroups =
    pageSize === 0
      ? customerEntries
      : customerEntries.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize);

  const handleToggleSelect = (invoiceId: string) => {
    if (bulkPayLocked) {
      requestFeatureAccess(
        "REPORT_BULK_PAY",
        "Ceklis & Pelunasan Massal Banyak Faktur"
      );
      return;
    }
    const newSet = new Set(selectedIds);
    if (newSet.has(invoiceId)) {
      newSet.delete(invoiceId);
    } else {
      newSet.add(invoiceId);
    }
    setSelectedIds(newSet);
  };

  const handleBulkPayClick = () => {
    if (bulkPayLocked) {
      requestFeatureAccess(
        "REPORT_BULK_PAY",
        "Ceklis & Pelunasan Massal Banyak Faktur"
      );
      return;
    }
    if (selectedIds.size === 0) return;

    const paymentsToProcess: { invoiceId: string; amount: number; date: string }[] = [];
    const today = getTodayLocalISO();
    for (const selectedId of Array.from(selectedIds as Set<string>)) {
      const inv = invoices.find((i) => i.id === selectedId);
      if (inv && inv.status !== "PAID") {
        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const remaining = Math.max(0, inv.totalAmount - totalPaid);
        if (remaining > 0) {
          paymentsToProcess.push({ invoiceId: selectedId, amount: remaining, date: today });
        }
      }
    }

    if (paymentsToProcess.length === 0) {
      showNotice("error", "Faktur yang dipilih sudah lunas seluruhnya.");
      setSelectedIds(new Set());
      return;
    }

    setPendingConfirm({
      title: "Konfirmasi Pelunasan Massal",
      message: `Anda yakin ingin memproses pelunasan untuk ${paymentsToProcess.length} faktur terpilih?`,
      confirmLabel: "Ya, Lunasi Terpilih",
      onConfirm: () => {
        if (onBulkPay) {
          onBulkPay(paymentsToProcess);
          setSelectedIds(new Set());
          showNotice("success", `${paymentsToProcess.length} faktur berhasil dilunasi.`);
        }
      },
    });
  };

  const handleSinglePayClick = (inv: Invoice) => {
    if (singlePayLocked) {
      requestFeatureAccess("REPORT_SINGLE_PAY", "Bayar / Cicil Faktur Satuan");
      return;
    }
    onPayFaktur?.(inv);
  };

  const selectableInvoices = filteredInvoices.filter((inv) => {
    if (inv.status === "PAID") return false;
    const paid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
    return Math.max(0, inv.totalAmount - paid) > 0;
  });
  const isAllFilteredSelected =
    selectableInvoices.length > 0 && selectableInvoices.every((inv) => selectedIds.has(inv.id));

  const handleSelectAllFiltered = () => {
    if (bulkPayLocked) {
      requestFeatureAccess(
        "REPORT_BULK_PAY",
        "Ceklis & Pelunasan Massal Banyak Faktur"
      );
      return;
    }
    if (isAllFilteredSelected) {
      const newSet = new Set(selectedIds);
      selectableInvoices.forEach((inv) => newSet.delete(inv.id));
      setSelectedIds(newSet);
    } else {
      const newSet = new Set(selectedIds);
      selectableInvoices.forEach((inv) => newSet.add(inv.id));
      setSelectedIds(newSet);
    }
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  // Metrics for checked/selected invoices
  const selectedInvoices = invoices.filter((inv) => selectedIds.has(inv.id));
  const selectedCount = bulkPayLocked ? 0 : selectedInvoices.length;
  const selectedTotalNominal = selectedInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
  const selectedTotalPaid = selectedInvoices.reduce(
    (sum, inv) => sum + inv.payments.reduce((pSum, p) => pSum + p.amount, 0),
    0
  );
  const selectedTotalRemaining = selectedInvoices.reduce((sum, inv) => {
    const paid = inv.payments.reduce((pSum, p) => pSum + p.amount, 0);
    return sum + Math.max(0, inv.totalAmount - paid);
  }, 0);

  const downloadPaymentTemplate = () => {
    if (importPayLocked) {
      requestFeatureAccess(
        "REPORT_IMPORT_PAYMENT",
        "Impor Pembayaran Excel & Template Bayar"
      );
      return;
    }
    const aoa: any[][] = [
      ["NO FAKTUR", "NOMINAL BAYAR", "TANGGAL BAYAR"],
      ["INV-1001", "500000", getTodayLocalISO()],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Pembayaran");
    const templateFilename = "Template_Import_Pembayaran.xlsx";
    const byteSize = writeXlsxAndMeasure(XLSX.write, wb, templateFilename);
    void logActivity({
      category: "PAYMENT",
      action: "DOWNLOAD_PAYMENT_TEMPLATE",
      title: "Download template import pembayaran Excel",
      targetId: templateFilename,
      description: `File ${templateFilename} (${formatFileSize(byteSize)}), sheet: Template_Pembayaran, 1 baris contoh`,
    });
  };

  const handleImportPayment = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (importPayLocked) {
      requestFeatureAccess(
        "REPORT_IMPORT_PAYMENT",
        "Impor Pembayaran Excel & Template Bayar"
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: "binary" });
        const sheetName = wb.SheetNames[0] || "-";
        const ws = wb.Sheets[wb.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json<any>(ws, { header: 1 });

        // Skip header row
        const rows = jsonData.slice(1);
        const payments: { invoiceId: string; amount: number; date: string }[] = [];
        const errors: string[] = [];
        const queuedByInvoice = new Map<string, number>();
        const todayISO = getTodayLocalISO();

        rows.forEach((row, index) => {
          if (!row || row.length === 0) return;

          const invNum = (row[0] ?? "").toString().trim();
          const amountRaw = row[1];
          const dateRaw = row[2];

          if (!invNum) return;

          const invoice = invoices.find(
            (inv) => inv.invoiceNumber.trim().toLowerCase() === invNum.toLowerCase()
          );
          if (!invoice) {
            errors.push(`Baris ${index + 2}: Faktur ${invNum} tidak ditemukan`);
            return;
          }

          const amount = typeof amountRaw === "number" ? amountRaw : parseFloat(String(amountRaw).replace(/,/g, ""));
          if (!Number.isFinite(amount) || amount <= 0) {
            errors.push(`Baris ${index + 2}: Nominal bayar tidak valid untuk Faktur ${invNum}`);
            return;
          }

          const alreadyPaid = invoice.payments.reduce((sum, p) => sum + p.amount, 0);
          const alreadyQueued = queuedByInvoice.get(invoice.id) || 0;
          const remainingAllowed = Math.max(0, invoice.totalAmount - alreadyPaid - alreadyQueued);
          if (remainingAllowed <= 0) {
            errors.push(`Baris ${index + 2}: Faktur ${invNum} sudah lunas`);
            return;
          }
          if (amount > remainingAllowed) {
            errors.push(
              `Baris ${index + 2}: Nominal ${formatCurrency(amount)} melebihi sisa tagihan Faktur ${invNum} (${formatCurrency(remainingAllowed)})`
            );
            return;
          }

          let parsedDate = todayISO;
          const hasDateValue = dateRaw !== undefined && dateRaw !== null && String(dateRaw).trim() !== "";
          if (hasDateValue) {
            const normalized = normalizeExcelDateToISO(dateRaw, "");
            if (!normalized) {
              errors.push(`Baris ${index + 2}: Format tanggal tidak valid untuk Faktur ${invNum}`);
              return;
            }
            parsedDate = normalized;
          }

          queuedByInvoice.set(invoice.id, alreadyQueued + amount);
          payments.push({
            invoiceId: invoice.id,
            amount,
            date: parsedDate,
          });
        });

        if (errors.length > 0) {
          void logActivity({
            category: "PAYMENT",
            action: "UPLOAD_IMPORT_PAYMENTS_ERROR",
            title: "Gagal validasi upload import pembayaran Excel",
            targetId: file.name,
            description: `File ${file.name} (${formatFileSize(file.size)}), sheet: ${sheetName}, ${errors.length} error validasi: ${errors.slice(0, 3).join("; ")}`,
          });
          showNotice("error", `Terdapat error saat import: ${errors.slice(0, 3).join("; ")}${errors.length > 3 ? ` (+${errors.length - 3} lainnya)` : ""}`);
        } else if (payments.length > 0 && onBulkPay) {
          const totalImportNominal = payments.reduce((sum, item) => sum + item.amount, 0);
          const uniqueInvoicesCount = new Set(payments.map((item) => item.invoiceId)).size;
          setPendingConfirm({
            title: "Konfirmasi Import Pembayaran",
            message: `Apakah Anda yakin ingin memproses ${payments.length} pembayaran dari file Excel?`,
            confirmLabel: "Ya, Proses Pembayaran",
            onConfirm: () => {
              onBulkPay(payments);
              void logActivity({
                category: "PAYMENT",
                action: "UPLOAD_IMPORT_PAYMENTS_EXCEL",
                title: "Upload & import pembayaran dari Excel",
                targetId: file.name,
                description: `File ${file.name} (${formatFileSize(file.size)}), sheet: ${sheetName}, ${payments.length} pembayaran pada ${uniqueInvoicesCount} faktur, total ${formatCurrency(totalImportNominal)}`,
              });
              showNotice("success", `${payments.length} pembayaran berhasil diimpor.`);
            },
            onCancel: () => {
              void logActivity({
                category: "PAYMENT",
                action: "UPLOAD_IMPORT_PAYMENTS_CANCELLED",
                title: "Batal import pembayaran dari Excel",
                targetId: file.name,
                description: `Pengguna membatalkan konfirmasi upload file ${file.name} (${formatFileSize(file.size)}) berisi ${payments.length} pembayaran (${formatCurrency(totalImportNominal)})`,
              });
            },
          });
        } else {
          void logActivity({
            category: "PAYMENT",
            action: "UPLOAD_IMPORT_PAYMENTS_ERROR",
            title: "Upload import pembayaran Excel kosong",
            targetId: file.name,
            description: `File ${file.name} (${formatFileSize(file.size)}), sheet: ${sheetName}, tidak ditemukan baris pembayaran yang valid`,
          });
          showNotice("error", "Tidak ada data pembayaran yang valid.");
        }
      } catch (err) {
        console.error("Error reading file", err);
        void logActivity({
          category: "PAYMENT",
          action: "UPLOAD_IMPORT_PAYMENTS_ERROR",
          title: "Gagal membaca file upload pembayaran Excel",
          targetId: file.name,
          description: `File ${file.name} (${formatFileSize(file.size)}): gagal dibaca atau format tidak didukung`,
        });
        showNotice("error", "Gagal membaca file Excel.");
      }

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    };
    reader.readAsBinaryString(file);
  };

  const exportPaymentsExcel = () => {
    if (exportExcelLocked) {
      requestFeatureAccess("EXPORT_EXCEL", "Ekspor Laporan ke Excel (.xlsx)");
      return;
    }
    const aoa: any[][] = [
      ["NO", "TANGGAL BAYAR", "KONSUMEN", "NO FAKTUR", "NOMINAL FAKTUR", "NOMINAL BAYAR"],
    ];

    const formatRp = (num: number) => `Rp${new Intl.NumberFormat("id-ID").format(num)}`;
    let counter = 1;

    // Collect all payments from filtered invoices
    const allPayments: { payment: any, invoice: any }[] = [];
    filteredInvoices.forEach(inv => {
      inv.payments.forEach(p => {
        allPayments.push({ payment: p, invoice: inv });
      });
    });

    // Sort by payment date descending
    allPayments.sort((a, b) => (parseLocalDate(b.payment.date)?.getTime() ?? 0) - (parseLocalDate(a.payment.date)?.getTime() ?? 0));

    let totalNominalFaktur = 0;
    let totalNominalBayar = 0;

    allPayments.forEach(({ payment, invoice }) => {
      totalNominalFaktur += invoice.totalAmount;
      totalNominalBayar += payment.amount;
      aoa.push([
        counter++,
        safeFormatDate(payment.date, "dd-MMM-yy", { locale: id }),
        invoice.customerName,
        invoice.invoiceNumber,
        formatRp(invoice.totalAmount),
        formatRp(payment.amount)
      ]);
    });

    aoa.push([
      "",
      "",
      "",
      "TOTAL",
      formatRp(totalNominalFaktur),
      formatRp(totalNominalBayar)
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    const borderStyle = {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" }
    };
    const headerStyle = {
      font: { bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      fill: { fgColor: { rgb: "E5E7EB" } },
      border: borderStyle
    };
    const totalStyle = {
      font: { bold: true },
      border: borderStyle
    };
    const regularStyle = {
      border: borderStyle
    };

    for (let R = 0; R < aoa.length; ++R) {
      const isTotal = R === aoa.length - 1;
      for (let C = 0; C < aoa[R].length; ++C) {
        const cell_ref = XLSX.utils.encode_cell({ c: C, r: R });
        if (ws[cell_ref]) {
          if (R === 0) {
            ws[cell_ref].s = headerStyle;
          } else if (isTotal) {
            ws[cell_ref].s = totalStyle;
          } else {
            ws[cell_ref].s = regularStyle;
          }
        }
      }
    }

    const wscols = [
      { wch: 5 },  // NO
      { wch: 15 }, // TGL BAYAR
      { wch: 25 }, // KONSUMEN
      { wch: 15 }, // NO FAKTUR
      { wch: 18 }, // NOMINAL FAKTUR
      { wch: 18 }, // NOMINAL BAYAR
    ];
    ws["!cols"] = wscols;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Riwayat Pembayaran");
    const payExportFilename = `Riwayat_Pembayaran_${safeFormatDate(new Date(), "dd-MMM-yyyy", undefined, getTodayLocalISO())}.xlsx`;
    const byteSize = writeXlsxAndMeasure(XLSX.write, wb, payExportFilename);
    void logActivity({
      category: "REPORT",
      action: "EXPORT_REPORT_PAYMENTS_EXCEL",
      title: "Download ekspor Excel pembayaran dari laporan",
      targetId: payExportFilename,
      description: `File ${payExportFilename} (${formatFileSize(byteSize)}), ${allPayments.length} transaksi pembayaran, total bayar ${formatCurrency(totalNominalBayar)}, filter status: ${statusFilter}${searchTerm.trim() ? `, cari="${searchTerm.trim()}"` : ""}`,
    });
  };

  const exportExcel = () => {
    if (exportExcelLocked) {
      requestFeatureAccess("EXPORT_EXCEL", "Ekspor Laporan ke Excel (.xlsx)");
      return;
    }
    const aoa: any[][] = [
      ["NO", "CUSTOMER", "TGL FAKTUR", "NO FAKTUR", "NOMINAL", "BAYAR", "SISA", "TGL JATUH TEMPO", "", "", "keterangan lunas"],
      ["", "", "", "", "", "", "", "TGL", "BULAN", "TAHUN", ""],
    ];

    const formatRp = (num: number) => `Rp${new Intl.NumberFormat("id-ID").format(num)}`;

    let sumNominal = 0;
    let sumBayar = 0;
    let sumSisa = 0;

    filteredInvoices.forEach((inv, index) => {
      const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
      const remaining = Math.max(0, inv.totalAmount - totalPaid);
      
      sumNominal += inv.totalAmount;
      sumBayar += totalPaid;
      sumSisa += remaining;

      aoa.push([
        index + 1,
        inv.customerName,
        safeFormatDate(inv.date, "dd-MMM-yy", { locale: id }).toLowerCase(),
        inv.invoiceNumber,
        formatRp(inv.totalAmount),
        totalPaid > 0 ? formatRp(totalPaid) : "",
        formatRp(remaining),
        safeFormatDate(inv.dueDate, "dd", { locale: id }),
        safeFormatDate(inv.dueDate, "MMMM", { locale: id }).toUpperCase(),
        safeFormatDate(inv.dueDate, "yyyy", { locale: id }),
        inv.status === "PAID" || remaining <= 0 ? "Lunas" : ""
      ]);
    });

    aoa.push([
      "", "", "", "TOTAL", formatRp(sumNominal), formatRp(sumBayar), formatRp(sumSisa), "", "", "", ""
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);


    // Apply styles
    const borderStyle = {
      top: { style: "thin", color: { rgb: "000000" } },
      bottom: { style: "thin", color: { rgb: "000000" } },
      left: { style: "thin", color: { rgb: "000000" } },
      right: { style: "thin", color: { rgb: "000000" } }
    };

    const headerStyle = {
      font: { bold: true },
      alignment: { horizontal: "center", vertical: "center" },
      fill: { fgColor: { rgb: "E5E7EB" } },
      border: borderStyle
    };
    
    const paidStyle = {
      fill: { fgColor: { rgb: "BBF7D0" } }, // Tailwind green-200
      border: borderStyle
    };

    const regularStyle = {
      border: borderStyle
    };
    const overdueStyle = {
      fill: { fgColor: { rgb: "FECACA" } }, // Tailwind red-200
      font: { color: { rgb: "DC2626" } }, // Tailwind red-600 for text
      border: borderStyle
    };
    const warningStyle = {
      fill: { fgColor: { rgb: "FED7AA" } }, // Tailwind orange-200
      border: borderStyle
    };
    const totalStyle = {
      font: { bold: true },
      border: borderStyle
    };

    for (let R = 0; R < aoa.length; ++R) {
      const isHeader = R === 0 || R === 1;
      const isTotal = R === aoa.length - 1;
      const isPaid = !isHeader && !isTotal && aoa[R][10] === "Lunas";
      
      let isOverdue = false;
      let isWarning = false;

      if (!isHeader && !isPaid && !isTotal) {
        const inv = filteredInvoices[R - 2];
        if (inv) {
          const diffDays = diffCalendarDays(inv.dueDate);
          if (diffDays !== null && diffDays < 0) {
            isOverdue = true;
          } else if (diffDays !== null && diffDays <= 3) {
            isWarning = true;
          }
        }
      }
      
      for (let C = 0; C < aoa[R].length; ++C) {
        const cell_ref = XLSX.utils.encode_cell({ c: C, r: R });
        if (ws[cell_ref]) {
          if (isHeader) {
            ws[cell_ref].s = headerStyle;
          } else if (isTotal) {
            ws[cell_ref].s = totalStyle;
          } else if (isPaid) {
            ws[cell_ref].s = paidStyle;
          } else if (isOverdue) {
            ws[cell_ref].s = overdueStyle;
          } else if (isWarning) {
            ws[cell_ref].s = warningStyle;
          } else {
            ws[cell_ref].s = regularStyle;
          }
        }
      }
    }
    ws["!merges"] = [

      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } }, // NO
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } }, // CUSTOMER
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } }, // TGL FAKTUR
      { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } }, // NO FAKTUR
      { s: { r: 0, c: 4 }, e: { r: 1, c: 4 } }, // NOMINAL
      { s: { r: 0, c: 5 }, e: { r: 1, c: 5 } }, // BAYAR
      { s: { r: 0, c: 6 }, e: { r: 1, c: 6 } }, // SISA
      { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } }, // TGL JATUH TEMPO
      { s: { r: 0, c: 10 }, e: { r: 1, c: 10 } }, // keterangan lunas
    ];

    ws["!cols"] = [
      { wch: 5 }, { wch: 25 }, { wch: 12 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 5 },
      { wch: 12 }, { wch: 8 }, { wch: 20 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Laporan Faktur");

    // Add separate sheets for customers configured for exportSeparateSheet
    customers.forEach((customer) => {
      if (customer.exportSeparateSheet) {
        const customerInvoices = filteredInvoices.filter(inv => inv.customerName === customer.name);
        
        if (customerInvoices.length > 0) {
          const custAoa: any[][] = [
            ["NO", "CUSTOMER", "TGL FAKTUR", "NO FAKTUR", "NOMINAL", "BAYAR", "SISA", "TGL JATUH TEMPO", "", "", "keterangan lunas"],
            ["", "", "", "", "", "", "", "TGL", "BULAN", "TAHUN", ""],
          ];

          let custSumNominal = 0;
          let custSumBayar = 0;
          let custSumSisa = 0;

          customerInvoices.forEach((inv, index) => {
            const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
            const remaining = Math.max(0, inv.totalAmount - totalPaid);
            
            custSumNominal += inv.totalAmount;
            custSumBayar += totalPaid;
            custSumSisa += remaining;

            custAoa.push([
              index + 1,
              inv.customerName,
              safeFormatDate(inv.date, "dd-MMM-yy", { locale: id }).toLowerCase(),
              inv.invoiceNumber,
              formatRp(inv.totalAmount),
              totalPaid > 0 ? formatRp(totalPaid) : "",
              formatRp(remaining),
              safeFormatDate(inv.dueDate, "dd", { locale: id }),
              safeFormatDate(inv.dueDate, "MMMM", { locale: id }).toUpperCase(),
              safeFormatDate(inv.dueDate, "yyyy", { locale: id }),
              inv.status === "PAID" || remaining <= 0 ? "Lunas" : ""
            ]);
          });

          custAoa.push([
            "", "", "", "TOTAL", formatRp(custSumNominal), formatRp(custSumBayar), formatRp(custSumSisa), "", "", "", ""
          ]);

          const custWs = XLSX.utils.aoa_to_sheet(custAoa);
          
          for (let R = 0; R < custAoa.length; ++R) {
            const isHeader = R === 0 || R === 1;
            const isTotal = R === custAoa.length - 1;
            const isPaid = !isHeader && !isTotal && custAoa[R][10] === "Lunas";
            
            let isOverdue = false;
            let isWarning = false;
            if (!isHeader && !isPaid && !isTotal) {
              const inv = customerInvoices[R - 2];
              if (inv) {
                const diffDays = diffCalendarDays(inv.dueDate);
                if (diffDays !== null && diffDays < 0) {
                  isOverdue = true;
                } else if (diffDays !== null && diffDays <= 3) {
                  isWarning = true;
                }
              }
            }
            
            for (let C = 0; C < custAoa[R].length; ++C) {
              const cell_ref = XLSX.utils.encode_cell({ c: C, r: R });
              if (custWs[cell_ref]) {
                if (isHeader) {
                  custWs[cell_ref].s = headerStyle;
                } else if (isTotal) {
                  custWs[cell_ref].s = totalStyle;
                } else if (isPaid) {
                  custWs[cell_ref].s = paidStyle;
                } else if (isOverdue) {
                  custWs[cell_ref].s = overdueStyle;
                } else if (isWarning) {
                  custWs[cell_ref].s = warningStyle;
                } else {
                  custWs[cell_ref].s = regularStyle;
                }
              }
            }
          }

          custWs["!merges"] = [
            { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
            { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
            { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
            { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
            { s: { r: 0, c: 4 }, e: { r: 1, c: 4 } },
            { s: { r: 0, c: 5 }, e: { r: 1, c: 5 } },
            { s: { r: 0, c: 6 }, e: { r: 1, c: 6 } },
            { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } },
            { s: { r: 0, c: 10 }, e: { r: 1, c: 10 } },
          ];

          custWs["!cols"] = [
            { wch: 5 }, { wch: 25 }, { wch: 12 }, { wch: 15 },
            { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 5 },
            { wch: 12 }, { wch: 8 }, { wch: 20 },
          ];

          // Use a safe sheet name (max 31 chars, no invalid chars)
          let safeSheetName = customer.name.replace(/[\\/?*\[\]]/g, '').substring(0, 31);
          if (!safeSheetName) safeSheetName = `Customer_${customer.id.substring(0, 5)}`;
          
          XLSX.utils.book_append_sheet(wb, custWs, safeSheetName);
        }
      }
    });

    const groupedByDate: Record<string, typeof filteredInvoices> = {};
    filteredInvoices.forEach(inv => {
      // Group by due date (Jatuh Tempo)
      const parsedDue = parseLocalDate(inv.dueDate);
      const dayStr = parsedDue ? toLocalISODate(parsedDue) : (inv.dueDate || "Tidak Diketahui");
      if (!groupedByDate[dayStr]) groupedByDate[dayStr] = [];
      groupedByDate[dayStr].push(inv);
    });

    const dateAoa: any[][] = [
      ["NO", "CUSTOMER", "TGL FAKTUR", "NO FAKTUR", "NOMINAL", "BAYAR", "SISA", "TGL JATUH TEMPO", "KETERANGAN"],
    ];

    let grandNominalDate = 0;
    let grandBayarDate = 0;
    let grandSisaDate = 0;
    let grandTotalFakturDate = 0;

    Object.keys(groupedByDate).sort().forEach(dayStr => {
      const invs = groupedByDate[dayStr];
      let subNominal = 0;
      let subBayar = 0;
      let subSisa = 0;

      // Sort invoices inside the group by the actual date
      invs.sort((a, b) => (parseLocalDate(a.date)?.getTime() ?? 0) - (parseLocalDate(b.date)?.getTime() ?? 0));

      invs.forEach((inv, index) => {
        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const remaining = Math.max(0, inv.totalAmount - totalPaid);
        
        subNominal += inv.totalAmount;
        subBayar += totalPaid;
        subSisa += remaining;
        grandTotalFakturDate++;

        dateAoa.push([
          index + 1,
          inv.customerName,
          safeFormatDate(inv.date, "dd-MMM-yy", { locale: id }).toLowerCase(),
          inv.invoiceNumber,
          formatRp(inv.totalAmount),
          totalPaid > 0 ? formatRp(totalPaid) : "",
          formatRp(remaining),
          safeFormatDate(inv.dueDate, "dd-MMM-yy", { locale: id }).toLowerCase(),
          inv.status === "PAID" || remaining <= 0 ? "Lunas" : ""
        ]);
      });

      const displayDateStr = safeFormatDate(dayStr, "dd MMMM yyyy", { locale: id }, dayStr).toUpperCase();

      dateAoa.push([
        "",
        "",
        `TOTAL JATUH TEMPO ${displayDateStr}`,
        `${invs.length} Faktur`,
        formatRp(subNominal),
        formatRp(subBayar),
        formatRp(subSisa),
        "",
        ""
      ]);
      dateAoa.push(["", "", "", "", "", "", "", "", ""]);

      grandNominalDate += subNominal;
      grandBayarDate += subBayar;
      grandSisaDate += subSisa;
    });

    dateAoa.push([
      "",
      "",
      "GRAND TOTAL",
      `${grandTotalFakturDate} Faktur`,
      formatRp(grandNominalDate),
      formatRp(grandBayarDate),
      formatRp(grandSisaDate),
      "",
      ""
    ]);

    const dateWs = XLSX.utils.aoa_to_sheet(dateAoa);
    
    for (let R = 0; R < dateAoa.length; ++R) {
      const isHeader = R === 0;
      const isTotalRow = dateAoa[R][2] && typeof dateAoa[R][2] === 'string' && (dateAoa[R][2].startsWith("TOTAL") || dateAoa[R][2] === "GRAND TOTAL");
      const isEmpty = dateAoa[R][0] === "";
      const isPaid = !isHeader && !isTotalRow && !isEmpty && dateAoa[R][8] === "Lunas";

      let isOverdue = false;
      let isWarning = false;

      if (!isHeader && !isTotalRow && !isEmpty && !isPaid) {
        const invNo = dateAoa[R][3];
        const inv = filteredInvoices.find(i => i.invoiceNumber === invNo);
        if (inv) {
          const diffDays = diffCalendarDays(inv.dueDate);
          if (diffDays !== null && diffDays < 0) {
            isOverdue = true;
          } else if (diffDays !== null && diffDays <= 3) {
            isWarning = true;
          }
        }
      }

      for (let C = 0; C < dateAoa[R].length; ++C) {
        const cell_ref = XLSX.utils.encode_cell({ c: C, r: R });
        if (dateWs[cell_ref]) {
          if (isHeader) {
            dateWs[cell_ref].s = headerStyle;
          } else if (isTotalRow) {
             dateWs[cell_ref].s = totalStyle;
          } else if (isEmpty) {
             // empty rows
          } else if (isPaid) {
             dateWs[cell_ref].s = paidStyle;
          } else if (isOverdue) {
             dateWs[cell_ref].s = overdueStyle;
          } else if (isWarning) {
             dateWs[cell_ref].s = warningStyle;
          } else {
             dateWs[cell_ref].s = regularStyle;
          }
        }
      }
    }

    dateWs["!cols"] = [
      { wch: 5 }, { wch: 25 }, { wch: 20 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }
    ];

    XLSX.utils.book_append_sheet(wb, dateWs, "Rekap Per Tanggal");

    // --- REKAP PER CUSTOMER (ALL IN ONE SHEET) ---
    const supplierAoa: any[][] = [];
    const supplierMerges: any[] = [];
    let currentRow = 0;

    const groupedByCustomer: Record<string, typeof filteredInvoices> = {};
    filteredInvoices.forEach(inv => {
      if (!groupedByCustomer[inv.customerName]) groupedByCustomer[inv.customerName] = [];
      groupedByCustomer[inv.customerName].push(inv);
    });

    Object.keys(groupedByCustomer).sort().forEach(customerName => {
      const invs = groupedByCustomer[customerName];
      let subNominal = 0;
      let subBayar = 0;
      let subSisa = 0;

      supplierAoa.push([
        "NO", "CUSTOMER", "TGL FAKTUR", "NO FAKTUR", "NOMINAL", "BAYAR", "SISA", "TGL JATUH TEMPO", "", "", "keterangan lunas"
      ]);
      supplierAoa.push([
        "", "", "", "", "", "", "", "TGL", "BULAN", "TAHUN", ""
      ]);

      supplierMerges.push(
        { s: { r: currentRow, c: 0 }, e: { r: currentRow + 1, c: 0 } },
        { s: { r: currentRow, c: 1 }, e: { r: currentRow + 1, c: 1 } },
        { s: { r: currentRow, c: 2 }, e: { r: currentRow + 1, c: 2 } },
        { s: { r: currentRow, c: 3 }, e: { r: currentRow + 1, c: 3 } },
        { s: { r: currentRow, c: 4 }, e: { r: currentRow + 1, c: 4 } },
        { s: { r: currentRow, c: 5 }, e: { r: currentRow + 1, c: 5 } },
        { s: { r: currentRow, c: 6 }, e: { r: currentRow + 1, c: 6 } },
        { s: { r: currentRow, c: 7 }, e: { r: currentRow, c: 9 } },
        { s: { r: currentRow, c: 10 }, e: { r: currentRow + 1, c: 10 } }
      );

      currentRow += 2;

      invs.forEach((inv, index) => {
        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const remaining = Math.max(0, inv.totalAmount - totalPaid);
        
        subNominal += inv.totalAmount;
        subBayar += totalPaid;
        subSisa += remaining;

        supplierAoa.push([
          index + 1,
          inv.customerName,
          safeFormatDate(inv.date, "dd-MMM-yy", { locale: id }).toLowerCase(),
          inv.invoiceNumber,
          formatRp(inv.totalAmount),
          totalPaid > 0 ? formatRp(totalPaid) : "",
          formatRp(remaining),
          safeFormatDate(inv.dueDate, "dd", { locale: id }),
          safeFormatDate(inv.dueDate, "MMMM", { locale: id }).toUpperCase(),
          safeFormatDate(inv.dueDate, "yyyy", { locale: id }),
          inv.status === "PAID" || remaining <= 0 ? "Lunas" : ""
        ]);
        currentRow++;
      });

      supplierAoa.push([
        "", "", "", "TOTAL", formatRp(subNominal), formatRp(subBayar), formatRp(subSisa), "", "", "", ""
      ]);
      currentRow++;

      supplierAoa.push(["", "", "", "", "", "", "", "", "", "", ""]);
      currentRow++;
    });

    const supplierWs = XLSX.utils.aoa_to_sheet(supplierAoa);
    supplierWs["!merges"] = supplierMerges;

    for (let R = 0; R < supplierAoa.length; ++R) {
      const isHeader = supplierAoa[R][0] === "NO" || supplierAoa[R][7] === "TGL";
      const isTotal = supplierAoa[R][3] === "TOTAL";
      const isEmpty = supplierAoa[R].every((cell: any) => cell === "");
      const isPaid = !isHeader && !isTotal && !isEmpty && supplierAoa[R][10] === "Lunas";

      let isOverdue = false;
      let isWarning = false;
      
      if (!isHeader && !isTotal && !isEmpty && !isPaid) {
        const invNo = supplierAoa[R][3];
        const inv = filteredInvoices.find(i => i.invoiceNumber === invNo);
        if (inv) {
          const diffDays = diffCalendarDays(inv.dueDate);
          if (diffDays !== null && diffDays < 0) {
            isOverdue = true;
          } else if (diffDays !== null && diffDays <= 3) {
            isWarning = true;
          }
        }
      }

      for (let C = 0; C < supplierAoa[R].length; ++C) {
        const cell_ref = XLSX.utils.encode_cell({ c: C, r: R });
        if (supplierWs[cell_ref]) {
          if (isHeader) {
            supplierWs[cell_ref].s = headerStyle;
          } else if (isTotal) {
            supplierWs[cell_ref].s = totalStyle;
          } else if (isEmpty) {
            // no style
          } else if (isPaid) {
            supplierWs[cell_ref].s = paidStyle;
          } else if (isOverdue) {
            supplierWs[cell_ref].s = overdueStyle;
          } else if (isWarning) {
            supplierWs[cell_ref].s = warningStyle;
          } else {
            supplierWs[cell_ref].s = regularStyle;
          }
        }
      }
    }

    supplierWs["!cols"] = [
      { wch: 5 }, { wch: 25 }, { wch: 12 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 5 },
      { wch: 12 }, { wch: 8 }, { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, supplierWs, "Rekap Per Supplier");

    const reportExcelFilename = "Laporan_Jatuh_Tempo.xlsx";
    const excelByteSize = writeXlsxAndMeasure(XLSX.write, wb, reportExcelFilename);
    void logActivity({
      category: "REPORT",
      action: "EXPORT_REPORT_EXCEL",
      title: "Download ekspor Excel laporan jatuh tempo",
      targetId: reportExcelFilename,
      description: `File ${reportExcelFilename} (${formatFileSize(excelByteSize)}), ${wb.SheetNames.length} sheet (${wb.SheetNames.slice(0, 6).join(", ")}${wb.SheetNames.length > 6 ? ` +${wb.SheetNames.length - 6} lainnya` : ""}), ${filteredInvoices.length} faktur, nominal ${formatCurrency(sumNominal)}, sisa ${formatCurrency(sumSisa)}, filter status: ${statusFilter}, umur: ${dueDateFilter}${searchTerm.trim() ? `, cari="${searchTerm.trim()}"` : ""}`,
    });
  };

  const exportPDF = () => {
    if (exportPdfLocked) {
      requestFeatureAccess("EXPORT_PDF", "Ekspor Laporan ke PDF (.pdf)");
      return;
    }
    const doc = new jsPDF();
    const cName = companyProfile?.name || "AF Faktur";
    const cAddress = companyProfile?.address || "";
    const cPhone = companyProfile?.phone || "";
    const cEmail = companyProfile?.email || "";
    const pageWidth = doc.internal.pageSize.getWidth();
    let textStartX = 14;
    let hasLogo = false;

    // Optional uploaded company icon in PDF header
    if (companyProfile?.iconUrl && companyProfile.iconUrl.startsWith("data:image/")) {
      try {
        const formatType = companyProfile.iconUrl.includes("image/png")
          ? "PNG"
          : companyProfile.iconUrl.includes("image/webp")
          ? "WEBP"
          : "JPEG";
        doc.addImage(companyProfile.iconUrl, formatType, 14, 10, 14, 14);
        textStartX = 32;
        hasLogo = true;
      } catch {
        // Fallback smoothly if jsPDF rejects unsupported format like SVG
      }
    }

    const maxTextWidth = pageWidth - textStartX - 14;
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    const wrappedName: string[] = doc.splitTextToSize(cName, maxTextWidth);
    doc.text(wrappedName, textStartX, 14.5);

    let cursorY = 14.5 + (wrappedName.length - 1) * 6 + 5.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const contactLine = [cPhone, cEmail, cAddress].filter(Boolean).join(" · ");
    if (contactLine) {
      const wrappedContact: string[] = doc.splitTextToSize(contactLine, maxTextWidth);
      doc.text(wrappedContact, textStartX, cursorY);
      cursorY += wrappedContact.length * 4.5 + 3;
    }

    if (hasLogo) {
      cursorY = Math.max(cursorY, 27);
    }

    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("Laporan Rekap Faktur Jatuh Tempo", 14, cursorY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      `Tanggal Cetak: ${safeFormatDate(new Date(), "dd MMM yyyy HH:mm", { locale: id })}`,
      14,
      cursorY + 5.5
    );
    const startTableY = cursorY + 11;

    const body = filteredInvoices.map((inv) => {
      const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
      const remaining = Math.max(0, inv.totalAmount - totalPaid);
      const diffDays = diffCalendarDays(inv.dueDate) ?? 0;

      const umur = diffDays < 0 ? `Lewat ${Math.abs(diffDays)} hari` : `${diffDays} hari lagi`;

      return [
        inv.customerName,
        inv.invoiceNumber,
        safeFormatDate(inv.dueDate, "dd/MM/yyyy"),
        umur,
        formatCurrency(remaining),
      ];
    });

    // @ts-ignore - jspdf-autotable extends jsPDF but types might complain
    doc.autoTable({
      startY: startTableY,
      head: [["Konsumen", "No. Faktur", "Jatuh Tempo", "Umur Faktur", "Sisa Tagihan"]],
      body: body,
      theme: "striped",
      headStyles: { fillColor: [41, 128, 185] },
    });

    const pdfFilename = "Laporan_Jatuh_Tempo.pdf";
    const pdfBlob = doc.output("blob");
    const pdfByteSize = downloadBlobAndMeasure(pdfBlob, pdfFilename);
    void logActivity({
      category: "REPORT",
      action: "EXPORT_REPORT_PDF",
      title: "Download ekspor PDF laporan jatuh tempo",
      targetId: pdfFilename,
      description: `File ${pdfFilename} (${formatFileSize(pdfByteSize)}), ${filteredInvoices.length} faktur, perusahaan: ${cName}, filter status: ${statusFilter}${searchTerm.trim() ? `, cari="${searchTerm.trim()}"` : ""}`,
    });
  };

  const exportTxt = () => {
    if (exportTxtLocked) {
      requestFeatureAccess("EXPORT_TXT", "Ekspor Ringkasan Teks (.txt)");
      return;
    }
    if (customerEntries.length === 0) return;

    const lines = customerEntries.map(([customerName, customerInvoices]) => {
      const groupTotal = customerInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
      const groupRemaining = customerInvoices.reduce(
        (sum, inv) => sum + Math.max(0, inv.totalAmount - inv.payments.reduce((s, p) => s + p.amount, 0)),
        0
      );
      const targetAmount = statusFilter === "PAID" ? groupTotal : groupRemaining;
      const formattedNominal = new Intl.NumberFormat("id-ID", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(Math.round(targetAmount));

      return `- ${customerName.trim()} Rp ${formattedNominal}`;
    });

    const content = lines.join("\r\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const txtFilename = `Laporan_Jatuh_Tempo_${safeFormatDate(new Date(), "dd-MMM-yyyy", undefined, getTodayLocalISO())}.txt`;
    const txtByteSize = downloadBlobAndMeasure(blob, txtFilename);
    void logActivity({
      category: "REPORT",
      action: "EXPORT_REPORT_TXT",
      title: "Download ringkasan TXT laporan jatuh tempo",
      targetId: txtFilename,
      description: `File ${txtFilename} (${formatFileSize(txtByteSize)}), ${customerEntries.length} konsumen, filter status: ${statusFilter}`,
    });
  };

  const handleResetFilters = () => {
    setSearchTerm("");
    setStatusFilter("UNPAID");
    setInvoiceStartDate("");
    setInvoiceEndDate("");
    setStartDate("");
    setEndDate("");
    setDueDateFilter("ALL");
    setCustomAgeFilter("");
    setAmountScope("INVOICE");
    setAmountTarget("REMAINING");
    setAmountOperator("GT");
    setAmountValue("");
    setAmountMaxValue("");
    setCurrentPage(1);
  };

  const isFiltered = 
    searchTerm !== "" ||
    statusFilter !== "UNPAID" ||
    invoiceStartDate !== "" ||
    invoiceEndDate !== "" ||
    startDate !== "" ||
    endDate !== "" ||
    dueDateFilter !== "ALL" ||
    customAgeFilter !== "" ||
    amountValue !== "" ||
    amountMaxValue !== "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Rekap Faktur Jatuh Tempo</h2>
          <p className="text-sm text-gray-500 mt-1">Dikelompokkan berdasarkan konsumen</p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {selectedCount > 0 && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 px-3 py-1.5 rounded-lg text-sm shadow-2xs">
              <span className="text-xs font-semibold text-red-900">Total Sisa Tagihan Ceklis ({selectedCount}):</span>
              <span className="font-extrabold text-red-700">{formatCurrency(selectedTotalRemaining)}</span>
            </div>
          )}
          <button
            onClick={exportExcel}
            className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
              exportExcelLocked
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            }`}
          >
            {exportExcelLocked ? <Lock size={16} className="text-amber-600" /> : <FileDown size={18} />}
            Export Excel
          </button>
          <button
            onClick={exportPaymentsExcel}
            className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
              exportExcelLocked
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border-blue-600 bg-white text-blue-600 hover:bg-blue-50"
            }`}
          >
            {exportExcelLocked ? <Lock size={16} className="text-amber-600" /> : <FileDown size={18} />}
            Export Pembayaran
          </button>
          <button
            onClick={exportPDF}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              exportPdfLocked
                ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "bg-red-600 text-white hover:bg-red-700"
            }`}
          >
            {exportPdfLocked ? <Lock size={16} className="text-amber-600" /> : <FileDown size={18} />}
            Export PDF
          </button>
          <button
            onClick={exportTxt}
            disabled={!exportTxtLocked && customerEntries.length === 0}
            className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
              exportTxtLocked
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border-slate-700 bg-slate-800 text-white hover:bg-slate-900"
            }`}
            title={exportTxtLocked ? "Fitur Ekspor TXT sedang dikunci" : "Export ringkasan tagihan per konsumen ke file TXT"}
          >
            {exportTxtLocked ? <Lock size={16} className="text-amber-600" /> : <FileText size={18} />}
            Export TXT
          </button>
          <button
            onClick={downloadPaymentTemplate}
            className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
              importPayLocked
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border-emerald-600 bg-white text-emerald-600 hover:bg-emerald-50"
            }`}
          >
            {importPayLocked ? <Lock size={16} className="text-amber-600" /> : <FileDown size={18} />}
            Template Pembayaran
          </button>
          <div>
            {!importPayLocked && (
              <input
                type="file"
                accept=".xlsx, .xls"
                ref={fileInputRef}
                onChange={handleImportPayment}
                className="hidden"
              />
            )}
            <button
              onClick={() => {
                if (importPayLocked) {
                  requestFeatureAccess(
                    "REPORT_IMPORT_PAYMENT",
                    "Impor Pembayaran Excel & Template Bayar"
                  );
                  return;
                }
                fileInputRef.current?.click();
              }}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                importPayLocked
                  ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  : "bg-emerald-600 text-white hover:bg-emerald-700"
              }`}
            >
              {importPayLocked ? <Lock size={16} className="text-amber-600" /> : <Upload size={18} />}
              Import Pembayaran
            </button>
          </div>
          {selectedCount > 0 && (
            <button
              onClick={handleBulkPayClick}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 shadow-sm"
            >
              <Check size={18} />
              Bayar Terpilih ({selectedCount})
            </button>
          )}
        </div>
      </div>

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

      {/* Filter Section */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-4">
        {advFilterLocked ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Lock size={18} />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-bold text-amber-950">
                  Filter Lanjutan (Pencarian, Tanggal, Umur & Nominal) Dikunci
                </p>
                <p className="text-[11px] text-amber-800">
                  {getBlockReason("REPORTS_ADVANCED_FILTER") === "permission"
                    ? "Panel filter lanjutan dibatasi oleh Superuser untuk akun Anda."
                    : "Panel filter lanjutan sementara dinonaktifkan oleh Developer."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                requestFeatureAccess(
                  "REPORTS_ADVANCED_FILTER",
                  "Filter Lanjutan (Tanggal, Umur & Nominal)"
                )
              }
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-bold text-white transition-colors shrink-0 w-fit"
            >
              {getBlockReason("REPORTS_ADVANCED_FILTER") === "permission"
                ? "Lihat Info Izin"
                : "Buka / Aktivasi"}
            </button>
          </div>
        ) : (
          <>
        {/* Row 1: Search, Status & Reset */}
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="flex-1 flex items-center gap-2 rounded-lg border border-gray-300 bg-gray-50/50 px-3 py-2 focus-within:border-blue-500 focus-within:bg-white transition-colors">
            <Search size={18} className="text-gray-400 shrink-0" />
            <input
              type="text"
              placeholder="Cari konsumen atau no. faktur..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-transparent text-sm outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm("");
                  setCurrentPage(1);
                }}
                className="text-gray-400 hover:text-gray-600 transition-colors"
                title="Hapus pencarian"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider shrink-0">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-transparent text-sm font-medium outline-none cursor-pointer text-gray-800"
              >
                <option value="ALL">Semua Faktur</option>
                <option value="UNPAID">Belum Lunas</option>
                <option value="PAID">Lunas</option>
                <option value="OVERDUE">Lewat Jatuh Tempo</option>
              </select>
            </div>

            {isFiltered && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 transition-colors"
                title="Reset semua filter"
              >
                <RotateCcw size={14} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Date Filters Split into Two Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-3 border-t border-gray-100">
          {/* Panel 1: Filter Tanggal Faktur */}
          <div className="rounded-lg bg-blue-50/40 border border-blue-100 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 uppercase tracking-wider">
                <Calendar size={14} className="text-blue-600" />
                <span>Filter Tanggal Faktur</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const start = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));
                    const end = toLocalISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
                    setInvoiceStartDate(start);
                    setInvoiceEndDate(end);
                    setCurrentPage(1);
                  }}
                  className="text-[11px] font-medium text-blue-700 hover:text-blue-800 bg-white px-2 py-0.5 rounded border border-blue-200 shadow-2xs hover:bg-blue-50 transition-colors"
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const todayStr = getTodayLocalISO();
                    setInvoiceStartDate(todayStr);
                    setInvoiceEndDate(todayStr);
                    setCurrentPage(1);
                  }}
                  className="text-[11px] font-medium text-blue-700 hover:text-blue-800 bg-white px-2 py-0.5 rounded border border-blue-200 shadow-2xs hover:bg-blue-50 transition-colors"
                >
                  Hari Ini
                </button>
                {(invoiceStartDate || invoiceEndDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceStartDate("");
                      setInvoiceEndDate("");
                      setCurrentPage(1);
                    }}
                    className="text-[11px] text-red-600 hover:text-red-700 font-medium px-1.5 py-0.5"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Dari:</span>
                <input
                  type="date"
                  value={invoiceStartDate}
                  onChange={(e) => {
                    setInvoiceStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm text-gray-800 outline-none"
                  title="Tanggal faktur mulai dari"
                />
              </div>
              <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Sampai:</span>
                <input
                  type="date"
                  value={invoiceEndDate}
                  onChange={(e) => {
                    setInvoiceEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm text-gray-800 outline-none"
                  title="Tanggal faktur sampai dengan"
                />
              </div>
            </div>
          </div>

          {/* Panel 2: Filter Tanggal Jatuh Tempo */}
          <div className="rounded-lg bg-orange-50/40 border border-orange-100 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-orange-900 uppercase tracking-wider">
                <Filter size={14} className="text-orange-600" />
                <span>Filter Jatuh Tempo</span>
              </div>
              <div className="flex items-center gap-1">
                {(startDate || endDate || dueDateFilter !== "ALL" || customAgeFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate("");
                      setEndDate("");
                      setDueDateFilter("ALL");
                      setCustomAgeFilter("");
                      setCurrentPage(1);
                    }}
                    className="text-[11px] text-red-600 hover:text-red-700 font-medium px-1.5 py-0.5"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Preset:</span>
                <select
                  value={dueDateFilter}
                  onChange={(e) => {
                    setDueDateFilter(e.target.value);
                    setCustomAgeFilter("");
                    setCurrentPage(1);
                  }}
                  disabled={!!customAgeFilter || statusFilter === "OVERDUE"}
                  className="w-full bg-transparent text-xs sm:text-sm outline-none cursor-pointer disabled:opacity-50 text-gray-800"
                >
                  <option value="ALL">Semua Jatuh Tempo</option>
                  <option value="OVERDUE">Lewat Jatuh Tempo</option>
                  <option value="TODAY">Hari Ini</option>
                  <option value="7DAYS">Dalam 7 Hari</option>
                  <option value="30DAYS">8 - 30 Hari</option>
                  <option value="MORE30DAYS">&gt; 30 Hari</option>
                </select>
              </div>

              <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Umur:</span>
                <input
                  type="number"
                  min="0"
                  placeholder="Hari (0-N)..."
                  value={customAgeFilter}
                  onChange={(e) => {
                    setCustomAgeFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm outline-none"
                  title="Filter umur jatuh tempo dalam hari"
                />
              </div>

              <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Dari:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm text-gray-800 outline-none"
                  title="Jatuh tempo mulai dari"
                />
              </div>

              <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-medium shrink-0">Sampai:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm text-gray-800 outline-none"
                  title="Jatuh tempo sampai dengan"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: Nominal Tagihan Filter (Per Faktur atau Total Konsumen) */}
        <div className="rounded-lg bg-emerald-50/40 border border-emerald-100 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 uppercase tracking-wider">
                <Banknote size={15} className="text-emerald-600" />
                <span>Filter Nominal Tagihan</span>
              </div>

              {/* Scope Switch: Per Faktur vs Total per Konsumen */}
              <div className="inline-flex items-center rounded-md border border-emerald-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAmountScope("INVOICE");
                    setCurrentPage(1);
                  }}
                  className={cn(
                    "px-2.5 py-0.5 rounded text-[11px] font-semibold transition-colors",
                    amountScope === "INVOICE"
                      ? "bg-emerald-600 text-white"
                      : "text-emerald-800 hover:bg-emerald-50"
                  )}
                >
                  Per Faktur
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAmountScope("CUSTOMER");
                    setCurrentPage(1);
                  }}
                  className={cn(
                    "px-2.5 py-0.5 rounded text-[11px] font-semibold transition-colors",
                    amountScope === "CUSTOMER"
                      ? "bg-emerald-600 text-white"
                      : "text-emerald-800 hover:bg-emerald-50"
                  )}
                >
                  Total per Konsumen
                </button>
              </div>
            </div>

            {/* Quick Nominal Presets */}
            <div className="flex items-center gap-1 flex-wrap">
              {[
                { label: "> 500rb", op: "GT" as const, val: "500000" },
                { label: "> 1jt", op: "GT" as const, val: "1000000" },
                { label: "> 5jt", op: "GT" as const, val: "5000000" },
                { label: "< 1jt", op: "LT" as const, val: "1000000" },
              ].map((preset) => {
                const isActive =
                  amountOperator === preset.op && amountValue === preset.val;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setAmountOperator(preset.op);
                      setAmountValue(preset.val);
                      setAmountMaxValue("");
                      setCurrentPage(1);
                    }}
                    className={cn(
                      "text-[11px] font-semibold px-2 py-0.5 rounded border transition-colors",
                      isActive
                        ? "bg-emerald-600 text-white border-emerald-700"
                        : "bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50"
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}

              {(amountValue || amountMaxValue) && (
                <button
                  type="button"
                  onClick={() => {
                    setAmountValue("");
                    setAmountMaxValue("");
                    setCurrentPage(1);
                  }}
                  className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-1.5 py-0.5"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {/* Target Nilai */}
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5">
              <span className="text-xs text-gray-500 font-medium shrink-0">Nilai:</span>
              <select
                value={amountTarget}
                onChange={(e) => {
                  setAmountTarget(e.target.value as "REMAINING" | "TOTAL");
                  setCurrentPage(1);
                }}
                className="w-full bg-transparent text-xs sm:text-sm font-medium text-gray-800 outline-none cursor-pointer"
              >
                <option value="REMAINING">
                  {amountScope === "CUSTOMER" ? "Total Sisa Tagihan" : "Sisa Tagihan"}
                </option>
                <option value="TOTAL">
                  {amountScope === "CUSTOMER" ? "Total Nominal Faktur" : "Total Faktur"}
                </option>
              </select>
            </div>

            {/* Kondisi Operator */}
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5">
              <span className="text-xs text-gray-500 font-medium shrink-0">Kondisi:</span>
              <select
                value={amountOperator}
                onChange={(e) => {
                  const nextOp = e.target.value as "GT" | "GTE" | "LT" | "LTE" | "RANGE";
                  setAmountOperator(nextOp);
                  if (nextOp !== "RANGE") setAmountMaxValue("");
                  setCurrentPage(1);
                }}
                className="w-full bg-transparent text-xs sm:text-sm font-medium text-gray-800 outline-none cursor-pointer"
              >
                <option value="GT">Lebih dari (&gt;)</option>
                <option value="GTE">Minimal (&ge;)</option>
                <option value="LT">Kurang dari (&lt;)</option>
                <option value="LTE">Maksimal (&le;)</option>
                <option value="RANGE">Rentang (Min – Max)</option>
              </select>
            </div>

            {/* Input Nominal Utama / Minimal */}
            <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5">
              <span className="text-xs text-gray-500 font-bold shrink-0">
                {amountOperator === "RANGE" ? "Min Rp" : "Rp"}
              </span>
              <input
                type="number"
                min="0"
                step="1000"
                placeholder={amountOperator === "RANGE" ? "Minimal..." : "Masukkan nominal..."}
                value={amountValue}
                onChange={(e) => {
                  setAmountValue(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full bg-transparent text-xs sm:text-sm font-mono tabular-nums text-gray-900 outline-none"
                title="Masukkan nominal tagihan dalam Rupiah"
              />
            </div>

            {/* Input Nominal Maksimal (jika mode Rentang) atau info pratinjau nominal */}
            {amountOperator === "RANGE" ? (
              <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5">
                <span className="text-xs text-gray-500 font-bold shrink-0">Max Rp</span>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="Maksimal..."
                  value={amountMaxValue}
                  onChange={(e) => {
                    setAmountMaxValue(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-transparent text-xs sm:text-sm font-mono tabular-nums text-gray-900 outline-none"
                  title="Masukkan batas maksimal nominal tagihan dalam Rupiah"
                />
              </div>
            ) : (
              <div className="flex items-center px-2.5 py-1.5 text-xs text-emerald-800/80 font-medium truncate">
                {!isNaN(parsedAmount)
                  ? `${
                      amountScope === "CUSTOMER"
                        ? amountTarget === "TOTAL"
                          ? "Total Faktur Konsumen"
                          : "Total Sisa Konsumen"
                        : amountTarget === "TOTAL"
                        ? "Total"
                        : "Sisa"
                    } ${
                      amountOperator === "GT"
                        ? ">"
                        : amountOperator === "GTE"
                        ? "≥"
                        : amountOperator === "LT"
                        ? "<"
                        : "≤"
                    } ${formatCurrency(parsedAmount)}`
                  : amountScope === "CUSTOMER"
                  ? "Menyaring total akumulasi tagihan per konsumen"
                  : "Kosongkan untuk semua nominal"}
              </div>
            )}
          </div>
        </div>
          </>
        )}

        {/* Filter Summary */}
        <div className="flex items-center justify-between text-xs text-gray-500 pt-1 flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-gray-700">
              Menampilkan {filteredInvoices.length} dari {invoices.length} faktur · {customerEntries.length} konsumen
            </span>
            {invoiceStartDate && invoiceEndDate && (
              <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-medium text-[11px]">
                Faktur: {safeFormatDate(invoiceStartDate, "dd/MM/yy")} - {safeFormatDate(invoiceEndDate, "dd/MM/yy")}
              </span>
            )}
            {invoiceStartDate && !invoiceEndDate && (
              <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-medium text-[11px]">
                Faktur &ge; {safeFormatDate(invoiceStartDate, "dd/MM/yy")}
              </span>
            )}
            {!invoiceStartDate && invoiceEndDate && (
              <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-medium text-[11px]">
                Faktur &le; {safeFormatDate(invoiceEndDate, "dd/MM/yy")}
              </span>
            )}
            {startDate && endDate && (
              <span className="bg-orange-100 text-orange-800 px-2 py-0.5 rounded-full font-medium text-[11px]">
                Jth Tempo: {safeFormatDate(startDate, "dd/MM/yy")} - {safeFormatDate(endDate, "dd/MM/yy")}
              </span>
            )}
            {(!isNaN(parsedAmount) || (amountOperator === "RANGE" && !isNaN(parsedMaxAmount))) && (
              <span className="text-emerald-800 font-semibold text-xs">
                ·{" "}
                {amountScope === "CUSTOMER"
                  ? amountTarget === "TOTAL"
                    ? "Total Faktur Konsumen"
                    : "Total Sisa Konsumen"
                  : amountTarget === "TOTAL"
                  ? "Total Faktur"
                  : "Sisa Tagihan"}{" "}
                {amountOperator === "RANGE"
                  ? `${!isNaN(parsedAmount) ? formatCurrency(parsedAmount) : "Rp 0"} – ${
                      !isNaN(parsedMaxAmount) ? formatCurrency(parsedMaxAmount) : "∞"
                    }`
                  : `${
                      amountOperator === "GT"
                        ? ">"
                        : amountOperator === "GTE"
                        ? "≥"
                        : amountOperator === "LT"
                        ? "<"
                        : "≤"
                    } ${formatCurrency(parsedAmount)}`}
              </span>
            )}
            {selectableInvoices.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors ml-1 shadow-2xs ${
                  bulkPayLocked
                    ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                    : "border-gray-300 bg-white hover:bg-gray-50 text-gray-700"
                }`}
                title={
                  bulkPayLocked
                    ? "Fitur Pelunasan Massal sedang dikunci"
                    : isAllFilteredSelected
                    ? "Batalkan pilihan semua faktur"
                    : "Pilih semua faktur yang belum lunas"
                }
              >
                {bulkPayLocked ? (
                  <>
                    <Lock size={13} className="text-amber-600" />
                    <span>Pilih Semua Faktur ({selectableInvoices.length})</span>
                  </>
                ) : isAllFilteredSelected ? (
                  <>
                    <CheckSquare size={13} className="text-blue-600" />
                    <span>Batal Pilih Semua</span>
                  </>
                ) : (
                  <>
                    <Square size={13} className="text-gray-400" />
                    <span>Pilih Semua Faktur ({selectableInvoices.length})</span>
                  </>
                )}
              </button>
            )}
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                title="Hapus semua centang"
              >
                <X size={13} />
                <span>Kosongkan Ceklis</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {selectedCount > 0 && (
              <span className="bg-red-600 text-white px-2.5 py-1 rounded-md font-bold text-xs shadow-xs">
                Total Sisa Ceklis: {formatCurrency(selectedTotalRemaining)} ({selectedCount} faktur)
              </span>
            )}
            {filteredInvoices.length > 0 && (
              <div className="text-gray-600 font-semibold hidden sm:block">
                Total Tagihan: {formatCurrency(filteredInvoices.reduce((acc, inv) => acc + inv.totalAmount, 0))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Prominent Selection Summary Card when items are checked */}
      {selectedCount > 0 && (
        <div className="bg-gradient-to-r from-red-50 via-amber-50 to-blue-50 border-2 border-red-200 rounded-xl p-4 shadow-sm animate-in fade-in duration-200">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <CheckSquare size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-bold text-gray-900 text-base">Faktur yang Diceklis ({selectedCount})</h4>
                  <span className="bg-red-600 text-white text-xs px-2.5 py-0.5 rounded-full font-semibold">
                    {selectedCount} faktur terpilih
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-0.5">
                  Perhitungan total akumulasi sisa tagihan yang harus dilunasi dari faktur yang sedang dicentang.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:gap-6 bg-white/95 backdrop-blur-xs px-4 py-2.5 rounded-xl border border-red-100 shadow-2xs">
              <div>
                <div className="text-[11px] font-bold text-red-700 uppercase tracking-wider">Total Sisa Tagihan (Ceklis)</div>
                <div className="text-base sm:text-xl font-black text-red-600">{formatCurrency(selectedTotalRemaining)}</div>
              </div>
              <div className="w-px h-8 bg-gray-200 hidden sm:block" />
              <div>
                <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Total Nominal Faktur</div>
                <div className="text-sm sm:text-base font-bold text-gray-700">{formatCurrency(selectedTotalNominal)}</div>
              </div>
              {selectedTotalPaid > 0 && (
                <>
                  <div className="w-px h-8 bg-gray-200 hidden sm:block" />
                  <div>
                    <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Sudah Terbayar</div>
                    <div className="text-sm sm:text-base font-bold text-emerald-600">{formatCurrency(selectedTotalPaid)}</div>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 self-end lg:self-center">
              <button
                onClick={handleBulkPayClick}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 active:scale-95 transition-all"
              >
                <Check size={16} />
                <span>Bayar Terpilih ({selectedCount})</span>
              </button>
              <button
                onClick={handleClearSelection}
                className="flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
                title="Hapus semua centang"
              >
                <X size={15} />
                <span>Batal</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {customerEntries.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-12 text-center text-gray-500">
            {isFiltered
              ? "Tidak ada faktur yang sesuai dengan kriteria filter yang dipilih."
              : "Tidak ada faktur yang belum lunas."}
          </div>
        ) : (
          paginatedGroups.map(([customerName, customerInvoices]) => {
            const groupTotal = customerInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
            const groupRemaining = customerInvoices.reduce(
              (sum, inv) => sum + Math.max(0, inv.totalAmount - inv.payments.reduce((s, p) => s + p.amount, 0)),
              0
            );
            const groupSelectedInvoices = customerInvoices.filter((inv) => selectedIds.has(inv.id));
            const groupSelectedNominal = groupSelectedInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
            const groupSelectedRemaining = groupSelectedInvoices.reduce(
              (sum, inv) => sum + Math.max(0, inv.totalAmount - inv.payments.reduce((s, p) => s + p.amount, 0)),
              0
            );

            return (
            <div key={customerName} className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-gray-50 px-4 py-3 border-b border-gray-200 gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-gray-800">{customerName}</h3>
                  {groupSelectedInvoices.length > 0 && (
                    <span className="bg-red-50 text-red-800 text-xs px-2.5 py-0.5 rounded-full font-bold border border-red-200">
                      ✓ {groupSelectedInvoices.length} diceklis: Sisa {formatCurrency(groupSelectedRemaining)}
                      {groupSelectedRemaining !== groupSelectedNominal && (
                        <span className="text-gray-500 ml-1 font-normal text-[11px]">(Nominal: {formatCurrency(groupSelectedNominal)})</span>
                      )}
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-gray-700">
                  Total Tagihan: {formatCurrency(groupTotal)} <span className="mx-2 text-gray-300">|</span> Sisa: <span className="text-blue-700">{formatCurrency(groupRemaining)}</span>
                </div>
              </div>
              {/* Mobile View: Cards */}
              <div className="block md:hidden divide-y divide-gray-100 p-3 space-y-3">
                {customerInvoices.map((inv) => {
                  const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
                  const remaining = Math.max(0, inv.totalAmount - totalPaid);
                  const diffDays = diffCalendarDays(inv.dueDate) ?? 0;
                  const isSelected = selectedIds.has(inv.id);

                  return (
                    <div
                      key={inv.id}
                      className={cn(
                        "rounded-xl border border-gray-200 bg-white p-3.5 shadow-2xs space-y-2.5 transition-colors",
                        isSelected && "border-blue-300 bg-blue-50/40"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <button
                            disabled={inv.status === "PAID"}
                            onClick={() => handleToggleSelect(inv.id)}
                            className={cn(
                              "p-1 text-gray-400 hover:text-blue-600 disabled:opacity-30 disabled:cursor-not-allowed",
                              isSelected && !bulkPayLocked && "text-blue-600",
                              bulkPayLocked && inv.status !== "PAID" && "text-amber-500 hover:text-amber-600"
                            )}
                            aria-label={`Pilih faktur ${inv.invoiceNumber}`}
                          >
                            {bulkPayLocked && inv.status !== "PAID" ? (
                              <Lock size={16} />
                            ) : isSelected ? (
                              <CheckSquare size={20} className="text-blue-600" />
                            ) : (
                              <Square size={20} />
                            )}
                          </button>
                          <div>
                            <span className="font-extrabold text-gray-900 text-sm block">{inv.invoiceNumber}</span>
                            <span className="text-[11px] text-gray-500">Tgl: {safeFormatDate(inv.date, "dd/MM/yyyy")}</span>
                          </div>
                        </div>

                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0",
                            diffDays < 0
                              ? "bg-red-100 text-red-700"
                              : diffDays <= 7
                              ? "bg-orange-100 text-orange-700"
                              : "bg-green-100 text-green-700"
                          )}
                        >
                          {diffDays < 0
                            ? `Lewat ${Math.abs(diffDays)} hr`
                            : `${diffDays} hr lagi`}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-gray-100">
                        <div>
                          <span className="text-gray-400 block text-[11px]">Total Tagihan:</span>
                          <span className="font-bold text-gray-700 text-xs sm:text-sm">
                            {formatCurrency(inv.totalAmount)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-gray-400 block text-[11px]">Sisa Tagihan:</span>
                          <span className="font-extrabold text-red-600 text-sm">
                            {formatCurrency(remaining)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                        <span className="text-emerald-700 font-medium">
                          Terbayar: {formatCurrency(totalPaid)}
                        </span>
                        <button
                          disabled={inv.status === "PAID"}
                          onClick={() => handleSinglePayClick(inv)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-2xs disabled:cursor-not-allowed disabled:opacity-50",
                            singlePayLocked && inv.status !== "PAID"
                              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                          )}
                        >
                          {singlePayLocked && inv.status !== "PAID" && <Lock size={12} className="text-amber-600" />}
                          Bayar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop/Tablet View: Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-max text-left text-sm">
                  <thead className="text-gray-500">
                    <tr>
                      <th className="px-4 py-3 font-medium w-12 text-center">
                        <button
                          onClick={() => {
                            if (bulkPayLocked) {
                              requestFeatureAccess(
                                "REPORT_BULK_PAY",
                                "Ceklis & Pelunasan Massal Banyak Faktur"
                              );
                              return;
                            }
                            const allIds = customerInvoices.filter(i => i.status !== "PAID").map(i => i.id);
                            const isAllSelected = allIds.length > 0 && allIds.every(id => selectedIds.has(id));
                            const newSet = new Set(selectedIds);
                            if (isAllSelected) {
                              allIds.forEach(id => newSet.delete(id));
                            } else {
                              allIds.forEach(id => newSet.add(id));
                            }
                            setSelectedIds(newSet);
                          }}
                          className={bulkPayLocked ? "text-amber-500 hover:text-amber-600" : "text-gray-400 hover:text-blue-600"}
                        >
                          {bulkPayLocked ? (
                            <Lock size={16} />
                          ) : customerInvoices.filter(i => i.status !== "PAID").length > 0 && customerInvoices.filter(i => i.status !== "PAID").every(i => selectedIds.has(i.id)) ? (
                            <CheckSquare size={18} className="text-blue-600" />
                          ) : (
                            <Square size={18} />
                          )}
                        </button>
                      </th>
                      <th className="px-4 py-3 font-medium">No. Faktur</th>
                      <th className="px-4 py-3 font-medium">Tgl Faktur</th>
                      <th className="px-4 py-3 font-medium">Jatuh Tempo</th>
                      <th className="px-4 py-3 font-medium">Umur Faktur</th>
                      <th className="px-4 py-3 font-medium text-right">Total Tagihan</th>
                      <th className="px-4 py-3 font-medium text-right">Sudah Dibayar</th>
                      <th className="px-4 py-3 font-medium text-right">Sisa Tagihan</th>
                      <th className="px-4 py-3 font-medium text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {customerInvoices.map((inv) => {
                      const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
                      const remaining = Math.max(0, inv.totalAmount - totalPaid);
                      const diffDays = diffCalendarDays(inv.dueDate) ?? 0;
                      const isSelected = selectedIds.has(inv.id);

                      return (
                        <tr key={inv.id} className={cn("hover:bg-gray-50", isSelected && "bg-blue-50/50")}>
                          <td className="px-4 py-3 text-center">
                            <button
                              disabled={inv.status === "PAID"}
                              onClick={() => handleToggleSelect(inv.id)}
                              className={cn(
                                "text-gray-400 hover:text-blue-600 disabled:opacity-30 disabled:cursor-not-allowed",
                                isSelected && !bulkPayLocked && "text-blue-600",
                                bulkPayLocked && inv.status !== "PAID" && "text-amber-500 hover:text-amber-600"
                              )}
                            >
                              {bulkPayLocked && inv.status !== "PAID" ? (
                                <Lock size={16} />
                              ) : isSelected ? (
                                <CheckSquare size={18} />
                              ) : (
                                <Square size={18} />
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-3 font-medium text-gray-900">{inv.invoiceNumber}</td>
                          <td className="px-4 py-3">{safeFormatDate(inv.date, "dd MMM yyyy", { locale: id })}</td>
                          <td className="px-4 py-3">{safeFormatDate(inv.dueDate, "dd MMM yyyy", { locale: id })}</td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2 py-1 text-xs font-semibold",
                                diffDays < 0
                                  ? "bg-red-100 text-red-700"
                                  : diffDays <= 7
                                  ? "bg-orange-100 text-orange-700"
                                  : "bg-green-100 text-green-700"
                              )}
                            >
                              {diffDays < 0
                                ? `Lewat ${Math.abs(diffDays)} hari`
                                : `${diffDays} hari lagi`}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-gray-900">
                            {formatCurrency(inv.totalAmount)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-green-600">
                            {formatCurrency(totalPaid)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-red-600">
                            {formatCurrency(remaining)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              disabled={inv.status === "PAID"}
                              onClick={() => handleSinglePayClick(inv)}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium shadow-sm disabled:cursor-not-allowed disabled:opacity-50",
                                singlePayLocked && inv.status !== "PAID"
                                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                              )}
                            >
                              {singlePayLocked && inv.status !== "PAID" && <Lock size={12} className="text-amber-600" />}
                              Bayar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
        )}
      </div>

      {/* Pagination Controls */}
      <Pagination
        currentPage={safeCurrentPage}
        totalItems={customerEntries.length}
        pageSize={pageSize}
        onPageChange={(page) => setCurrentPage(page)}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setCurrentPage(1);
        }}
        itemName="konsumen"
      />

      {/* Sticky Floating Bar when items are checked */}
      {selectedCount > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[95%] max-w-4xl bg-gray-900/95 backdrop-blur-md text-white rounded-2xl shadow-2xl border border-gray-700/80 p-3.5 sm:px-6 sm:py-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/30">
              <CheckSquare size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-300">Faktur Diceklis:</span>
                <span className="bg-blue-500/30 text-blue-300 text-xs px-2 py-0.5 rounded-full font-bold border border-blue-500/30">
                  {selectedCount} faktur
                </span>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 mt-0.5 flex-wrap">
                <span className="text-xs text-gray-200">
                  Total Sisa Tagihan: <span className="font-black text-amber-400 text-sm sm:text-lg">{formatCurrency(selectedTotalRemaining)}</span>
                </span>
                <span className="text-gray-500">|</span>
                <span className="text-xs text-gray-400">
                  Total Nominal: <span className="font-bold text-gray-300 text-xs sm:text-sm">{formatCurrency(selectedTotalNominal)}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              onClick={handleBulkPayClick}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md transition-all"
            >
              <Check size={16} />
              <span>Bayar Terpilih ({selectedCount})</span>
            </button>
            <button
              onClick={handleClearSelection}
              className="flex items-center gap-1 rounded-xl bg-gray-800 hover:bg-gray-700 active:scale-95 px-3 py-2 text-xs sm:text-sm font-medium text-gray-300 border border-gray-700 transition-all"
              title="Batalkan semua centang"
            >
              <X size={15} />
              <span>Batal</span>
            </button>
          </div>
        </div>
      )}

      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            pendingConfirm.onCancel?.();
            setPendingConfirm(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <h4 className="text-base font-bold text-gray-900">{pendingConfirm.title}</h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  pendingConfirm.onCancel?.();
                  setPendingConfirm(null);
                }}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                aria-label="Tutup dialog"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-gray-600 leading-relaxed">{pendingConfirm.message}</p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  pendingConfirm.onCancel?.();
                  setPendingConfirm(null);
                }}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  action();
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-bold text-white"
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
