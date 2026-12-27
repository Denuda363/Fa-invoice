import React, { useState, useMemo } from "react";
import { Customer, Invoice } from "../types";
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  X,
  Upload,
  FileDown,
  RefreshCcw,
  Search,
  BarChart2,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Filter,
  ArrowUpDown,
  RotateCcw,
  Layers,
  FileSpreadsheet,
  Lock,
} from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { CustomerAnalytics } from "./CustomerAnalytics";
import { formatCurrency } from "../utils";
import { Pagination } from "./Pagination";
import { useFeatureAccess } from "../hooks/useFeatureAccess";
import { FeatureLockedView } from "./AppLockScreen";
import {
  formatFileSize,
  logActivity,
  writeXlsxAndMeasure,
} from "../utils/activityLogger";

interface CustomersProps {
  customers: Customer[];
  invoices?: Invoice[];
  onAdd: (name: string, phone?: string, address?: string, exportSeparateSheet?: boolean) => void;
  onAddBulk?: (customers: Omit<Customer, "id">[]) => void;
  onUpdate: (id: string, name: string, phone?: string, address?: string, exportSeparateSheet?: boolean) => void;
  onDelete: (id: string) => void;
  onSyncFromInvoices?: () => number | void;
}

export function Customers({ customers, invoices = [], onAdd, onAddBulk, onUpdate, onDelete, onSyncFromInvoices }: CustomersProps) {
  const { isBlocked, getBlockReason, requestFeatureAccess } = useFeatureAccess();
  const addLocked = isBlocked("CUSTOMER_ADD");
  const editLocked = isBlocked("CUSTOMER_EDIT");
  const deleteLocked = isBlocked("CUSTOMER_DELETE");
  const importSyncLocked = isBlocked("CUSTOMER_IMPORT_SYNC");
  const analyticsLocked = isBlocked("CUSTOMER_ANALYTICS");

  const [activeTab, setActiveTab] = useState<"TABLE" | "ANALYTICS">("TABLE");
  const [analyticsCustomerId, setAnalyticsCustomerId] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "HAS_DEBT" | "PAID" | "SEPARATE_SHEET" | "SAME_SHEET">("ALL");
  const [sortBy, setSortBy] = useState<"NAME_ASC" | "NAME_DESC" | "DEBT_DESC" | "DEBT_ASC" | "PAYMENT_DESC">("NAME_ASC");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formData, setFormData] = useState({ name: "", phone: "", address: "", exportSeparateSheet: false });
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pendingDeleteCustomer, setPendingDeleteCustomer] = useState<Customer | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Compute total utang and pembayaran per customer
  const customerDebtStats = useMemo(() => {
    const map: Record<string, { totalTagihan: number; totalPembayaran: number; sisaUtang: number; invoiceCount: number }> = {};
    
    invoices.forEach((inv) => {
      const key = inv.customerName.toLowerCase().trim();
      if (!map[key]) {
        map[key] = { totalTagihan: 0, totalPembayaran: 0, sisaUtang: 0, invoiceCount: 0 };
      }
      map[key].totalTagihan += inv.totalAmount;
      const paid = inv.payments.reduce((s, p) => s + p.amount, 0);
      map[key].totalPembayaran += paid;
      map[key].invoiceCount += 1;
    });

    Object.values(map).forEach((item) => {
      item.sisaUtang = Math.max(0, item.totalTagihan - item.totalPembayaran);
    });

    return map;
  }, [invoices]);

  const openCustomerAnalytics = (customerId: string) => {
    if (analyticsLocked) {
      requestFeatureAccess("CUSTOMER_ANALYTICS", "Grafik & Tren Analitik Konsumen (MoM)");
      return;
    }
    setAnalyticsCustomerId(customerId);
    setActiveTab("ANALYTICS");
  };

  // Quick statistics counts for filter pills
  const counts = useMemo(() => {
    let hasDebt = 0;
    let paid = 0;
    let separateSheet = 0;

    customers.forEach((c) => {
      const stats = customerDebtStats[c.name.toLowerCase().trim()];
      if (stats && stats.sisaUtang > 0) {
        hasDebt++;
      } else {
        paid++;
      }
      if (c.exportSeparateSheet) {
        separateSheet++;
      }
    });

    return {
      all: customers.length,
      hasDebt,
      paid,
      separateSheet,
    };
  }, [customers, customerDebtStats]);

  // Combined Search and Filter Logic
  const filteredCustomers = useMemo(() => {
    let result = [...customers];

    // 1. Status Filter
    if (statusFilter === "HAS_DEBT") {
      result = result.filter((c) => {
        const stats = customerDebtStats[c.name.toLowerCase().trim()];
        return stats && stats.sisaUtang > 0;
      });
    } else if (statusFilter === "PAID") {
      result = result.filter((c) => {
        const stats = customerDebtStats[c.name.toLowerCase().trim()];
        return !stats || stats.sisaUtang === 0;
      });
    } else if (statusFilter === "SEPARATE_SHEET") {
      result = result.filter((c) => c.exportSeparateSheet === true);
    } else if (statusFilter === "SAME_SHEET") {
      result = result.filter((c) => !c.exportSeparateSheet);
    }

    // 2. Search Term Filter (Name, Phone, Address, keywords)
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter((c) => {
        const nameMatch = c.name.toLowerCase().includes(q);
        const phoneMatch = c.phone ? c.phone.toLowerCase().includes(q) : false;
        const addressMatch = c.address ? c.address.toLowerCase().includes(q) : false;

        // Also match keywords like "utang", "lunas", "sheet"
        const stats = customerDebtStats[c.name.toLowerCase().trim()];
        const hasDebt = stats && stats.sisaUtang > 0;
        const debtKeywordMatch = (q === "utang" || q === "belum lunas" || q === "menunggak") && hasDebt;
        const paidKeywordMatch = (q === "lunas" || q === "bebas utang") && !hasDebt;
        const sheetKeywordMatch = (q === "sheet" || q === "pisah") && c.exportSeparateSheet;

        return nameMatch || phoneMatch || addressMatch || debtKeywordMatch || paidKeywordMatch || sheetKeywordMatch;
      });
    }

    // 3. Sorting
    result.sort((a, b) => {
      const statsA = customerDebtStats[a.name.toLowerCase().trim()] || { sisaUtang: 0, totalPembayaran: 0 };
      const statsB = customerDebtStats[b.name.toLowerCase().trim()] || { sisaUtang: 0, totalPembayaran: 0 };

      if (sortBy === "NAME_ASC") {
        return a.name.localeCompare(b.name, "id");
      }
      if (sortBy === "NAME_DESC") {
        return b.name.localeCompare(a.name, "id");
      }
      if (sortBy === "DEBT_DESC") {
        return statsB.sisaUtang - statsA.sisaUtang;
      }
      if (sortBy === "DEBT_ASC") {
        return statsA.sisaUtang - statsB.sisaUtang;
      }
      if (sortBy === "PAYMENT_DESC") {
        return statsB.totalPembayaran - statsA.totalPembayaran;
      }
      return 0;
    });

    return result;
  }, [customers, statusFilter, searchTerm, sortBy, customerDebtStats]);

  const totalPages = pageSize > 0 ? Math.ceil(filteredCustomers.length / pageSize) : 1;
  const safeCurrentPage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));

  const paginatedCustomers =
    pageSize === 0
      ? filteredCustomers
      : filteredCustomers.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize);

  const isFilterActive = searchTerm.trim() !== "" || statusFilter !== "ALL" || sortBy !== "NAME_ASC";
  const resetFilters = () => {
    setSearchTerm("");
    setStatusFilter("ALL");
    setSortBy("NAME_ASC");
    setCurrentPage(1);
  };

  const openModal = (customer?: Customer) => {
    if (customer && editLocked) {
      requestFeatureAccess("CUSTOMER_EDIT", "Edit Konsumen & Pisah Sheet Excel");
      return;
    }
    if (!customer && addLocked) {
      requestFeatureAccess("CUSTOMER_ADD", "Tambah Konsumen Baru");
      return;
    }
    if (customer) {
      setEditingCustomer(customer);
      setFormData({
        name: customer.name,
        phone: customer.phone || "",
        address: customer.address || "",
        exportSeparateSheet: customer.exportSeparateSheet || false,
      });
    } else {
      setEditingCustomer(null);
      setFormData({ name: "", phone: "", address: "", exportSeparateSheet: false });
    }
    setIsModalOpen(true);
  };

  const handleDeleteCustomer = (customer: Customer) => {
    if (deleteLocked) {
      requestFeatureAccess("CUSTOMER_DELETE", "Hapus Data Konsumen");
      return;
    }
    setPendingDeleteCustomer(customer);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingCustomer(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    if (editingCustomer) {
      onUpdate(editingCustomer.id, formData.name, formData.phone, formData.address, formData.exportSeparateSheet);
    } else {
      onAdd(formData.name, formData.phone, formData.address, formData.exportSeparateSheet);
    }
    closeModal();
  };

  const downloadTemplate = () => {
    if (importSyncLocked) {
      requestFeatureAccess(
        "CUSTOMER_IMPORT_SYNC",
        "Impor Excel, Template & Sync Faktur Konsumen"
      );
      return;
    }
    const aoa = [
      ["NAMA KONSUMEN", "NO HP", "ALAMAT", "PISAH SHEET (TRUE/FALSE)"],
      ["CV Bintang Terang", "08123456789", "Jl. Raya Cikarang No 1", "TRUE"],
      ["Toko Makmur", "08198765432", "Pasar Induk", "FALSE"]
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Konsumen");
    const filename = "Template_Import_Konsumen.xlsx";
    const byteSize = writeXlsxAndMeasure(XLSX.write, wb, filename);

    void logActivity({
      category: "DATA",
      action: "DOWNLOAD_CUSTOMER_TEMPLATE",
      title: "Download Template Import Konsumen (.xlsx)",
      description: `Mengunduh template Excel ${filename} (${formatFileSize(
        byteSize
      )}, sheet "Template_Konsumen", 2 baris contoh).`,
      targetId: filename,
    });
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (importSyncLocked) {
      requestFeatureAccess(
        "CUSTOMER_IMPORT_SYNC",
        "Impor Excel, Template & Sync Faktur Konsumen"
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
        const sheetName = wb.SheetNames[0] || "Sheet1";
        const ws = wb.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json<any>(ws, { header: 1 });
        
        // Skip header
        const rows = jsonData.slice(1);
        const newCustomers: Omit<Customer, "id">[] = [];
        let skipped = 0;

        rows.forEach(row => {
          if (!row || row.length === 0) return;
          const name = (row[0] || "").toString().trim();
          if (!name) return; // name is required
          
          // Check if already exists in the current list
          const exists = customers.some(c => c.name.toLowerCase() === name.toLowerCase());
          if (exists) {
            skipped++;
            return;
          }

          const phone = (row[1] || "").toString().trim();
          const address = (row[2] || "").toString().trim();
          const exportSeparateStr = (row[3] || "").toString().trim().toUpperCase();
          const exportSeparateSheet = exportSeparateStr === "TRUE";

          newCustomers.push({
            name,
            phone,
            address,
            exportSeparateSheet
          });
        });

        if (newCustomers.length > 0) {
          if (onAddBulk) {
            onAddBulk(newCustomers);
            showNotice("success", `Berhasil mengimpor ${newCustomers.length} konsumen baru.${skipped > 0 ? ` (${skipped} konsumen dilewati karena nama sudah ada)` : ""}`);
          } else {
            // Fallback to adding one by one if onAddBulk is somehow not provided
            newCustomers.forEach(c => onAdd(c.name, c.phone, c.address, c.exportSeparateSheet));
            showNotice("success", `Berhasil mengimpor ${newCustomers.length} konsumen baru.${skipped > 0 ? ` (${skipped} konsumen dilewati karena nama sudah ada)` : ""}`);
          }
          void logActivity({
            category: "DATA",
            action: "UPLOAD_IMPORT_CUSTOMERS_EXCEL",
            title: `Upload Import Excel Konsumen (${newCustomers.length} Baru)`,
            description: `Mengunggah file ${file.name} (${formatFileSize(
              file.size
            )}, sheet "${sheetName}"). Berhasil mengimpor ${
              newCustomers.length
            } konsumen baru${skipped > 0 ? `, ${skipped} duplikat dilewati` : ""}.`,
            targetId: file.name,
          });
        } else {
          const reason = skipped > 0
            ? `Semua konsumen dalam file sudah ada di sistem (${skipped} dilewati).`
            : "Tidak ada data konsumen valid ditemukan.";
          showNotice("error", reason);
          void logActivity({
            category: "DATA",
            action: "UPLOAD_IMPORT_CUSTOMERS_ERROR",
            title: `Upload Excel Konsumen Tidak Memuat Data (${file.name})`,
            description: `File ${file.name} (${formatFileSize(
              file.size
            )}, sheet "${sheetName}"): ${reason}`,
            targetId: file.name,
          });
        }
      } catch (err) {
        console.error(err);
        showNotice("error", "Gagal membaca file Excel.");
        void logActivity({
          category: "DATA",
          action: "UPLOAD_IMPORT_CUSTOMERS_ERROR",
          title: `Upload Excel Konsumen Gagal Dibaca (${file.name})`,
          description: `Gagal membaca file ${file.name} (${formatFileSize(
            file.size
          )}): ${err instanceof Error ? err.message : "Format file tidak valid"}.`,
          targetId: file.name,
        });
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    };
    reader.readAsBinaryString(file);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Data Konsumen</h2>
          <p className="mt-1 text-sm text-gray-500">Kelola master data pelanggan, grafik pembayaran vs utang, serta tren MoM.</p>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex items-center bg-gray-100 p-1 rounded-xl text-xs sm:text-sm font-semibold self-start sm:self-auto shadow-2xs">
          <button
            onClick={() => {
              if (activeTab !== "TABLE") {
                setActiveTab("TABLE");
                void logActivity({
                  category: "CUSTOMER",
                  action: "CUSTOMER_TAB_OPENED",
                  title: "Membuka Tab Master Konsumen",
                  description: "Berpindah ke tampilan tabel daftar konsumen.",
                  targetId: "TABLE",
                });
              }
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all ${
              activeTab === "TABLE"
                ? "bg-white text-blue-600 shadow-xs"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            <Users size={16} />
            <span>Master Konsumen</span>
            <span className="text-[11px] bg-gray-200/80 text-gray-700 px-1.5 py-0.5 rounded-full font-bold">
              {customers.length}
            </span>
          </button>
          <button
            onClick={() => {
              if (activeTab !== "ANALYTICS") {
                setActiveTab("ANALYTICS");
                setAnalyticsCustomerId("ALL");
                void logActivity({
                  category: "CUSTOMER",
                  action: "CUSTOMER_TAB_OPENED",
                  title: "Membuka Tab Grafik & Tren Konsumen",
                  description: "Berpindah ke tampilan analisis grafik dan tren bulanan konsumen.",
                  targetId: "ANALYTICS",
                });
              }
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all ${
              activeTab === "ANALYTICS"
                ? "bg-white text-blue-600 shadow-xs"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            {analyticsLocked ? <Lock size={14} className="text-amber-500" /> : <BarChart2 size={16} />}
            <span>Grafik & Tren</span>
            <span className="text-[11px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full font-bold">
              MoM
            </span>
          </button>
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

      {/* RENDER VIEW: ANALYTICS */}
      {activeTab === "ANALYTICS" ? (
        analyticsLocked ? (
          <FeatureLockedView
            featureName="Grafik & Tren Analitik Konsumen (MoM)"
            reason={getBlockReason("CUSTOMER_ANALYTICS") || "license"}
          />
        ) : (
          <CustomerAnalytics
            customers={customers}
            invoices={invoices}
            initialCustomerId={analyticsCustomerId}
            onBackToTable={() => setActiveTab("TABLE")}
          />
        )
      ) : (
        /* RENDER VIEW: TABLE & MANAGEMENT */
        <>
          {/* SEARCH, FILTER, SORT & ACTIONS TOOLBAR */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs space-y-3.5">
            {/* Top Toolbar Row */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Search & Select Filters */}
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                {/* Search Input with Clear Button */}
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Cari konsumen (nama, telepon, alamat, status)..."
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full pl-9 pr-8 py-2 bg-gray-50 hover:bg-gray-100/70 focus:bg-white border border-gray-300 rounded-xl text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => {
                        setSearchTerm("");
                        setCurrentPage(1);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-200"
                      title="Hapus pencarian"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Filter Dropdown */}
                <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-300 rounded-xl px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-blue-500">
                  <Filter size={15} className="text-gray-500 shrink-0" />
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as any);
                      setCurrentPage(1);
                    }}
                    className="bg-transparent text-xs sm:text-sm font-semibold text-gray-700 outline-none cursor-pointer pr-1"
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="HAS_DEBT">Ada Utang (Belum Lunas)</option>
                    <option value="PAID">Lunas (Bebas Utang)</option>
                    <option value="SEPARATE_SHEET">Pisah Sheet Excel</option>
                    <option value="SAME_SHEET">Gabung Sheet Excel</option>
                  </select>
                </div>

                {/* Sort Dropdown */}
                <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-300 rounded-xl px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-blue-500">
                  <ArrowUpDown size={15} className="text-gray-500 shrink-0" />
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as any);
                      setCurrentPage(1);
                    }}
                    className="bg-transparent text-xs sm:text-sm font-semibold text-gray-700 outline-none cursor-pointer pr-1"
                  >
                    <option value="NAME_ASC">Nama (A - Z)</option>
                    <option value="NAME_DESC">Nama (Z - A)</option>
                    <option value="DEBT_DESC">Sisa Utang Terbesar</option>
                    <option value="DEBT_ASC">Sisa Utang Terkecil</option>
                    <option value="PAYMENT_DESC">Pembayaran Terbanyak</option>
                  </select>
                </div>

                {/* Reset Filter Button if active */}
                {isFilterActive && (
                  <button
                    onClick={resetFilters}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 hover:text-gray-900 rounded-xl transition-colors"
                    title="Reset semua filter dan pencarian"
                  >
                    <RotateCcw size={13} />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              {/* Action Buttons: Template, Import, Sync, Tambah */}
              <div className="flex gap-2 flex-wrap items-center">
                <button
                  onClick={downloadTemplate}
                  className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs sm:text-sm font-semibold transition-colors shadow-2xs ${
                    importSyncLocked
                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "border-emerald-600/70 bg-white text-emerald-700 hover:bg-emerald-50"
                  }`}
                >
                  {importSyncLocked ? <Lock size={15} className="text-amber-600" /> : <FileDown size={16} />}
                  <span>Template</span>
                </button>
                <div>
                  {!importSyncLocked && (
                    <input
                      type="file"
                      accept=".xlsx, .xls"
                      ref={fileInputRef}
                      onChange={handleImportExcel}
                      className="hidden"
                    />
                  )}
                  <button
                    onClick={() => {
                      if (importSyncLocked) {
                        requestFeatureAccess(
                          "CUSTOMER_IMPORT_SYNC",
                          "Impor Excel, Template & Sync Faktur Konsumen"
                        );
                        return;
                      }
                      fileInputRef.current?.click();
                    }}
                    className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors shadow-2xs ${
                      importSyncLocked
                        ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        : "bg-emerald-600 text-white hover:bg-emerald-700"
                    }`}
                  >
                    {importSyncLocked ? <Lock size={15} className="text-amber-600" /> : <Upload size={16} />}
                    <span>Import</span>
                  </button>
                </div>
                {onSyncFromInvoices && (
                  <button
                      onClick={() => {
                      if (importSyncLocked) {
                        requestFeatureAccess(
                          "CUSTOMER_IMPORT_SYNC",
                          "Impor Excel, Template & Sync Faktur Konsumen"
                        );
                        return;
                      }
                      const added = onSyncFromInvoices();
                      if (typeof added === "number") {
                        showNotice(
                          "success",
                          added > 0
                            ? `Berhasil menambahkan ${added} konsumen baru dari data faktur.`
                            : "Semua konsumen dari faktur sudah terdaftar."
                        );
                      }
                    }}
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs sm:text-sm font-semibold transition-colors shadow-2xs ${
                      importSyncLocked
                        ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        : "border-blue-600/70 bg-white text-blue-700 hover:bg-blue-50"
                    }`}
                  >
                    {importSyncLocked ? <Lock size={15} className="text-amber-600" /> : <RefreshCcw size={16} />}
                    <span>Sync Faktur</span>
                  </button>
                )}
                <button
                  onClick={() => openModal()}
                  className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors shadow-2xs ${
                    addLocked
                      ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "bg-blue-600 text-white hover:bg-blue-700"
                  }`}
                >
                  {addLocked ? <Lock size={15} className="text-amber-600" /> : <Plus size={16} />}
                  <span>Tambah Konsumen</span>
                </button>
              </div>
            </div>

            {/* Quick Filter Pill Buttons Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-gray-500 mr-1 flex items-center gap-1">
                  <Filter size={12} /> Filter Cepat:
                </span>
                <button
                  onClick={() => {
                    setStatusFilter("ALL");
                    setCurrentPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === "ALL"
                      ? "bg-blue-600 text-white shadow-2xs"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  <span>Semua</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === "ALL" ? "bg-white/20 text-white" : "bg-gray-200 text-gray-700"
                  }`}>
                    {counts.all}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setStatusFilter("HAS_DEBT");
                    setCurrentPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === "HAS_DEBT"
                      ? "bg-rose-600 text-white shadow-2xs"
                      : "bg-rose-50 text-rose-700 border border-rose-200/60 hover:bg-rose-100"
                  }`}
                >
                  <AlertCircle size={12} />
                  <span>Ada Utang</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === "HAS_DEBT" ? "bg-white/20 text-white" : "bg-rose-200 text-rose-800"
                  }`}>
                    {counts.hasDebt}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setStatusFilter("PAID");
                    setCurrentPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === "PAID"
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "bg-emerald-50 text-emerald-700 border border-emerald-200/60 hover:bg-emerald-100"
                  }`}
                >
                  <CheckCircle2 size={12} />
                  <span>Lunas</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === "PAID" ? "bg-white/20 text-white" : "bg-emerald-200 text-emerald-800"
                  }`}>
                    {counts.paid}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setStatusFilter("SEPARATE_SHEET");
                    setCurrentPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === "SEPARATE_SHEET"
                      ? "bg-purple-600 text-white shadow-2xs"
                      : "bg-purple-50 text-purple-700 border border-purple-200/60 hover:bg-purple-100"
                  }`}
                >
                  <Layers size={12} />
                  <span>Pisah Sheet Excel</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === "SEPARATE_SHEET" ? "bg-white/20 text-white" : "bg-purple-200 text-purple-800"
                  }`}>
                    {counts.separateSheet}
                  </span>
                </button>
              </div>

              {/* Status Text & Result Info */}
              <div className="text-xs text-gray-500 font-medium">
                Menampilkan <strong className="text-gray-900">{filteredCustomers.length}</strong> dari <strong className="text-gray-900">{customers.length}</strong> konsumen
                {isFilterActive && (
                  <span className="ml-1 text-blue-600 font-semibold">(Filter Aktif)</span>
                )}
              </div>
            </div>
          </div>

          {/* Mobile View: Cards */}
          <div className="space-y-3 block md:hidden">
            {filteredCustomers.length === 0 ? (
              <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
                <Users size={36} className="text-gray-300 mx-auto mb-2" />
                <p className="font-semibold text-gray-700 text-sm">
                  {customers.length === 0 ? "Belum ada data konsumen." : "Tidak ditemukan konsumen yang cocok."}
                </p>
                {isFilterActive && (
                  <button
                    onClick={resetFilters}
                    className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg"
                  >
                    <RotateCcw size={13} /> Reset Filter
                  </button>
                )}
              </div>
            ) : (
              paginatedCustomers.map((c) => {
                const stats = customerDebtStats[c.name.toLowerCase().trim()] || {
                  sisaUtang: 0,
                  totalPembayaran: 0,
                  totalTagihan: 0,
                };

                return (
                  <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-2xs space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-gray-900 text-base">{c.name}</h4>
                        {c.exportSeparateSheet && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded mt-1">
                            <Layers size={10} /> Pisah Sheet Excel
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => openCustomerAnalytics(c.id)}
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                          analyticsLocked
                            ? "text-amber-700 bg-amber-50 hover:bg-amber-100"
                            : "text-blue-700 bg-blue-50 hover:bg-blue-100"
                        }`}
                        title={analyticsLocked ? "Fitur Grafik & Tren terkunci" : "Lihat Grafik"}
                      >
                        {analyticsLocked ? <Lock size={13} /> : <BarChart2 size={14} />}
                        <span>Grafik</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-gray-100">
                      <div>
                        <span className="text-gray-400 block text-[11px]">Sisa Utang:</span>
                        {stats.sisaUtang > 0 ? (
                          <span className="font-bold text-rose-600 text-sm">
                            {formatCurrency(stats.sisaUtang)}
                          </span>
                        ) : (
                          <span className="text-gray-400 font-medium">Rp 0 (Lunas)</span>
                        )}
                      </div>
                      <div>
                        <span className="text-gray-400 block text-[11px]">Total Bayar:</span>
                        <span className="font-bold text-emerald-700 text-sm">
                          {formatCurrency(stats.totalPembayaran)}
                        </span>
                      </div>
                    </div>

                    {(c.phone || c.address) && (
                      <div className="text-xs text-gray-600 bg-gray-50/80 p-2.5 rounded-lg space-y-1">
                        {c.phone && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-gray-400">Telp:</span>
                            <a href={`tel:${c.phone}`} className="text-blue-600 font-medium hover:underline">
                              {c.phone}
                            </a>
                          </div>
                        )}
                        {c.address && (
                          <div className="flex items-start gap-1.5">
                            <span className="text-gray-400 shrink-0">Alamat:</span>
                            <span className="line-clamp-2">{c.address}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                      <button
                        onClick={() => openModal(c)}
                        className={`flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          editLocked
                            ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                            : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {editLocked ? <Lock size={13} /> : <Edit2 size={13} />} Edit
                      </button>
                      <button
                        onClick={() => handleDeleteCustomer(c)}
                        className={`flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          deleteLocked
                            ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                            : "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                        }`}
                      >
                        {deleteLocked ? <Lock size={13} /> : <Trash2 size={13} />} Hapus
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop/Tablet View: Table */}
          <div className="hidden md:block overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-left text-sm">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Nama Konsumen</th>
                    <th className="px-4 py-3 font-medium">Nomor Telepon</th>
                    <th className="px-4 py-3 font-medium">Sisa Utang</th>
                    <th className="px-4 py-3 font-medium">Total Pembayaran</th>
                    <th className="px-4 py-3 font-medium">Alamat</th>
                    <th className="px-4 py-3 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <Users size={44} className="text-gray-300" />
                          <p className="font-semibold text-gray-700 text-base">
                            {customers.length === 0
                              ? "Belum ada data konsumen."
                              : "Tidak ditemukan konsumen yang cocok."}
                          </p>
                          {isFilterActive && (
                            <p className="text-xs text-gray-400 max-w-sm">
                              Coba ubah kata kunci pencarian atau reset filter untuk menampilkan data konsumen lainnya.
                            </p>
                          )}
                          {isFilterActive && (
                            <button
                              onClick={resetFilters}
                              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                            >
                              <RotateCcw size={13} />
                              <span>Reset Pencarian & Filter</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedCustomers.map((c) => {
                      const stats = customerDebtStats[c.name.toLowerCase().trim()] || {
                        sisaUtang: 0,
                        totalPembayaran: 0,
                        totalTagihan: 0,
                      };

                      return (
                        <tr key={c.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-gray-900">{c.name}</span>
                              {c.exportSeparateSheet && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200/70 px-1.5 py-0.5 rounded"
                                  title="Konsumen ini otomatis dibuatkan sheet terpisah saat export Excel"
                                >
                                  <Layers size={10} />
                                  Pisah Sheet
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4 text-gray-600">{c.phone || "-"}</td>
                          <td className="px-4 py-4">
                            {stats.sisaUtang > 0 ? (
                              <span className="inline-flex items-center gap-1 font-bold text-rose-600 bg-rose-50 border border-rose-200/60 px-2 py-0.5 rounded-md text-xs">
                                <AlertCircle size={12} />
                                {formatCurrency(stats.sisaUtang)}
                              </span>
                            ) : (
                              <span className="text-gray-400 text-xs font-semibold">Rp 0 (Lunas)</span>
                            )}
                          </td>
                          <td className="px-4 py-4">
                            <span className="font-semibold text-emerald-700 text-xs">
                              {formatCurrency(stats.totalPembayaran)}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-xs text-gray-500 max-w-xs truncate">{c.address || "-"}</td>
                          <td className="px-4 py-4 text-right">
                            <div className="flex justify-end items-center gap-1.5">
                              <button
                                onClick={() => openCustomerAnalytics(c.id)}
                                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                  analyticsLocked
                                    ? "text-amber-700 bg-amber-50 hover:bg-amber-100"
                                    : "text-blue-700 bg-blue-50 hover:bg-blue-100"
                                }`}
                                title={
                                  analyticsLocked
                                    ? "Fitur Grafik & Tren terkunci"
                                    : "Lihat Grafik Perbandingan Pembayaran vs Utang & Tren Bulan ke Bulan"
                                }
                              >
                                {analyticsLocked ? <Lock size={13} /> : <BarChart2 size={14} />}
                                <span>Grafik & Tren</span>
                              </button>
                              <button
                                onClick={() => openModal(c)}
                                className={`rounded p-1.5 transition-colors ${
                                  editLocked
                                    ? "text-amber-600 hover:bg-amber-50"
                                    : "text-gray-500 hover:bg-gray-100 hover:text-blue-600"
                                }`}
                                title={editLocked ? "Fitur Edit Konsumen terkunci" : "Edit"}
                              >
                                {editLocked ? <Lock size={15} /> : <Edit2 size={16} />}
                              </button>
                              <button
                                onClick={() => handleDeleteCustomer(c)}
                                className={`rounded p-1.5 transition-colors ${
                                  deleteLocked
                                    ? "text-amber-600 hover:bg-amber-50"
                                    : "text-gray-500 hover:bg-gray-100 hover:text-red-600"
                                }`}
                                title={deleteLocked ? "Fitur Hapus Konsumen terkunci" : "Hapus"}
                              >
                                {deleteLocked ? <Lock size={15} /> : <Trash2 size={16} />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="mt-4">
              <Pagination
                currentPage={safeCurrentPage}
                totalItems={filteredCustomers.length}
                pageSize={pageSize}
                onPageChange={(page) => setCurrentPage(page)}
                onPageSizeChange={(newSize) => {
                  setPageSize(newSize);
                  setCurrentPage(1);
                }}
                itemName="konsumen"
              />
            </div>
          </div>
        </>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-4 sm:p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-800">
                {editingCustomer ? "Edit Konsumen" : "Tambah Konsumen"}
              </h2>
              <button onClick={closeModal} className="rounded-full p-2 text-gray-500 hover:bg-gray-100">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Nama Konsumen *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Nomor Telepon</label>
                <input
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Alamat</label>
                <textarea
                  rows={3}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="exportSeparateSheet"
                  checked={formData.exportSeparateSheet}
                  onChange={(e) => setFormData({ ...formData, exportSeparateSheet: e.target.checked })}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="exportSeparateSheet" className="text-sm font-medium text-gray-700">
                  Rekap di sheet terpisah saat export laporan
                </label>
              </div>

              <div className="mt-6 flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pendingDeleteCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingDeleteCustomer(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 size={20} />
                </div>
                <h4 className="text-base font-bold text-gray-900">Hapus Data Konsumen</h4>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteCustomer(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                aria-label="Tutup dialog"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-gray-600 leading-relaxed">
              Apakah Anda yakin ingin menghapus konsumen{" "}
              <strong className="text-gray-900">{pendingDeleteCustomer.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteCustomer(null)}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const idToDelete = pendingDeleteCustomer.id;
                  setPendingDeleteCustomer(null);
                  onDelete(idToDelete);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-bold text-white"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
