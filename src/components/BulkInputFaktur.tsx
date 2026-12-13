import React, { useMemo, useRef, useState } from "react";
import { Customer, Invoice } from "../types";
import {
  addDaysLocalISO,
  diffCalendarDays,
  formatCurrency,
  getTodayLocalISO,
  normalizeExcelDateToISO,
  parseLocalDate,
} from "../utils";
import {
  Plus,
  Trash2,
  FileDown,
  CopyPlus,
  RotateCcw,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  X,
  Lock,
  ArrowRightLeft,
  Layers,
  Receipt,
  Download,
} from "lucide-react";
import { CustomerSelect } from "./CustomerSelect";
import * as XLSX from "xlsx";
import { useFeatureAccess } from "../hooks/useFeatureAccess";
import {
  formatFileSize,
  logActivity,
  writeXlsxAndMeasure,
} from "../utils/activityLogger";

interface BulkInputFakturProps {
  customers: Customer[];
  existingInvoiceNumbers: string[];
  onSave: (invoices: Omit<Invoice, "id" | "payments" | "status">[]) => void;
  onCancel: () => void;
}

type InputMode = "single" | "bulk";

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  date: string;
  termDays: number | "";
  dueDate: string;
  totalAmount: string;
}

interface InvoiceGroup {
  id: string;
  customerName: string;
  rows: InvoiceRow[];
}

function createEmptyRow(termDays = 30, dateISO?: string): InvoiceRow {
  const baseDate = dateISO && parseLocalDate(dateISO) ? dateISO : getTodayLocalISO();
  return {
    id: crypto.randomUUID(),
    invoiceNumber: "",
    date: baseDate,
    termDays,
    dueDate: addDaysLocalISO(baseDate, termDays),
    totalAmount: "",
  };
}

function createEmptyGroup(termDays = 30, dateISO?: string): InvoiceGroup {
  return {
    id: crypto.randomUUID(),
    customerName: "",
    rows: [createEmptyRow(termDays, dateISO), createEmptyRow(termDays, dateISO)],
  };
}

