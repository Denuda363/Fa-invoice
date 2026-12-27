import { CustomerFollowUpRecord, InactiveCustomerDataset } from "../types";

const DB_NAME = "af_faktur_inactive_customers_db";
const DB_VERSION = 1;
const STORE_NAME = "datasets";
const DATASET_KEY = "active_purchase_report_v1";
const FOLLOW_UP_STORAGE_KEY = "af_faktur_inactive_followups_v1";
const FALLBACK_DATASET_STORAGE_KEY = "af_faktur_inactive_dataset_fallback_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB tidak tersedia"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Gagal membuka IndexedDB"));
  });
}

export async function loadInactiveCustomerDataset(): Promise<InactiveCustomerDataset | null> {
  try {
    const db = await openDb();
    return await new Promise<InactiveCustomerDataset | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DATASET_KEY);
      req.onsuccess = () => {
        const result = req.result as InactiveCustomerDataset | undefined;
        resolve(result && Array.isArray(result.customers) ? result : null);
      };
      req.onerror = () => reject(req.error || new Error("Gagal membaca dataset"));
    });
  } catch {
    try {
      const raw = window.localStorage.getItem(FALLBACK_DATASET_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as InactiveCustomerDataset;
      return parsed && Array.isArray(parsed.customers) ? parsed : null;
    } catch {
      return null;
    }
  }
}

export async function saveInactiveCustomerDataset(
  dataset: InactiveCustomerDataset
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(dataset, DATASET_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error("Gagal menyimpan dataset"));
    });
    // Clear any stale fallback copy once saved in IndexedDB
    try {
      window.localStorage.removeItem(FALLBACK_DATASET_STORAGE_KEY);
    } catch {
      // ignore
    }
  } catch {
    window.localStorage.setItem(FALLBACK_DATASET_STORAGE_KEY, JSON.stringify(dataset));
  }
}

export async function clearInactiveCustomerDataset(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(DATASET_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error("Gagal menghapus dataset"));
    });
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(FALLBACK_DATASET_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function loadFollowUpMap(): Record<string, CustomerFollowUpRecord> {
  try {
    const raw = window.localStorage.getItem(FOLLOW_UP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CustomerFollowUpRecord>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFollowUpMap(map: Record<string, CustomerFollowUpRecord>): void {
  try {
    window.localStorage.setItem(FOLLOW_UP_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    console.error("Failed saving customer follow-up notes:", err);
  }
}

const MESSAGE_TEMPLATE_STORAGE_KEY = "af_faktur_inactive_msg_template_v1";

export function loadMessageTemplate(): string | null {
  try {
    const raw = window.localStorage.getItem(MESSAGE_TEMPLATE_STORAGE_KEY);
    return raw && raw.trim() ? raw : null;
  } catch {
    return null;
  }
}

export function saveMessageTemplate(template: string): void {
  try {
    window.localStorage.setItem(MESSAGE_TEMPLATE_STORAGE_KEY, template);
  } catch (err) {
    console.error("Failed saving WhatsApp message template:", err);
  }
}
