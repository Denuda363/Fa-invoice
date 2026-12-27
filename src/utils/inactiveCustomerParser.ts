import * as XLSX from "xlsx-js-style";
import { v4 as uuidv4 } from "uuid";
import {
  Customer,
  CustomerFollowUpRecord,
  CustomerFollowUpStatus,
  CustomerPurchaseInvoiceSummary,
  CustomerPurchaseProductStat,
  CustomerPurchaseSummary,
  InactiveCustomerDataset,
  PurchaseReportUploadLog,
} from "../types";
import {
  diffCalendarDays,
  getTodayLocalISO,
  normalizeExcelDateToISO,
  parseLocalDate,
  safeFormatDate,
} from "../utils";
import { id as idLocale } from "date-fns/locale";
import { writeXlsxAndMeasure } from "./activityLogger";

export const FOLLOW_UP_STATUS_LABELS: Record<CustomerFollowUpStatus, string> = {
  NONE: "Belum Dihubungi",
  CONTACTED: "Sudah Dihubungi",
  WAITING_REPLY: "Menunggu Balasan",
  PROMISED_ORDER: "Akan Order Kembali",
  LOST: "Tidak Aktif Permanen",
};

export function normalizeCustomerKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isWalkInCustomerName(name: string): boolean {
  const key = normalizeCustomerKey(name);
  return (
    key === "masyarakat biasa" ||
    key === "umum" ||
    key === "pelanggan umum" ||
    key === "konsumen umum" ||
    key === "walk in" ||
    key === "walk-in" ||
    key === "cash" ||
    key === "tunai" ||
    key === "guest"
  );
}

function parseLocalizedNumber(raw: unknown): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;
  let str = String(raw).trim();
  if (!str) return 0;
  // Strip currency label and whitespace
  str = str.replace(/rp\.?/gi, "").replace(/\s+/g, "");
  // Handle Indonesian vs US thousand/decimal separators safely
  const hasComma = str.includes(",");
  const hasDot = str.includes(".");
  if (hasComma && hasDot) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      // e.g. 12.500,50 -> 12500.50
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      // e.g. 12,500.50 -> 12500.50
      str = str.replace(/,/g, "");
    }
  } else if (hasComma) {
    // e.g. 12,000 or 12,5
    const parts = str.split(",");
    if (parts.length > 2 || parts[1].length === 3) {
      str = str.replace(/,/g, "");
    } else {
      str = str.replace(",", ".");
    }
  } else if (hasDot) {
    const parts = str.split(".");
    if (parts.length > 2 || parts[1].length === 3) {
      str = str.replace(/\./g, "");
    }
  }
  str = str.replace(/[^0-9.-]/g, "");
  const num = Number(str);
  return Number.isFinite(num) ? num : 0;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_.:()/-]+/g, " ")
    .replace(/\s+/g, " ");
}

interface DetectedColumns {
  headerRowIndex: number;
  dateIdx: number;
  monthIdx: number;
  invoiceIdx: number;
  customerIdx: number;
  productCodeIdx: number;
  productNameIdx: number;
  unitIdx: number;
  qtyIdx: number;
  amountIdx: number;
}

function findColumnIndex(headers: string[], candidates: string[], exactFirst = true): number {
  if (exactFirst) {
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h === c);
      if (idx !== -1) return idx;
    }
  }
  for (const c of candidates) {
    const idx = headers.findIndex((h) => h.includes(c));
    if (idx !== -1) return idx;
  }
  return -1;
}

