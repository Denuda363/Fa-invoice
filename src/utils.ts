import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, type FormatOptions } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatCurrency = (amount: number) => {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(safeAmount);
};

export function toLocalISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayLocalISO(): string {
  return toLocalISODate(new Date());
}

/**
 * Parses YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or ISO timestamps into a local calendar Date (at 00:00:00 local time for date-only strings).
 * Avoids the JS `new Date("YYYY-MM-DD")` UTC-midnight backward-day shift in negative UTC offsets.
 */
export function parseLocalDate(dateStr?: string | null): Date | null {
  if (!dateStr || typeof dateStr !== "string") return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return d;
    }
    return null;
  }

  const slashOrDashDMY = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashOrDashDMY) {
    const day = Number(slashOrDashDMY[1]);
    const month = Number(slashOrDashDMY[2]);
    const year = Number(slashOrDashDMY[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return d;
    }
    return null;
  }

  const slashYMD = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (slashYMD) {
    const year = Number(slashYMD[1]);
    const month = Number(slashYMD[2]);
    const day = Number(slashYMD[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return d;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function addDaysLocalISO(dateStr: string, days: number): string {
  const base = parseLocalDate(dateStr) || new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (Number.isFinite(days) ? Math.trunc(days) : 0));
  return toLocalISODate(next);
}

export function diffCalendarDays(targetDateStr?: string | null, baseDateStr?: string | null): number | null {
  const target = parseLocalDate(targetDateStr);
  if (!target) return null;
  const base = baseDateStr ? parseLocalDate(baseDateStr) : new Date();
  if (!base) return null;

  const targetUtcMidnight = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const baseUtcMidnight = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.round((targetUtcMidnight - baseUtcMidnight) / 86400000);
}

export function safeFormatDate(
  dateStr: string | Date | null | undefined,
  pattern: string,
  options?: FormatOptions,
  fallback = "-"
): string {
  if (!dateStr) return fallback;
  const d = dateStr instanceof Date ? (Number.isNaN(dateStr.getTime()) ? null : dateStr) : parseLocalDate(dateStr);
  if (!d) return fallback;
  try {
    return format(d, pattern, options);
  } catch {
    return fallback;
  }
}

export function normalizeExcelDateToISO(raw: unknown, fallback = ""): string {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Excel epoch starts at 1899-12-30 UTC (accounts for Excel 1900 leap year bug)
    const utcMs = Math.round((raw - 25569) * 86400000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      const year = d.getUTCFullYear();
      const month = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }
    return fallback;
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return toLocalISODate(raw);
  }
  const str = String(raw).trim();
  if (!str) return fallback;
  const parsed = parseLocalDate(str);
  if (parsed) {
    return toLocalISODate(parsed);
  }
  return fallback;
}