export function BulkInputFaktur({
  customers,
  existingInvoiceNumbers,
  onSave,
  onCancel,
}: BulkInputFakturProps) {
  const { isBlocked, requestFeatureAccess } = useFeatureAccess();
  const excelImportLocked = isBlocked("BULK_INPUT_EXCEL_IMPORT");
  const terminLocked = isBlocked("BULK_INPUT_TERMIN");
  const addGroupLocked = isBlocked("BULK_INPUT_ADD_GROUP");
  const saveLocked = isBlocked("BULK_INPUT_SAVE");

  const [inputMode, setInputMode] = useState<InputMode>("bulk");

  // Quick-apply default settings for all tabs
  const [defaultDate, setDefaultDate] = useState<string>(() => getTodayLocalISO());
  const [defaultTermDays, setDefaultTermDays] = useState<number>(30);

  // Single-invoice mode state
  const [singleCustomerName, setSingleCustomerName] = useState("");
  const [singleRow, setSingleRow] = useState<InvoiceRow>(() => createEmptyRow(30));

  // Bulk mode multi-tab state (one horizontal tab per customer)
  const initialGroupRef = useRef<InvoiceGroup | null>(null);
  if (!initialGroupRef.current) {
    initialGroupRef.current = createEmptyGroup(30);
  }

  const [groups, setGroups] = useState<InvoiceGroup[]>([
    initialGroupRef.current!,
  ]);
  const groupsRef = useRef<InvoiceGroup[]>(groups);
  groupsRef.current = groups;
  const [activeGroupId, setActiveGroupId] = useState<string>(
    () => initialGroupRef.current!.id
  );
  const customerInputRef = useRef<HTMLInputElement | null>(null);

  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [formNotice, setFormNotice] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);
  const [duplicateDraftInvoices, setDuplicateDraftInvoices] = useState<
    Omit<Invoice, "id" | "payments" | "status">[] | null
  >(null);

  const activeGroupIndex = useMemo(() => {
    const idx = groups.findIndex((g) => g.id === activeGroupId);
    return idx >= 0 ? idx : 0;
  }, [groups, activeGroupId]);

  const activeGroup = groups[activeGroupIndex] || groups[0];

  const existingSet = useMemo(
    () => new Set(existingInvoiceNumbers.map((n) => n.trim().toLowerCase())),
    [existingInvoiceNumbers]
  );

  // Track duplicate counts across all active rows for instant row-level feedback
  const draftNumberCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (inputMode === "single") {
      const key = singleRow.invoiceNumber.trim().toLowerCase();
      if (key) counts[key] = 1;
      return counts;
    }
    groups.forEach((g) =>
      g.rows.forEach((r) => {
        const key = r.invoiceNumber.trim().toLowerCase();
        if (key) counts[key] = (counts[key] || 0) + 1;
      })
    );
    return counts;
  }, [groups, inputMode, singleRow.invoiceNumber]);

  const isRowDuplicate = (invoiceNumber: string) => {
    const key = invoiceNumber.trim().toLowerCase();
    if (!key) return false;
    return existingSet.has(key) || (draftNumberCounts[key] || 0) > 1;
  };

  // Match active customer record for subtle contact hint
  const matchedCustomer = useMemo(() => {
    const targetName =
      inputMode === "single"
        ? singleCustomerName.trim().toLowerCase()
        : activeGroup?.customerName.trim().toLowerCase();
    if (!targetName) return null;
    return (
      customers.find((c) => c.name.trim().toLowerCase() === targetName) || null
    );
  }, [customers, inputMode, singleCustomerName, activeGroup?.customerName]);

  // Live batch metrics for footer
  const batchStats = useMemo(() => {
    if (inputMode === "single") {
      const num = parseFloat(singleRow.totalAmount);
      const isValidAmount = !isNaN(num) && num > 0;
      const isReady = Boolean(
        singleCustomerName.trim() &&
          singleRow.invoiceNumber.trim() &&
          singleRow.date &&
          singleRow.dueDate &&
          isValidAmount
      );
      return {
        customerCount: singleCustomerName.trim() ? 1 : 0,
        validCount: isReady ? 1 : 0,
        totalNominal: isValidAmount ? num : 0,
      };
    }

    let validCount = 0;
    let totalNominal = 0;
    const namedCustomers = new Set<string>();

    groups.forEach((g) => {
      const custKey = g.customerName.trim().toLowerCase();
      if (custKey) {
        namedCustomers.add(custKey);
      }
      g.rows.forEach((r) => {
        const num = parseFloat(r.totalAmount);
        if (!isNaN(num) && num > 0) {
          totalNominal += num;
        }
        if (
          g.customerName.trim() &&
          r.invoiceNumber.trim() &&
          r.date &&
          r.dueDate &&
          !isNaN(num) &&
          num > 0
        ) {
          validCount++;
        }
      });
    });

    return {
      customerCount: namedCustomers.size,
      validCount,
      totalNominal,
    };
  }, [groups, inputMode, singleCustomerName, singleRow]);

  // Detect if another tab already uses the same customer name as the active tab
  const duplicateCustomerTab = useMemo(() => {
    const currentName = activeGroup?.customerName.trim().toLowerCase();
    if (!currentName) return null;
    return (
      groups.find(
        (g) =>
          g.id !== activeGroup.id &&
          g.customerName.trim().toLowerCase() === currentName
      ) || null
    );
  }, [groups, activeGroup]);

  const focusCustomerInputSoon = () => {
    window.requestAnimationFrame(() => {
      customerInputRef.current?.focus();
    });
  };

  const applyDefaultsToAllTabs = () => {
    if (terminLocked) {
      requestFeatureAccess(
        "BULK_INPUT_TERMIN",
        "Pengaturan Termin & Jatuh Tempo Cepat"
      );
      return;
    }
    const cleanDate =
      defaultDate && parseLocalDate(defaultDate)
        ? defaultDate
        : getTodayLocalISO();
    const cleanTerm =
      typeof defaultTermDays === "number" &&
      !isNaN(defaultTermDays) &&
      defaultTermDays >= 0
        ? defaultTermDays
        : 30;
    const computedDue = addDaysLocalISO(cleanDate, cleanTerm);

    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        rows: g.rows.map((r) => ({
          ...r,
          date: cleanDate,
          termDays: cleanTerm,
          dueDate: computedDue,
        })),
      }))
    );

    setFormNotice({
      type: "success",
      text: `Tanggal faktur (${cleanDate}) dan termin (${cleanTerm} hari) diterapkan ke semua tab konsumen.`,
    });
  };

  const updateGroupCustomer = (groupId: string, val: string) => {
    setGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, customerName: val } : g))
    );
  };

  const applyTermToGroup = (groupId: string, term: number) => {
    if (terminLocked) {
      requestFeatureAccess(
        "BULK_INPUT_TERMIN",
        "Pengaturan Termin & Jatuh Tempo Cepat"
      );
      return;
    }
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          rows: g.rows.map((row) => ({
            ...row,
            termDays: term,
            dueDate:
              row.date && parseLocalDate(row.date)
                ? addDaysLocalISO(row.date, term)
                : row.dueDate,
          })),
        };
      })
    );
  };

  const updateSingleRowField = (
    field: keyof InvoiceRow,
    value: string | number
  ) => {
    setSingleRow((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "date" || field === "termDays") {
        if (
          next.date &&
          parseLocalDate(next.date) &&
          typeof next.termDays === "number" &&
          !isNaN(next.termDays)
        ) {
          next.dueDate = addDaysLocalISO(next.date, next.termDays);
        }
      } else if (field === "dueDate") {
        if (next.date && next.dueDate) {
          const diff = diffCalendarDays(next.dueDate, next.date);
          next.termDays = diff !== null && diff >= 0 ? diff : "";
        }
      }
      return next;
    });
  };

  const updateRow = (
    groupId: string,
    rowId: string,
    field: keyof InvoiceRow,
    value: string | number
  ) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;

        const newRows = g.rows.map((row) => {
          if (row.id !== rowId) return row;

          const newRow = { ...row, [field]: value };

          if (field === "date" || field === "termDays") {
            if (
              newRow.date &&
              parseLocalDate(newRow.date) &&
              typeof newRow.termDays === "number" &&
              !isNaN(newRow.termDays)
            ) {
              newRow.dueDate = addDaysLocalISO(newRow.date, newRow.termDays);
            }
          } else if (field === "dueDate") {
            if (newRow.date && newRow.dueDate) {
              const diff = diffCalendarDays(newRow.dueDate, newRow.date);
              newRow.termDays = diff !== null && diff >= 0 ? diff : "";
            }
          }

          return newRow;
        });

        return { ...g, rows: newRows };
      })
    );
  };

  const addRowsToGroup = (groupId: string, count = 1) => {
    if (addGroupLocked) {
      requestFeatureAccess(
        "BULK_INPUT_ADD_GROUP",
        "Tambah Grup, Tambah Baris & Duplikat"
      );
      return;
    }
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const lastTerm =
          typeof g.rows[g.rows.length - 1]?.termDays === "number"
            ? (g.rows[g.rows.length - 1].termDays as number)
            : defaultTermDays;
        const additions = Array.from({ length: count }, () =>
          createEmptyRow(lastTerm, defaultDate)
        );
        return { ...g, rows: [...g.rows, ...additions] };
      })
    );
  };

  const duplicateRow = (groupId: string, row: InvoiceRow) => {
    if (addGroupLocked) {
      requestFeatureAccess(
        "BULK_INPUT_ADD_GROUP",
        "Tambah Grup, Tambah Baris & Duplikat"
      );
      return;
    }
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const idx = g.rows.findIndex((r) => r.id === row.id);
        const cloned: InvoiceRow = {
          ...row,
          id: crypto.randomUUID(),
          invoiceNumber: row.invoiceNumber ? `${row.invoiceNumber}-COPY` : "",
        };
        const updated = [...g.rows];
        updated.splice(idx + 1, 0, cloned);
        return { ...g, rows: updated };
      })
    );
  };

  const removeRowFromGroup = (groupId: string, rowId: string) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        if (g.rows.length <= 1) return g;
        return { ...g, rows: g.rows.filter((r) => r.id !== rowId) };
      })
    );
  };

  const addGroup = () => {
    if (addGroupLocked) {
      requestFeatureAccess(
        "BULK_INPUT_ADD_GROUP",
        "Tambah Grup, Tambah Baris & Duplikat"
      );
      return;
    }
    const newGroup = createEmptyGroup(defaultTermDays, defaultDate);
    setGroups((prev) => [...prev, newGroup]);
    setActiveGroupId(newGroup.id);
    focusCustomerInputSoon();
  };

  const removeGroup = (groupId: string) => {
    if (groups.length <= 1) return;
    const idx = groups.findIndex((g) => g.id === groupId);
    const remaining = groups.filter((g) => g.id !== groupId);
    setGroups(remaining);
    if (activeGroupId === groupId) {
      const nextTarget = remaining[Math.max(0, idx - 1)] || remaining[0];
      if (nextTarget) setActiveGroupId(nextTarget.id);
    }
  };

  const mergeActiveGroupInto = (targetGroupId: string) => {
    if (!activeGroup || activeGroup.id === targetGroupId) return;
    const filledSourceRows = activeGroup.rows.filter(
      (r) => r.invoiceNumber.trim() || r.totalAmount.trim()
    );
    setGroups((prev) =>
      prev
        .filter((g) => g.id !== activeGroup.id)
        .map((g) => {
          if (g.id !== targetGroupId) return g;
          if (filledSourceRows.length === 0) return g;
          const existingRows = g.rows.filter(
            (r) => r.invoiceNumber.trim() || r.totalAmount.trim()
          );
          const merged = [...existingRows, ...filledSourceRows];
          return {
            ...g,
            rows: merged.length > 0 ? merged : [createEmptyRow()],
          };
        })
    );
    setActiveGroupId(targetGroupId);
  };

  const handleResetAll = () => {
    const todayISO = getTodayLocalISO();
    setDefaultDate(todayISO);
    setDefaultTermDays(30);
    setSingleCustomerName("");
    setSingleRow(createEmptyRow(30, todayISO));
    const fresh = createEmptyGroup(30, todayISO);
    setGroups([fresh]);
    setActiveGroupId(fresh.id);
    setImportErrors([]);
    setFormNotice(null);
  };

  const downloadTemplate = () => {
    if (excelImportLocked) {
      requestFeatureAccess(
        "BULK_INPUT_EXCEL_IMPORT",
        "Impor Faktur Excel & Template Excel"
      );
      return;
    }
    const todayISO = getTodayLocalISO();
    const aoa = [
      ["KONSUMEN", "NO FAKTUR", "TANGGAL FAKTUR", "TERMIN (HARI)", "TOTAL TAGIHAN"],
      ["BD DIAN JATITUJUH", "INV-1001", todayISO, "30", "500000"],
      ["BD DIAN JATITUJUH", "INV-1002", todayISO, "30", "750000"],
      ["TOKO SINAR JAYA", "INV-1003", todayISO, "14", "950000"],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Faktur");
    const filename = "Template_Import_Faktur.xlsx";
    const byteSize = writeXlsxAndMeasure(XLSX.write, wb, filename);

    void logActivity({
      category: "DATA",
      action: "DOWNLOAD_INVOICE_TEMPLATE",
      title: "Download Template Import Faktur (.xlsx)",
      description: `Mengunduh template Excel ${filename} (${formatFileSize(
        byteSize
      )}, sheet "Template_Faktur", 3 baris contoh).`,
      targetId: filename,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (excelImportLocked) {
      e.target.value = "";
      requestFeatureAccess(
        "BULK_INPUT_EXCEL_IMPORT",
        "Impor Faktur Excel & Template Excel"
      );
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    setImportErrors([]);
    setFormNotice(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: "binary" });
        const sheetName = wb.SheetNames[0] || "Sheet1";
        const ws = wb.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json<any>(ws, { header: 1 });

        const rows = jsonData.slice(1);
        const errors: string[] = [];
        const groupsByCustomer: Record<
          string,
          { displayName: string; rows: InvoiceRow[] }
        > = {};
        let uploadedNominal = 0;

        rows.forEach((row, index) => {
          if (!row || row.length === 0) return;

          const rowIndex = index + 2;
          const custName = (row[0] ?? "").toString().trim();
          const invNum = (row[1] ?? "").toString().trim();
          const rawDateCell = row[2];
          const todayISO = getTodayLocalISO();
          const dateStr =
            rawDateCell === undefined ||
            rawDateCell === null ||
            String(rawDateCell).trim() === ""
              ? todayISO
              : normalizeExcelDateToISO(rawDateCell, "");

          const termRaw = row[3];
          let term = 30;
          if (
            termRaw !== undefined &&
            termRaw !== null &&
            String(termRaw).trim() !== ""
          ) {
            const parsedTerm = parseInt(String(termRaw), 10);
            term = isNaN(parsedTerm) || parsedTerm < 0 ? 30 : parsedTerm;
          }

          const amountRaw = row[4];
          const amountClean =
            amountRaw !== undefined && amountRaw !== null
              ? String(amountRaw).replace(/[^\d.-]/g, "").trim()
              : "";
          const parsedAmount = parseFloat(amountClean);

          const rowErrors: string[] = [];
          if (!custName) rowErrors.push("Konsumen kosong");
          if (!invNum) rowErrors.push("No Faktur kosong");
          if (!dateStr) rowErrors.push("Format Tanggal Faktur tidak valid");
          if (!amountClean) rowErrors.push("Total Tagihan kosong");
          else if (isNaN(parsedAmount) || parsedAmount <= 0)
            rowErrors.push("Total Tagihan harus angka lebih dari 0");

          if (rowErrors.length > 0) {
            errors.push(`Baris ${rowIndex}: ${rowErrors.join(", ")}`);
            return;
          }

          const custKey = custName.toLowerCase();
          if (!groupsByCustomer[custKey]) {
            groupsByCustomer[custKey] = {
              displayName: custName,
              rows: [],
            };
          }
          uploadedNominal += parsedAmount;
          groupsByCustomer[custKey].rows.push({
            id: crypto.randomUUID(),
            invoiceNumber: invNum,
            date: dateStr,
            termDays: term,
            dueDate: addDaysLocalISO(dateStr, term),
            totalAmount: parsedAmount.toString(),
          });
        });

        if (errors.length > 0) {
          setImportErrors(errors);
        }

        const importedEntries = Object.values(groupsByCustomer);

        if (importedEntries.length > 0) {
          const importedTotal = importedEntries.reduce(
            (s, entry) => s + entry.rows.length,
            0
          );

          const prevGroups = groupsRef.current;
          const isEmpty =
            prevGroups.length === 1 &&
            prevGroups[0].customerName.trim() === "" &&
            prevGroups[0].rows.every(
              (r) => r.invoiceNumber.trim() === "" && r.totalAmount.trim() === ""
            );

          let firstTargetId = "";
          let nextGroups: InvoiceGroup[];

          if (isEmpty) {
            nextGroups = importedEntries.map((entry) => ({
              id: crypto.randomUUID(),
              customerName: entry.displayName,
              rows: entry.rows,
            }));
            firstTargetId = nextGroups[0]?.id || "";
          } else {
            nextGroups = prevGroups.map((g) => ({ ...g, rows: [...g.rows] }));

            importedEntries.forEach((entry) => {
              const existingIdx = nextGroups.findIndex(
                (g) =>
                  g.customerName.trim().toLowerCase() ===
                  entry.displayName.toLowerCase()
              );
              if (existingIdx >= 0) {
                const existingFilled = nextGroups[existingIdx].rows.filter(
                  (r) => r.invoiceNumber.trim() || r.totalAmount.trim()
                );
                nextGroups[existingIdx] = {
                  ...nextGroups[existingIdx],
                  rows: [...existingFilled, ...entry.rows],
                };
                if (!firstTargetId) firstTargetId = nextGroups[existingIdx].id;
              } else {
                const newG: InvoiceGroup = {
                  id: crypto.randomUUID(),
                  customerName: entry.displayName,
                  rows: entry.rows,
                };
                nextGroups.push(newG);
                if (!firstTargetId) firstTargetId = newG.id;
              }
            });
          }

          setInputMode("bulk");
          setGroups(nextGroups);
          if (firstTargetId) {
            setActiveGroupId(firstTargetId);
          }

          setFormNotice({
            type: "success",
            text: `Berhasil memuat ${importedTotal} faktur ke dalam ${importedEntries.length} tab konsumen.`,
          });
          void logActivity({
            category: "DATA",
            action: "UPLOAD_IMPORT_INVOICES_EXCEL",
            title: `Upload Import Excel Faktur (${importedTotal} Faktur)`,
            description: `Mengunggah ${file.name} (${formatFileSize(
              file.size
            )}, sheet "${sheetName}"). Termuat ${importedTotal} faktur (${
              importedEntries.length
            } konsumen, total ${formatCurrency(uploadedNominal)})${
              errors.length > 0 ? `, ${errors.length} baris error dilewati` : ""
            }.`,
            targetId: file.name,
          });
        } else {
          if (errors.length === 0) {
            setFormNotice({
              type: "error",
              text: "Tidak ada data faktur yang valid di file Excel tersebut.",
            });
          }
          void logActivity({
            category: "DATA",
            action: "UPLOAD_IMPORT_INVOICES_ERROR",
            title: `Upload Excel Faktur Gagal Validasi (${file.name})`,
            description: `File ${file.name} (${formatFileSize(
              file.size
            )}, sheet "${sheetName}"): ${
              errors.length > 0
                ? `${errors.length} baris error (${errors.slice(0, 2).join("; ")})`
                : "Tidak ada baris faktur yang valid"
            }.`,
            targetId: file.name,
          });
        }
      } catch (err) {
        console.error("Error reading file", err);
        setFormNotice({
          type: "error",
          text: "Gagal membaca file Excel. Pastikan format file .xlsx atau .xls benar.",
        });
        void logActivity({
          category: "DATA",
          action: "UPLOAD_IMPORT_INVOICES_ERROR",
          title: `Upload Excel Faktur Gagal Dibaca (${file.name})`,
          description: `Gagal memproses file ${file.name} (${formatFileSize(
            file.size
          )}): ${err instanceof Error ? err.message : "Format file tidak valid"}.`,
          targetId: file.name,
        });
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLocked) {
      requestFeatureAccess("BULK_INPUT_SAVE", "Simpan Faktur Baru");
      return;
    }
    setFormNotice(null);

    const allValidRows: Omit<Invoice, "id" | "payments" | "status">[] = [];

    if (inputMode === "single") {
      if (!singleCustomerName.trim()) {
        setFormNotice({
          type: "error",
          text: "Harap isi atau pilih Nama Konsumen terlebih dahulu.",
        });
        return;
      }
      if (!singleRow.invoiceNumber.trim()) {
        setFormNotice({
          type: "error",
          text: "No. Faktur masih kosong.",
        });
        return;
      }
      if (!parseLocalDate(singleRow.date) || !parseLocalDate(singleRow.dueDate)) {
        setFormNotice({
          type: "error",
          text: "Tanggal faktur atau tanggal jatuh tempo tidak valid.",
        });
        return;
      }
      const amount = parseFloat(singleRow.totalAmount);
      if (isNaN(amount) || amount <= 0) {
        setFormNotice({
          type: "error",
          text: "Total tagihan harus lebih dari 0.",
        });
        return;
      }

      allValidRows.push({
        invoiceNumber: singleRow.invoiceNumber.trim(),
        customerName: singleCustomerName.trim(),
        date: singleRow.date,
        dueDate: singleRow.dueDate,
        totalAmount: amount,
      });
    } else {
      for (let gIdx = 0; gIdx < groups.length; gIdx++) {
        const group = groups[gIdx];
        const tabLabel = group.customerName.trim() || `Form Konsumen #${gIdx + 1}`;
        const touchedRows = group.rows.filter(
          (r) => r.invoiceNumber.trim() !== "" || r.totalAmount.trim() !== ""
        );

        if (touchedRows.length > 0 && !group.customerName.trim()) {
          setActiveGroupId(group.id);
          setFormNotice({
            type: "error",
            text: `Tab "${tabLabel}" sudah memiliki baris faktur tetapi Nama Konsumen belum dipilih.`,
          });
          focusCustomerInputSoon();
          return;
        }

        for (let rIdx = 0; rIdx < group.rows.length; rIdx++) {
          const r = group.rows[rIdx];
          const isTouched =
            r.invoiceNumber.trim() !== "" || r.totalAmount.trim() !== "";
          if (!isTouched) continue;

          const rowNo = rIdx + 1;
          if (!r.invoiceNumber.trim()) {
            setActiveGroupId(group.id);
            setFormNotice({
              type: "error",
              text: `No. Faktur pada tab "${tabLabel}" baris #${rowNo} masih kosong.`,
            });
            return;
          }
          if (!parseLocalDate(r.date) || !parseLocalDate(r.dueDate)) {
            setActiveGroupId(group.id);
            setFormNotice({
              type: "error",
              text: `Tanggal faktur / jatuh tempo pada tab "${tabLabel}" baris #${rowNo} tidak valid.`,
            });
            return;
          }
          const amount = parseFloat(r.totalAmount);
          if (isNaN(amount) || amount <= 0) {
            setActiveGroupId(group.id);
            setFormNotice({
              type: "error",
              text: `Total tagihan pada tab "${tabLabel}" baris #${rowNo} harus lebih dari 0.`,
            });
            return;
          }

          allValidRows.push({
            invoiceNumber: r.invoiceNumber.trim(),
            customerName: group.customerName.trim(),
            date: r.date,
            dueDate: r.dueDate,
            totalAmount: amount,
          });
        }
      }

      if (allValidRows.length === 0) {
        setFormNotice({
          type: "error",
          text: "Harap isi minimal satu faktur dengan lengkap beserta nama konsumen dan nominal yang valid.",
        });
        return;
      }
    }

    const seenInDraft = new Set<string>();
    let hasDuplicate = false;

    for (const inv of allValidRows) {
      const invNum = inv.invoiceNumber.toLowerCase();
      if (existingSet.has(invNum) || seenInDraft.has(invNum)) {
        hasDuplicate = true;
        break;
      }
      seenInDraft.add(invNum);
    }

    if (hasDuplicate) {
      setDuplicateDraftInvoices(allValidRows);
      return;
    }

    onSave(allValidRows);
  };

  const handleConfirmAutoRenameDuplicates = () => {
    if (!duplicateDraftInvoices) return;
    const combinedExisting = new Set(existingSet);
    const generatedRows = duplicateDraftInvoices.map((inv) => {
      let newNumber = inv.invoiceNumber;
      let counter = 1;
      while (combinedExisting.has(newNumber.toLowerCase())) {
        newNumber = `${inv.invoiceNumber}-${counter}`;
        counter++;
      }
      combinedExisting.add(newNumber.toLowerCase());
      return { ...inv, invoiceNumber: newNumber };
    });
    setDuplicateDraftInvoices(null);
    onSave(generatedRows);
  };

  const defaultDuePreview = useMemo(() => {
    if (!defaultDate || !parseLocalDate(defaultDate)) return "";
    return addDaysLocalISO(
      defaultDate,
      typeof defaultTermDays === "number" && !isNaN(defaultTermDays)
        ? defaultTermDays
        : 30
    );
  }, [defaultDate, defaultTermDays]);

  return (
    <div className="w-full rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
      {/* Top Header Bar (Matches Reference Layout) */}
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Layers size={19} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
              {inputMode === "single"
                ? "Input 1 Faktur"
                : "Input Banyak Faktur Sekaligus"}
            </h2>
            <p className="text-xs text-slate-500 truncate">
              {inputMode === "single"
                ? "Catat satu transaksi faktur baru dengan cepat."
                : "Isi nama konsumen cukup sekali per tab — tambah tab ke samping jika konsumen berbeda"}
            </p>
          </div>
        </div>

        {/* Right Controls: Mode Switcher + Excel Utilities */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Excel Import / Template / Reset */}
          <button
            type="button"
            onClick={downloadTemplate}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 ${
              excelImportLocked ? "opacity-75" : ""
            }`}
            title="Unduh template Excel"
          >
            <FileDown size={14} className="text-blue-600" />
            <span>Template</span>
            {excelImportLocked && <Lock size={11} className="text-amber-500" />}
          </button>

          <div className="relative">
            {!excelImportLocked && (
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                title="Import Data dari Excel"
              />
            )}
            <button
              type="button"
              onClick={
                excelImportLocked
                  ? () =>
                      requestFeatureAccess(
                        "BULK_INPUT_EXCEL_IMPORT",
                        "Impor Faktur Excel & Template Excel"
                      )
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 ${
                excelImportLocked ? "opacity-80" : ""
              }`}
            >
              <FileSpreadsheet size={14} />
              <span>Import Excel</span>
              {excelImportLocked && (
                <Lock size={11} className="text-amber-500" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            title="Bersihkan seluruh form"
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>

          {/* Segmented Mode Switcher: 1 Faktur | Banyak Faktur */}
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => {
                setInputMode("single");
                setFormNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                inputMode === "single"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Receipt size={13} />
              <span>1 Faktur</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode("bulk");
                setFormNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                inputMode === "bulk"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers size={13} />
              <span>Banyak Faktur</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Form */}
      <form onSubmit={handleSubmit} noValidate>
        <div className="p-5 sm:p-6 space-y-5">
          {/* Inline Notice & Import Errors */}
          {formNotice && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
                formNotice.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              <div className="flex items-center gap-2.5">
                {formNotice.type === "success" ? (
                  <CheckCircle2
                    size={17}
                    className="text-emerald-600 shrink-0"
                  />
                ) : (
                  <AlertCircle size={17} className="text-rose-600 shrink-0" />
                )}
                <span>{formNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setFormNotice(null)}
                className="p-1 rounded-md hover:bg-black/5 shrink-0"
                aria-label="Tutup pemberitahuan"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {importErrors.length > 0 && (
            <div className="rounded-xl bg-rose-50 p-4 border border-rose-200 text-xs sm:text-sm text-rose-800">
              <p className="font-bold mb-1.5 flex items-center gap-2">
                <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                <span>
                  Terdapat {importErrors.length} baris bermasalah saat import
                  Excel:
                </span>
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs">
                {importErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {inputMode === "single" ? (
            /* SINGLE INVOICE MODE */
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nama Konsumen *
                  </label>
                  <CustomerSelect
                    customers={customers}
                    value={singleCustomerName}
                    onChange={setSingleCustomerName}
                    placeholder="Ketik nama atau pilih dari Master Konsumen..."
                    required
                  />
                  {matchedCustomer &&
                    (matchedCustomer.phone || matchedCustomer.address) && (
                      <p className="mt-1.5 text-[11px] text-slate-500 truncate">
                        {[matchedCustomer.phone, matchedCustomer.address]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    No. Faktur *
                  </label>
                  <input
                    type="text"
                    value={singleRow.invoiceNumber}
                    onChange={(e) =>
                      updateSingleRowField("invoiceNumber", e.target.value)
                    }
                    placeholder="INV-..."
                    className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 ${
                      isRowDuplicate(singleRow.invoiceNumber)
                        ? "border-amber-400 text-amber-900 focus:ring-amber-500/20"
                        : "border-slate-300 focus:border-blue-500 focus:ring-blue-500/20"
                    }`}
                  />
                  {isRowDuplicate(singleRow.invoiceNumber) && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-700">
                      Nomor faktur ini sudah ada di daftar faktur tersimpan.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Tanggal Faktur *
                  </label>
                  <input
                    type="date"
                    value={singleRow.date}
                    onChange={(e) =>
                      updateSingleRowField("date", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Termin (Hari)
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={terminLocked}
                    value={singleRow.termDays}
                    onChange={(e) => {
                      const val =
                        e.target.value === ""
                          ? ""
                          : parseInt(e.target.value, 10);
                      updateSingleRowField("termDays", val);
                    }}
                    placeholder="30"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Jatuh Tempo *
                  </label>
                  <input
                    type="date"
                    disabled={terminLocked}
                    value={singleRow.dueDate}
                    onChange={(e) =>
                      updateSingleRowField("dueDate", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Total Tagihan (Rp) *
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      Rp
                    </span>
                    <input
                      type="number"
                      min="1"
                      value={singleRow.totalAmount}
                      onChange={(e) =>
                        updateSingleRowField("totalAmount", e.target.value)
                      }
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-bold text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* BULK MODE — MATCHES REFERENCE IMAGE STRUCTURE */
            <div className="space-y-5">
              {/* 1. PENGATURAN CEPAT SEMUA FAKTUR (OPSIONAL) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[11px] font-extrabold tracking-wider uppercase text-slate-600">
                      PENGATURAN CEPAT SEMUA FAKTUR (OPSIONAL)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Atur tanggal faktur atau termin bawaan lalu terapkan ke
                      semua tab form.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={applyDefaultsToAllTabs}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 ${
                      terminLocked ? "opacity-80" : ""
                    }`}
                  >
                    <Download size={13} />
                    <span>Terapkan ke Semua</span>
                    {terminLocked && (
                      <Lock size={12} className="text-amber-300" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Tanggal Faktur Bawaan
                    </label>
                    <input
                      type="date"
                      value={defaultDate}
                      onChange={(e) => setDefaultDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Termin Bawaan (Hari)
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        disabled={terminLocked}
                        value={
                          [7, 14, 30, 45, 60, 90].includes(defaultTermDays)
                            ? String(defaultTermDays)
                            : "custom"
                        }
                        onChange={(e) => {
                          if (e.target.value !== "custom") {
                            setDefaultTermDays(parseInt(e.target.value, 10));
                          }
                        }}
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        <option value="7">7 Hari</option>
                        <option value="14">14 Hari</option>
                        <option value="30">30 Hari (Default)</option>
                        <option value="45">45 Hari</option>
                        <option value="60">60 Hari</option>
                        <option value="90">90 Hari</option>
                        <option value="custom">Kustom</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        disabled={terminLocked}
                        value={defaultTermDays}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          setDefaultTermDays(
                            isNaN(parsed) || parsed < 0 ? 0 : parsed
                          );
                        }}
                        className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-mono tabular-nums text-center text-slate-800 focus:border-blue-500 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                        title="Jumlah hari termin"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Jatuh Tempo Otomatis
                    </label>
                    <input
                      type="date"
                      readOnly
                      value={defaultDuePreview}
                      className="w-full rounded-lg border border-slate-200 bg-white/70 px-3 py-2 text-sm text-slate-600 outline-none cursor-default"
                    />
                  </div>
                </div>
              </div>

              {/* 2. HORIZONTAL SIDE-BY-SIDE CUSTOMER TABS + FORM CONTAINER */}
              <div>
                {/* Horizontal Folder Tabs Strip */}
                <div
                  role="tablist"
                  aria-label="Tab Konsumen Faktur"
                  className="flex items-end gap-1.5 overflow-x-auto pb-0"
                >
                  {groups.map((group, idx) => {
                    const isActive = group.id === activeGroup.id;
                    const tabLabel =
                      group.customerName.trim() || `Form Konsumen #${idx + 1}`;
                    const hasWarning =
                      group.rows.some((r) => isRowDuplicate(r.invoiceNumber)) ||
                      (group.rows.some(
                        (r) => r.invoiceNumber.trim() || r.totalAmount.trim()
                      ) &&
                        !group.customerName.trim());

                    return (
                      <div
                        key={group.id}
                        role="tab"
                        tabIndex={0}
                        aria-selected={isActive}
                        onClick={() => setActiveGroupId(group.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setActiveGroupId(group.id);
                          }
                        }}
                        title={tabLabel}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-t-xl border text-xs cursor-pointer transition-colors shrink-0 select-none ${
                          isActive
                            ? "bg-white text-slate-900 font-bold border-slate-200 border-b-white -mb-px relative z-10 shadow-[0_-1px_3px_rgba(15,23,42,0.04)]"
                            : "bg-slate-100/80 text-slate-600 font-medium border-slate-200/80 hover:bg-slate-100 hover:text-slate-900 mb-0.5"
                        }`}
                      >
                        <span className="max-w-[180px] truncate">
                          {tabLabel}
                        </span>

                        {hasWarning && (
                          <AlertTriangle
                            size={13}
                            className="text-amber-500 shrink-0"
                          />
                        )}

                        {groups.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeGroup(group.id);
                            }}
                            className="p-0.5 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 transition-colors shrink-0"
                            title={`Tutup tab ${tabLabel}`}
                            aria-label={`Tutup tab ${tabLabel}`}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addGroup}
                    className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 mb-1 ml-1 text-xs font-bold text-slate-700 hover:border-blue-500 hover:text-blue-700 hover:bg-blue-50/40 transition-colors whitespace-nowrap shrink-0 ${
                      addGroupLocked ? "opacity-75" : ""
                    }`}
                  >
                    <Plus size={14} />
                    <span>Konsumen Berbeda</span>
                    {addGroupLocked && (
                      <Lock size={11} className="text-amber-500" />
                    )}
                  </button>
                </div>

                {/* Active Tab Form Panel */}
                <div
                  role="tabpanel"
                  aria-label={
                    activeGroup.customerName.trim() ||
                    `Form Konsumen #${activeGroupIndex + 1}`
                  }
                  className="rounded-b-xl rounded-tr-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
                >
                  {/* Form Tab Subheader */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold tracking-wide uppercase text-slate-800 truncate">
                        {activeGroup.customerName.trim()
                          ? `${activeGroup.customerName.trim()}`
                          : `FORM KONSUMEN #${activeGroupIndex + 1}`}
                      </h4>
                    </div>

                    {groups.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeGroup(activeGroup.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 size={13} />
                        <span>Hapus Form</span>
                      </button>
                    )}
                  </div>

                  {/* Customer Info Row */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
                    <div className="md:col-span-6">
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Nama Konsumen (Isi Sekali untuk Semua Faktur di Bawah) *
                      </label>
                      <CustomerSelect
                        customers={customers}
                        value={activeGroup.customerName}
                        onChange={(val) =>
                          updateGroupCustomer(activeGroup.id, val)
                        }
                        placeholder="Ketik nama atau pilih dari Master Konsumen..."
                        inputRef={customerInputRef}
                        required
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        No. WhatsApp / HP
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={matchedCustomer?.phone || ""}
                        placeholder="Otomatis dari Master Konsumen"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-600 placeholder:text-slate-400 outline-none cursor-default"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Termin Cepat Tab Ini
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[14, 30, 45, 60].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => applyTermToGroup(activeGroup.id, days)}
                            className={`flex-1 rounded-lg border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700 transition-colors ${
                              terminLocked ? "opacity-75" : ""
                            }`}
                            title={`Atur semua baris di tab ini menjadi termin ${days} hari`}
                          >
                            {days}h
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Duplicate Customer Name Across Tabs Helper */}
                  {duplicateCustomerTab && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          size={15}
                          className="text-amber-600 shrink-0"
                        />
                        <span>
                          Konsumen{" "}
                          <strong>{activeGroup.customerName.trim()}</strong>{" "}
                          sudah memiliki tab lain di samping.
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveGroupId(duplicateCustomerTab.id)
                          }
                          className="px-2.5 py-1 rounded-md bg-white border border-amber-300 font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
                        >
                          Pindah ke Tab Itu
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            mergeActiveGroupInto(duplicateCustomerTab.id)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 font-semibold text-white hover:bg-amber-700 transition-colors"
                        >
                          <ArrowRightLeft size={12} />
                          <span>Gabungkan Baris</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mobile View: Clean Row Cards */}
                  <div className="space-y-3 block md:hidden">
                    {activeGroup.rows.map((row, rowIndex) => {
                      const dup = isRowDuplicate(row.invoiceNumber);
                      return (
                        <div
                          key={row.id}
                          className={`rounded-lg border p-3.5 space-y-3 ${
                            dup
                              ? "border-amber-300 bg-amber-50/40"
                              : "border-slate-200 bg-slate-50/40"
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200/70">
                            <span className="font-mono tabular-nums text-xs font-extrabold text-slate-700">
                              Faktur #{rowIndex + 1}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => duplicateRow(activeGroup.id, row)}
                                className={`inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 ${
                                  addGroupLocked ? "opacity-75" : ""
                                }`}
                              >
                                <CopyPlus size={14} />
                                <span>Duplikat</span>
                              </button>
                              {activeGroup.rows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeRowFromGroup(activeGroup.id, row.id)
                                  }
                                  className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 font-semibold"
                                >
                                  <Trash2 size={14} />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              No. Faktur *
                            </label>
                            <input
                              type="text"
                              value={row.invoiceNumber}
                              onChange={(e) =>
                                updateRow(
                                  activeGroup.id,
                                  row.id,
                                  "invoiceNumber",
                                  e.target.value
                                )
                              }
                              placeholder="INV-..."
                              className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 ${
                                dup
                                  ? "border-amber-400 focus:ring-amber-500/20"
                                  : "border-slate-300 focus:border-blue-500 focus:ring-blue-500/20"
                              }`}
                            />
                            {dup && (
                              <p className="text-[11px] text-amber-700 font-medium mt-1">
                                Nomor faktur ganda atau sudah ada.
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">
                                Tanggal *
                              </label>
                              <input
                                type="date"
                                value={row.date}
                                onChange={(e) =>
                                  updateRow(
                                    activeGroup.id,
                                    row.id,
                                    "date",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">
                                Termin (Hari)
                              </label>
                              <input
                                type="number"
                                min="0"
                                disabled={terminLocked}
                                value={row.termDays}
                                onChange={(e) => {
                                  const val =
                                    e.target.value === ""
                                      ? ""
                                      : parseInt(e.target.value, 10);
                                  updateRow(
                                    activeGroup.id,
                                    row.id,
                                    "termDays",
                                    val
                                  );
                                }}
                                placeholder="30"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-blue-500 outline-none disabled:bg-slate-100"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              Jatuh Tempo *
                            </label>
                            <input
                              type="date"
                              disabled={terminLocked}
                              value={row.dueDate}
                              onChange={(e) =>
                                updateRow(
                                  activeGroup.id,
                                  row.id,
                                  "dueDate",
                                  e.target.value
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 outline-none disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              Total Tagihan (Rp) *
                            </label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                                Rp
                              </span>
                              <input
                                type="number"
                                min="1"
                                value={row.totalAmount}
                                onChange={(e) =>
                                  updateRow(
                                    activeGroup.id,
                                    row.id,
                                    "totalAmount",
                                    e.target.value
                                  )
                                }
                                placeholder="0"
                                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-bold text-slate-900 focus:border-blue-500 outline-none"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop/Tablet View: Clean Flat Ledger Table (Matching Reference) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-2 w-10 text-center">#</th>
                          <th className="py-2.5 px-2">No. Faktur *</th>
                          <th className="py-2.5 px-2 w-36">Tanggal *</th>
                          <th className="py-2.5 px-2 w-24">Termin</th>
                          <th className="py-2.5 px-2 w-36">Jatuh Tempo *</th>
                          <th className="py-2.5 px-2 text-right w-48">
                            Total Tagihan (Rp) *
                          </th>
                          <th className="py-2.5 pl-2 w-20 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeGroup.rows.map((row, rowIndex) => {
                          const dup = isRowDuplicate(row.invoiceNumber);
                          return (
                            <tr
                              key={row.id}
                              className={dup ? "bg-amber-50/40" : ""}
                            >
                              <td className="py-2.5 pr-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-400">
                                {rowIndex + 1}
                              </td>
                              <td className="py-2.5 px-2">
                                <input
                                  type="text"
                                  value={row.invoiceNumber}
                                  onChange={(e) =>
                                    updateRow(
                                      activeGroup.id,
                                      row.id,
                                      "invoiceNumber",
                                      e.target.value
                                    )
                                  }
                                  placeholder="INV-..."
                                  className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 ${
                                    dup
                                      ? "border-amber-400 text-amber-900 focus:ring-amber-500/20"
                                      : "border-slate-200 focus:border-blue-500 focus:ring-blue-500/20"
                                  }`}
                                />
                                {dup && (
                                  <span className="block text-[10px] font-semibold text-amber-700 mt-0.5">
                                    No. faktur ganda / sudah ada
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2">
                                <input
                                  type="date"
                                  value={row.date}
                                  onChange={(e) =>
                                    updateRow(
                                      activeGroup.id,
                                      row.id,
                                      "date",
                                      e.target.value
                                    )
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                                />
                              </td>
                              <td className="py-2.5 px-2">
                                <div className="relative">
                                  <input
                                    type="number"
                                    min="0"
                                    disabled={terminLocked}
                                    value={row.termDays}
                                    onChange={(e) => {
                                      const val =
                                        e.target.value === ""
                                          ? ""
                                          : parseInt(e.target.value, 10);
                                      updateRow(
                                        activeGroup.id,
                                        row.id,
                                        "termDays",
                                        val
                                      );
                                    }}
                                    className="w-full rounded-lg border border-slate-200 bg-white pl-2.5 pr-6 py-2 text-sm font-mono tabular-nums focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                                  />
                                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                                    hr
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-2">
                                <input
                                  type="date"
                                  disabled={terminLocked}
                                  value={row.dueDate}
                                  onChange={(e) =>
                                    updateRow(
                                      activeGroup.id,
                                      row.id,
                                      "dueDate",
                                      e.target.value
                                    )
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-2.5 px-2">
                                <div className="relative">
                                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                                    Rp
                                  </span>
                                  <input
                                    type="number"
                                    min="1"
                                    value={row.totalAmount}
                                    onChange={(e) =>
                                      updateRow(
                                        activeGroup.id,
                                        row.id,
                                        "totalAmount",
                                        e.target.value
                                      )
                                    }
                                    placeholder="0"
                                    className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-semibold text-right text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 pl-2 text-right">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      duplicateRow(activeGroup.id, row)
                                    }
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600 transition-colors"
                                    title="Duplikat baris ini"
                                  >
                                    <CopyPlus size={15} />
                                  </button>
                                  {activeGroup.rows.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        removeRowFromGroup(
                                          activeGroup.id,
                                          row.id
                                        )
                                      }
                                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                      title="Hapus baris ini"
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Bottom Add Row Buttons inside Active Tab */}
                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => addRowsToGroup(activeGroup.id, 1)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 ${
                        addGroupLocked ? "opacity-75" : ""
                      }`}
                    >
                      <Plus size={14} />
                      <span>Tambah Faktur Konsumen Ini</span>
                      {addGroupLocked && (
                        <Lock size={11} className="text-amber-500" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => addRowsToGroup(activeGroup.id, 3)}
                      className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 ${
                        addGroupLocked ? "opacity-75" : ""
                      }`}
                    >
                      <Plus size={13} />
                      <span>3 Faktur</span>
                      {addGroupLocked && (
                        <Lock size={11} className="text-amber-500" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Summary & Action Footer (Matches Reference Footer) */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
            <span>
              Konsumen:{" "}
              <strong className="font-mono tabular-nums text-slate-900">
                {batchStats.customerCount}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              Total Faktur:{" "}
              <strong className="font-mono tabular-nums text-slate-900">
                {batchStats.validCount}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              Total Tagihan:{" "}
              <strong className="font-mono tabular-nums text-emerald-700">
                {formatCurrency(batchStats.totalNominal)}
              </strong>
            </span>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              className={`inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap ${
                saveLocked ? "opacity-80" : ""
              }`}
            >
              {saveLocked ? (
                <Lock size={16} className="text-amber-200" />
              ) : (
                <CheckCircle2 size={16} />
              )}
              <span>
                {saveLocked ? "Simpan Faktur (Terkunci)" : "Simpan Faktur"}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* Duplicate Invoice Number Confirmation Modal */}
      {duplicateDraftInvoices && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDuplicateDraftInvoices(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900">
                  Nomor Faktur Ganda Terdeteksi
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateDraftInvoices(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Tutup dialog"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Terdapat nomor faktur yang sama dengan data faktur sebelumnya
              atau ganda di dalam daftar ini. Apakah Anda ingin membuatkan
              akhiran nomor faktur baru secara otomatis (mis.{" "}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                -1
              </code>
              ) sebelum menyimpan?
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDuplicateDraftInvoices(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                onClick={handleConfirmAutoRenameDuplicates}
                className="px-4 py-2 rounded-lg bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 transition-colors"
              >
                Buatkan Otomatis & Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