function detectColumnsInRows(rows: unknown[][]): DetectedColumns | null {
  const maxScan = Math.min(rows.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const headers = row.map(normalizeHeader);

    const dateIdx = findColumnIndex(headers, [
      "tanggal transaksi",
      "tgl transaksi",
      "tanggal order",
      "tgl order",
      "tanggal faktur",
      "tgl faktur",
      "tanggal",
      "tgl",
      "order date",
      "transaction date",
      "date",
    ]);
    const customerIdx = findColumnIndex(headers, [
      "customer",
      "nama customer",
      "konsumen",
      "nama konsumen",
      "pelanggan",
      "nama pelanggan",
      "nama toko",
      "buyer",
      "client",
    ]);

    if (dateIdx !== -1 && customerIdx !== -1) {
      const monthIdx = findColumnIndex(headers, ["bulan", "month", "periode"]);
      const invoiceIdx = findColumnIndex(headers, [
        "no invoice",
        "nomor invoice",
        "invoice",
        "no faktur",
        "nomor faktur",
        "faktur",
        "no transaksi",
        "id transaksi",
      ]);
      const productCodeIdx = findColumnIndex(headers, [
        "kode produk",
        "kode barang",
        "sku",
        "kode",
      ]);
      const productNameIdx = findColumnIndex(headers, [
        "produk",
        "nama produk",
        "nama barang",
        "barang",
        "item",
      ]);
      const unitIdx = findColumnIndex(headers, ["satuan", "unit", "uom"]);
      const qtyIdx = findColumnIndex(headers, ["qty", "jumlah", "quantity", "total qty"]);
      const amountIdx = findColumnIndex(headers, [
        "nominal rp",
        "nominal",
        "total belanja",
        "total rp",
        "subtotal",
        "grand total",
        "total",
        "nilai",
        "amount",
        "harga",
      ]);

      return {
        headerRowIndex: r,
        dateIdx,
        monthIdx,
        invoiceIdx,
        customerIdx,
        productCodeIdx,
        productNameIdx,
        unitIdx,
        qtyIdx,
        amountIdx,
      };
    }
  }
  return null;
}

function finalizeCustomerSummary(
  key: string,
  preferredName: string,
  invoicesMap: Map<string, CustomerPurchaseInvoiceSummary>,
  productStatsMap?: Map<string, CustomerPurchaseProductStat>
): CustomerPurchaseSummary {
  const invoices = Array.from(invoicesMap.values()).sort((a, b) =>
    b.date.localeCompare(a.date) || b.invoiceNumber.localeCompare(a.invoiceNumber)
  );

  let firstOrderDate = invoices[0]?.date || "";
  let lastOrderDate = invoices[0]?.date || "";
  let totalItems = 0;
  let totalQty = 0;
  let totalAmount = 0;
  const monthlyTotals: Record<string, { orders: number; amount: number }> = {};
  const uniqueDatesSet = new Set<string>();

  for (const inv of invoices) {
    if (!firstOrderDate || inv.date < firstOrderDate) firstOrderDate = inv.date;
    if (!lastOrderDate || inv.date > lastOrderDate) lastOrderDate = inv.date;
    totalItems += inv.itemCount;
    totalQty += inv.qty;
    totalAmount += inv.amount;
    uniqueDatesSet.add(inv.date);

    const monthKey = inv.month || inv.date.slice(0, 7);
    if (!monthlyTotals[monthKey]) {
      monthlyTotals[monthKey] = { orders: 0, amount: 0 };
    }
    monthlyTotals[monthKey].orders += 1;
    monthlyTotals[monthKey].amount += inv.amount;
  }

  // Average days between distinct order dates
  const sortedDates = Array.from(uniqueDatesSet).sort();
  let avgOrderIntervalDays: number | null = null;
  if (sortedDates.length >= 2) {
    const first = parseLocalDate(sortedDates[0]);
    const last = parseLocalDate(sortedDates[sortedDates.length - 1]);
    if (first && last) {
      const spanDays = Math.round(
        (Date.UTC(last.getFullYear(), last.getMonth(), last.getDate()) -
          Date.UTC(first.getFullYear(), first.getMonth(), first.getDate())) /
          86400000
      );
      if (spanDays >= 0) {
        avgOrderIntervalDays = Math.max(1, Math.round(spanDays / (sortedDates.length - 1)));
      }
    }
  }

  const topProducts = productStatsMap
    ? Array.from(productStatsMap.values())
        .sort((a, b) => b.amount - a.amount || b.qty - a.qty)
        .slice(0, 12)
    : [];

  return {
    key,
    name: preferredName,
    firstOrderDate,
    lastOrderDate,
    totalInvoices: invoices.length,
    totalItems,
    totalQty,
    totalAmount,
    avgOrderValue: invoices.length > 0 ? Math.round(totalAmount / invoices.length) : 0,
    avgOrderIntervalDays,
    monthlyTotals,
    topProducts,
    invoices,
  };
}

