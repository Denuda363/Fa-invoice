import { doc, setDoc } from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";
import { db } from "../firebase";
import {
  ActivityLogCategory,
  ActivityLogEntry,
  AppAccountRole,
  AuthenticatedAppUser,
} from "../types";
import {
  apiFetch,
  getCurrentDatabaseProvider,
  getDeveloperSessionToken,
} from "./authSessionBridge";

export const ACTIVITY_LOGS_COLLECTION = "activityLogs";

interface ActorSnapshot {
  username: string;
  displayName: string;
  role: AppAccountRole | "guest";
}

let activeActor: ActorSnapshot = {
  username: "Pengguna (Tanpa Login)",
  displayName: "",
  role: "guest",
};

let developerActivitySuppressed = false;

export function setDeveloperActivitySuppressed(suppressed: boolean): void {
  developerActivitySuppressed = Boolean(suppressed);
}

export function isDeveloperActionCode(action?: string | null): boolean {
  const code = (action || "").trim().toUpperCase();
  return code.startsWith("DEV_") || code.startsWith("DEVELOPER_");
}

export function isDeveloperActivityEntry(
  entry: Pick<ActivityLogEntry, "action" | "actorUsername"> & { actorRole?: string }
): boolean {
  if (isDeveloperActionCode(entry.action)) return true;
  if ((entry.actorRole || "").trim().toLowerCase() === "developer") return true;
  if ((entry.actorUsername || "").trim().toLowerCase() === "developer") return true;
  return false;
}

export function setCurrentActivityActor(user: AuthenticatedAppUser | null): void {
  if (!user) {
    activeActor = {
      username: "Pengguna (Tanpa Login)",
      displayName: "",
      role: "guest",
    };
    return;
  }
  activeActor = {
    username: user.username.trim().slice(0, 80) || "Pengguna",
    displayName: (user.displayName || "").trim().slice(0, 100),
    role: user.role,
  };
}

export interface LogActivityInput {
  category: ActivityLogCategory;
  action: string;
  title: string;
  description?: string;
  targetId?: string;
  actorOverride?: Partial<ActorSnapshot>;
}

export async function logActivity(input: LogActivityInput): Promise<void> {
  // Never record any developer activity (during unlocked developer session or DEV_* action codes)
  if (developerActivitySuppressed || getDeveloperSessionToken()) {
    return;
  }
  if (isDeveloperActionCode(input.action)) {
    return;
  }

  const actorUsername =
    (input.actorOverride?.username ?? activeActor.username)
      .trim()
      .slice(0, 80) || "Sistem";
  const actorDisplayName = (
    input.actorOverride?.displayName ?? activeActor.displayName
  )
    .trim()
    .slice(0, 100);
  const actorRole: AppAccountRole | "guest" =
    input.actorOverride?.role ?? activeActor.role;

  if (
    actorUsername.toLowerCase() === "developer" ||
    (actorRole as string).toLowerCase() === "developer"
  ) {
    return;
  }

  const id = `log-${uuidv4().replace(/-/g, "").slice(0, 14)}`;
  const entry: ActivityLogEntry = {
    id,
    category: input.category,
    action: input.action.trim().slice(0, 80) || "ACTION",
    title: input.title.trim().slice(0, 160) || "Aktivitas",
    description: (input.description || "").trim().slice(0, 1500),
    actorUsername,
    actorDisplayName,
    actorRole,
    targetId: (input.targetId || "").trim().slice(0, 120),
    createdAt: new Date().toISOString(),
  };

  try {
    if (getCurrentDatabaseProvider() === "supabase") {
      await apiFetch("/api/supabase/activity-logs", {
        method: "POST",
        body: JSON.stringify(entry),
      });
    } else {
      await setDoc(doc(db, ACTIVITY_LOGS_COLLECTION, id), entry);
    }
  } catch (err) {
    console.error("Failed to write activity log:", err);
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function downloadBlobAndMeasure(blob: Blob, filename: string): number {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return blob.size;
}

export function writeXlsxAndMeasure(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  xlsxWriteFn: (workbook: any, opts: { bookType: "xlsx"; type: "array" }) => ArrayBuffer | Uint8Array,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  workbook: any,
  filename: string
): number {
  const rawBuffer = xlsxWriteFn(workbook, { bookType: "xlsx", type: "array" });
  const bytes = rawBuffer instanceof Uint8Array ? rawBuffer : new Uint8Array(rawBuffer);
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return downloadBlobAndMeasure(blob, filename);
}

export type FileTransferDirection = "UPLOAD" | "DOWNLOAD" | null;

export function getFileTransferDirection(entry: ActivityLogEntry): FileTransferDirection {
  const code = (entry.action || "").toUpperCase();
  if (
    code.startsWith("UPLOAD_") ||
    code.startsWith("IMPORT_") ||
    code.startsWith("RESTORE_")
  ) {
    return "UPLOAD";
  }
  if (
    code.startsWith("DOWNLOAD_") ||
    code.startsWith("EXPORT_") ||
    code.startsWith("BACKUP_") ||
    code.startsWith("PRINT_") ||
    code.endsWith("_COPIED")
  ) {
    return "DOWNLOAD";
  }
  return null;
}

export function isFileTransferLog(entry: ActivityLogEntry): boolean {
  return getFileTransferDirection(entry) !== null;
}