function buildDatasetMetadata(
  customers: CustomerPurchaseSummary[],
  uploads: PurchaseReportUploadLog[]
): InactiveCustomerDataset {
  let minDate = "";
  let maxDate = "";
  let totalRows = 0;
  let totalInvoices = 0;
  let totalAmount = 0;

  for (const c of customers) {
    if (c.firstOrderDate && (!minDate || c.firstOrderDate < minDate)) {
      minDate = c.firstOrderDate;
    }
    if (c.lastOrderDate && (!maxDate || c.lastOrderDate > maxDate)) {
      maxDate = c.lastOrderDate;
    }
    totalRows += c.totalItems;
    totalInvoices += c.totalInvoices;
    totalAmount += c.totalAmount;
  }

  customers.sort((a, b) => a.lastOrderDate.localeCompare(b.lastOrderDate));

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    minDate,
    maxDate,
    totalRows,
    totalInvoices,
    totalAmount,
    uploads,
    customers,
  };
}

export interface ParsedPurchaseReportResult {
  dataset: InactiveCustomerDataset;
  uploadLog: PurchaseReportUploadLog;
  skippedRows: number;
  sheetName: string;
  detectedColumns: string[];
}

export async function parseCustomerPurchaseExcel(
  file: File,
  mode: "replace" | "merge",
  existingDataset: InactiveCustomerDataset | null
): Promise<ParsedPurchaseReportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error("File Excel tidak memiliki sheet yang dapat dibaca.");
  }

  // Prefer "Data Source" sheet (matching customer-purchase-report format), otherwise scan sheets
  const orderedSheets = [
    ...workbook.SheetNames.filter((n) => n.trim().toLowerCase() === "data source"),
    ...workbook.SheetNames.filter((n) => n.trim().toLowerCase() !== "data source"),
  ];

  let chosenSheet = "";
  let chosenRows: unknown[][] = [];
  let cols: DetectedColumns | null = null;

  for (const sheetName of orderedSheets) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
    });
    const detected = detectColumnsInRows(rows);
    if (detected) {
      chosenSheet = sheetName;
      chosenRows = rows;
      cols = detected;
      break;
    }
  }

  if (!cols || !chosenSheet) {
    throw new Error(
      "Format kolom tidak dikenali. Pastikan file memiliki minimal kolom 'Tanggal Transaksi' dan 'Customer' (atau 'Konsumen') seperti pada sheet Data Source."
    );
  }

  const headerRow = (chosenRows[cols.headerRowIndex] || []).map((v) =>
    String(v ?? "").trim()
  );
  const detectedColumns = [
    headerRow[cols.dateIdx],
    headerRow[cols.customerIdx],
    cols.invoiceIdx !== -1 ? headerRow[cols.invoiceIdx] : "",
    cols.productNameIdx !== -1 ? headerRow[cols.productNameIdx] : "",
    cols.qtyIdx !== -1 ? headerRow[cols.qtyIdx] : "",
    cols.amountIdx !== -1 ? headerRow[cols.amountIdx] : "",
  ].filter(Boolean);

  interface CustomerAccumulator {
    nameCounts: Map<string, number>;
    invoices: Map<string, CustomerPurchaseInvoiceSummary>;
    products: Map<string, CustomerPurchaseProductStat>;
  }

  const customerMap = new Map<string, CustomerAccumulator>();

  let parsedRowCount = 0;
  let skippedRows = 0;
  let fileMinDate = "";
  let fileMaxDate = "";
  const fileInvoiceSet = new Set<string>();

  for (let r = cols.headerRowIndex + 1; r < chosenRows.length; r++) {
    const row = chosenRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    const rawCustomer = String(row[cols.customerIdx] ?? "").trim();
    const rawDate = row[cols.dateIdx];
    const dateIso = normalizeExcelDateToISO(rawDate, "");

    if (!rawCustomer || !dateIso) {
      // Skip completely empty or footer/total summary lines cleanly
      const hasAny = row.some((cell) => String(cell ?? "").trim() !== "");
      if (hasAny) skippedRows++;
      continue;
    }

    const customerKey = normalizeCustomerKey(rawCustomer);
    // Ignore obvious total rows
    if (customerKey === "total" || customerKey === "grand total" || customerKey === "jumlah") {
      skippedRows++;
      continue;
    }

    const monthRaw =
      cols.monthIdx !== -1 ? String(row[cols.monthIdx] ?? "").trim() : "";
    const monthIso = /^\d{4}-\d{2}$/.test(monthRaw) ? monthRaw : dateIso.slice(0, 7);

    const invoiceRaw =
      cols.invoiceIdx !== -1 ? String(row[cols.invoiceIdx] ?? "").trim() : "";
    const invoiceNumber = invoiceRaw || `ORD-${dateIso}`;
    const invoiceKey = invoiceRaw
      ? `${customerKey}::${invoiceRaw.toLowerCase()}`
      : `${customerKey}::${dateIso}`;

    const productCode =
      cols.productCodeIdx !== -1 ? String(row[cols.productCodeIdx] ?? "").trim() : "";
    const productName =
      cols.productNameIdx !== -1 ? String(row[cols.productNameIdx] ?? "").trim() : "";
    const unit = cols.unitIdx !== -1 ? String(row[cols.unitIdx] ?? "").trim() : "";
    const qty = cols.qtyIdx !== -1 ? parseLocalizedNumber(row[cols.qtyIdx]) : 1;
    const amount = cols.amountIdx !== -1 ? parseLocalizedNumber(row[cols.amountIdx]) : 0;

    let acc = customerMap.get(customerKey);
    if (!acc) {
      acc = {
        nameCounts: new Map(),
        invoices: new Map(),
        products: new Map(),
      };
      customerMap.set(customerKey, acc);
    }

    acc.nameCounts.set(rawCustomer, (acc.nameCounts.get(rawCustomer) || 0) + 1);

    let inv = acc.invoices.get(invoiceKey);
    if (!inv) {
      inv = {
        invoiceKey,
        invoiceNumber,
        date: dateIso,
        month: monthIso,
        itemCount: 0,
        qty: 0,
        amount: 0,
      };
      acc.invoices.set(invoiceKey, inv);
    }
    inv.itemCount += 1;
    inv.qty += Number.isFinite(qty) ? qty : 0;
    inv.amount += Number.isFinite(amount) ? amount : 0;

    if (productName) {
      const prodKey = (productCode || productName).toLowerCase().trim();
      let prod = acc.products.get(prodKey);
      if (!prod) {
        prod = {
          key: prodKey,
          code: productCode,
          name: productName,
          unit,
          qty: 0,
          amount: 0,
          orderCount: 0,
        };
        acc.products.set(prodKey, prod);
      }
      prod.qty += Number.isFinite(qty) ? qty : 0;
      prod.amount += Number.isFinite(amount) ? amount : 0;
      prod.orderCount += 1;
      if (!prod.unit && unit) prod.unit = unit;
    }

    parsedRowCount++;
    fileInvoiceSet.add(invoiceKey);
    if (!fileMinDate || dateIso < fileMinDate) fileMinDate = dateIso;
    if (!fileMaxDate || dateIso > fileMaxDate) fileMaxDate = dateIso;
  }

  if (parsedRowCount === 0 || customerMap.size === 0) {
    throw new Error(
      "Tidak ada baris transaksi valid yang ditemukan. Periksa kembali format tanggal dan kolom Customer di file Excel Anda."
    );
  }

  const parsedCustomers: CustomerPurchaseSummary[] = [];
  for (const [key, acc] of customerMap.entries()) {
    let bestName = key;
    let bestCount = -1;
    for (const [candidate, count] of acc.nameCounts.entries()) {
      const hasUpper = /[A-Z]/.test(candidate);
      const bestHasUpper = /[A-Z]/.test(bestName);
      if (count > bestCount || (count === bestCount && hasUpper && !bestHasUpper)) {
        bestName = candidate;
        bestCount = count;
      }
    }
    parsedCustomers.push(
      finalizeCustomerSummary(key, bestName, acc.invoices, acc.products)
    );
  }

  const uploadLog: PurchaseReportUploadLog = {
    id: `upl-${uuidv4().slice(0, 8)}`,
    fileName: file.name,
    sheetName: chosenSheet,
    uploadedAt: new Date().toISOString(),
    mode,
    rowCount: parsedRowCount,
    invoiceCount: fileInvoiceSet.size,
    customerCount: parsedCustomers.length,
    minDate: fileMinDate,
    maxDate: fileMaxDate,
  };

  if (mode === "replace" || !existingDataset) {
    const dataset = buildDatasetMetadata(parsedCustomers, [uploadLog]);
    return { dataset, uploadLog, skippedRows, sheetName: chosenSheet, detectedColumns };
  }

  // Merge existing dataset with newly uploaded customers (deduped by invoiceKey)
  const mergedMap = new Map<
    string,
    {
      name: string;
      invoices: Map<string, CustomerPurchaseInvoiceSummary>;
      products: Map<string, CustomerPurchaseProductStat>;
    }
  >();

  for (const existing of existingDataset.customers) {
    const invMap = new Map<string, CustomerPurchaseInvoiceSummary>();
    for (const inv of existing.invoices) {
      invMap.set(inv.invoiceKey, inv);
    }
    const prodMap = new Map<string, CustomerPurchaseProductStat>();
    for (const prod of existing.topProducts || []) {
      prodMap.set(prod.key, { ...prod });
    }
    mergedMap.set(existing.key, {
      name: existing.name,
      invoices: invMap,
      products: prodMap,
    });
  }

  for (const incoming of parsedCustomers) {
    const target = mergedMap.get(incoming.key);
    if (!target) {
      const invMap = new Map<string, CustomerPurchaseInvoiceSummary>();
      for (const inv of incoming.invoices) invMap.set(inv.invoiceKey, inv);
      const prodMap = new Map<string, CustomerPurchaseProductStat>();
      for (const prod of incoming.topProducts || []) prodMap.set(prod.key, { ...prod });
      mergedMap.set(incoming.key, {
        name: incoming.name,
        invoices: invMap,
        products: prodMap,
      });
    } else {
      let addedNewInvoices = 0;
      for (const inv of incoming.invoices) {
        const existingInv = target.invoices.get(inv.invoiceKey);
        if (!existingInv) {
          target.invoices.set(inv.invoiceKey, inv);
          addedNewInvoices++;
        } else if (inv.itemCount >= existingInv.itemCount) {
          target.invoices.set(inv.invoiceKey, inv);
        }
      }
      // Only merge product stats when the upload brought new invoices for this customer
      if (addedNewInvoices > 0) {
        for (const prod of incoming.topProducts || []) {
          const prevProd = target.products.get(prod.key);
          if (!prevProd) {
            target.products.set(prod.key, { ...prod });
          } else {
            prevProd.qty += prod.qty;
            prevProd.amount += prod.amount;
            prevProd.orderCount += prod.orderCount;
          }
        }
      }
    }
  }

  const mergedCustomers: CustomerPurchaseSummary[] = [];
  for (const [key, item] of mergedMap.entries()) {
    mergedCustomers.push(finalizeCustomerSummary(key, item.name, item.invoices, item.products));
  }

  const dataset = buildDatasetMetadata(mergedCustomers, [
    uploadLog,
    ...(existingDataset.uploads || []).slice(0, 19),
  ]);
  return { dataset, uploadLog, skippedRows, sheetName: chosenSheet, detectedColumns };
}

export interface InactivityMetrics {
  daysInactive: number;
  completedMonths: number;
  remainingDays: number;
  approxMonths: number;
  labelShort: string;
  labelFull: string;
  bucketKey: "active" | "m1" | "m2" | "m3" | "m4" | "m5" | "m6_11" | "m12_plus";
}

export function calculateInactivityMetrics(
  lastOrderDate: string,
  referenceDate: string
): InactivityMetrics {
  const rawDiff = diffCalendarDays(referenceDate, lastOrderDate);
  const daysInactive = rawDiff === null ? 0 : Math.max(0, rawDiff);

  const last = parseLocalDate(lastOrderDate);
  const ref = parseLocalDate(referenceDate);

  let completedMonths = 0;
  let remainingDays = daysInactive;

  if (last && ref && ref.getTime() > last.getTime()) {
    let months =
      (ref.getFullYear() - last.getFullYear()) * 12 + (ref.getMonth() - last.getMonth());
    if (ref.getDate() < last.getDate()) {
      months -= 1;
    }
    completedMonths = Math.max(0, months);

    // Compute remaining days after adding completedMonths to last order date
    const anchor = new Date(
      last.getFullYear(),
      last.getMonth() + completedMonths,
      Math.min(
        last.getDate(),
        new Date(last.getFullYear(), last.getMonth() + completedMonths + 1, 0).getDate()
      )
    );
    const rem = Math.round(
      (Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate()) -
        Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())) /
        86400000
    );
    remainingDays = Math.max(0, rem);
  }

  const approxMonths = Math.round((daysInactive / 30.4375) * 10) / 10;

  let bucketKey: InactivityMetrics["bucketKey"] = "active";
  if (completedMonths >= 12) bucketKey = "m12_plus";
  else if (completedMonths >= 6) bucketKey = "m6_11";
  else if (completedMonths === 5) bucketKey = "m5";
  else if (completedMonths === 4) bucketKey = "m4";
  else if (completedMonths === 3) bucketKey = "m3";
  else if (completedMonths === 2) bucketKey = "m2";
  else if (completedMonths === 1) bucketKey = "m1";

  let labelShort = "";
  let labelFull = "";
  if (daysInactive === 0) {
    labelShort = "Hari ini";
    labelFull = "Order hari ini (0 hari)";
  } else if (completedMonths === 0) {
    labelShort = `${daysInactive} hari`;
    labelFull = `${daysInactive} hari yang lalu`;
  } else if (remainingDays === 0) {
    labelShort = `${completedMonths} bln`;
    labelFull = `${completedMonths} bulan (${daysInactive} hari)`;
  } else {
    labelShort = `${completedMonths} bln ${remainingDays} hr`;
    labelFull = `${completedMonths} bulan ${remainingDays} hari (${daysInactive} hari)`;
  }

  return {
    daysInactive,
    completedMonths,
    remainingDays,
    approxMonths,
    labelShort,
    labelFull,
    bucketKey,
  };
}

export const DEFAULT_FOLLOW_UP_TEMPLATE =
  "Halo Bapak/Ibu {nama}, salam hangat dari {perusahaan}. Kami melihat pesanan terakhir Anda tercatat pada {tanggal_terakhir} ({lama_tidak_order} yang lalu). Produk langganan Anda seperti {produk_teratas} saat ini tersedia kembali. Apakah ada kebutuhan stok atau pesanan baru yang bisa kami bantu proses hari ini? Terima kasih.";

export const FOLLOW_UP_TEMPLATE_PRESETS: { id: string; label: string; template: string }[] = [
  {
    id: "friendly",
    label: "Ramah & Hangat",
    template: DEFAULT_FOLLOW_UP_TEMPLATE,
  },
  {
    id: "restock",
    label: "Pengingat Stok",
    template:
      "Assalamu'alaikum / Halo {nama}, apa kabar? Dari {perusahaan}, kami ingin mengingatkan sudah {lama_tidak_order} sejak order terakhir pada {tanggal_terakhir}. Stok {produk_teratas} dan produk lainnya siap kirim hari ini. Jika ada daftar pesanan, silakan balas pesan ini ya. Terima kasih!",
  },
  {
    id: "promo",
    label: "Sapaan Promo",
    template:
      "Halo {nama}, kami dari {perusahaan} rindu melayani Anda kembali! Terakhir Anda order pada {tanggal_terakhir} ({lama_tidak_order} lalu). Ada penawaran menarik khusus untuk repeat order bulan ini. Balas pesan ini untuk info harga & ketersediaan {produk_teratas}. Terima kasih!",
  },
];

export function normalizeWhatsAppPhone(phone?: string): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits || digits.length < 8) return null;
  if (digits.startsWith("0")) {
    return "62" + digits.slice(1);
  }
  if (!digits.startsWith("62") && digits.length <= 12) {
    return "62" + digits;
  }
  return digits;
}

export function buildWhatsAppFollowUpUrl(params: {
  phone?: string;
  customerName: string;
  lastOrderDate: string;
  durationText: string;
  companyName?: string;
  topProduct?: string;
  template?: string;
  customMessage?: string;
}): string | null {
  const normalized = normalizeWhatsAppPhone(params.phone);
  if (!normalized) return null;
  const msg = params.customMessage?.trim() || buildFollowUpMessage(params);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export function buildFollowUpMessage(params: {
  customerName: string;
  lastOrderDate: string;
  durationText: string;
  companyName?: string;
  topProduct?: string;
  template?: string;
}): string {
  const sender = params.companyName?.trim() || "Kami";
  const lastFormatted = safeFormatDate(
    params.lastOrderDate,
    "dd MMMM yyyy",
    { locale: idLocale },
    params.lastOrderDate
  );

  const tpl = params.template?.trim();
  if (tpl) {
    const productFallback = params.topProduct?.trim() || "produk kebutuhan Anda";
    return tpl
      .replace(/\{nama\}/gi, params.customerName)
      .replace(/\{tanggal_terakhir\}/gi, lastFormatted)
      .replace(/\{lama_tidak_order\}/gi, params.durationText)
      .replace(/\{produk_teratas\}/gi, productFallback)
      .replace(/\{perusahaan\}/gi, sender)
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  const productLine = params.topProduct
    ? ` Beberapa produk langganan seperti ${params.topProduct} saat ini tersedia kembali.`
    : "";
  return `Halo Bapak/Ibu ${params.customerName}, salam hangat dari ${sender}. Kami melihat pesanan terakhir Anda tercatat pada ${lastFormatted} (${params.durationText} yang lalu).${productLine} Apakah ada kebutuhan stok atau pesanan baru yang bisa kami bantu proses hari ini? Terima kasih.`;
}

export function downloadPurchaseReportTemplate(): number {
  const headers = [
    "No",
    "Tanggal Transaksi",
    "Bulan",
    "No. Invoice",
    "Customer",
    "Kode Produk",
    "Produk",
    "Satuan",
    "Qty",
    "Nominal (Rp)",
  ];
  const sampleRows = [
    [1, "2026-10-15", "2026-10", "INV-GR-20261015-0001", "Klinik Harapan Sehat", "F2101011927", "Glimepiride 2 (Hj)", "Lembar", 3, 12000],
    [2, "2026-10-15", "2026-10", "INV-GR-20261015-0001", "Klinik Harapan Sehat", "F2101280033", "Mirasic tab", "Lembar", 2, 9000],
    [3, "2026-11-20", "2026-11", "INV-GR-20261120-0012", "Apotek Melati Jaya", "F2105310001", "Cataflam 50mg/Tab", "Tablet", 10, 90000],
    [4, "2026-12-27", "2026-12", "INV-GR-20261227-0029", "Teh Erin", "F2101011805", "Dexteem Plus", "Lembar", 2, 7092],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  ws["!cols"] = [
    { wch: 6 },
    { wch: 18 },
    { wch: 10 },
    { wch: 24 },
    { wch: 26 },
    { wch: 16 },
    { wch: 28 },
    { wch: 10 },
    { wch: 8 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Data Source");
  return writeXlsxAndMeasure(
    XLSX.write,
    wb,
    `template_data_pembelanjaan_konsumen_${getTodayLocalISO()}.xlsx`
  );
}

export interface ExportInactiveRow {
  customer: CustomerPurchaseSummary;
  metrics: InactivityMetrics;
  master?: Customer;
  followUp?: CustomerFollowUpRecord;
}

export function exportInactiveCustomersToExcel(params: {
  rows: ExportInactiveRow[];
  referenceDate: string;
  filterLabel: string;
  bucketSummary: { label: string; count: number; totalAmount: number }[];
  companyName?: string;
}): { filename: string; byteSize: number } {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Ringkasan
  const summaryAoa: (string | number)[][] = [
    [`LAPORAN KONSUMEN LAMA TIDAK ORDER — ${params.companyName || "AF Faktur"}`],
    [`Tanggal Acuan`, params.referenceDate],
    [`Filter Aktif`, params.filterLabel],
    [`Total Konsumen Ditampilkan`, params.rows.length],
    [
      `Total Riwayat Belanja (Rp)`,
      params.rows.reduce((sum, r) => sum + r.customer.totalAmount, 0),
    ],
    [],
    [`REKAP BERDASARKAN LAMA TIDAK ORDER`, `Jumlah Konsumen`, `Total Riwayat Belanja (Rp)`],
    ...params.bucketSummary.map((b) => [b.label, b.count, b.totalAmount]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
  wsSummary["!cols"] = [{ wch: 36 }, { wch: 22 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Ringkasan");

  // Sheet 2: Detail Konsumen
  const detailHeaders = [
    "No",
    "Nama Konsumen",
    "Order Terakhir",
    "Order Pertama",
    "Lama Tidak Order",
    "Hari Tidak Order",
    "Bulan Penuh",
    "Total Invoice",
    "Total Qty",
    "Total Belanja (Rp)",
    "Rata-rata per Order (Rp)",
    "Produk Teratas",
    "No. HP / WA (Master)",
    "Alamat (Master)",
    "Status Follow-Up",
    "Catatan Follow-Up",
  ];

  const detailRows = params.rows.map((r, idx) => [
    idx + 1,
    r.customer.name,
    r.customer.lastOrderDate,
    r.customer.firstOrderDate,
    r.metrics.labelFull,
    r.metrics.daysInactive,
    r.metrics.completedMonths,
    r.customer.totalInvoices,
    r.customer.totalQty,
    r.customer.totalAmount,
    r.customer.avgOrderValue,
    r.customer.topProducts
      .slice(0, 3)
      .map((p) => p.name)
      .join(", "),
    r.master?.phone || "-",
    r.master?.address || "-",
    FOLLOW_UP_STATUS_LABELS[r.followUp?.status || "NONE"],
    r.followUp?.note || "",
  ]);

  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
  wsDetail["!cols"] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 14 },
    { wch: 14 },
    { wch: 26 },
    { wch: 15 },
    { wch: 12 },
    { wch: 13 },
    { wch: 11 },
    { wch: 19 },
    { wch: 20 },
    { wch: 36 },
    { wch: 18 },
    { wch: 28 },
    { wch: 20 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, "Konsumen Tidak Order");

  const filename = `konsumen_tidak_order_${params.referenceDate}.xlsx`;
  const byteSize = writeXlsxAndMeasure(XLSX.write, wb, filename);
  return { filename, byteSize };
}
