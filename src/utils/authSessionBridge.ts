import type { DatabaseProvider } from "../types";

let appSessionToken: string | null = null;
let developerSessionToken: string | null = null;
let currentDatabaseProvider: DatabaseProvider = "firebase";

const sessionListeners = new Set<() => void>();

function notifySessionListeners() {
  sessionListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  });
}

export function onSessionTokenChange(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function getAppSessionToken(): string | null {
  return appSessionToken;
}

export function setAppSessionToken(token: string | null): void {
  const next = token && token.trim() ? token.trim() : null;
  if (appSessionToken === next) return;
  appSessionToken = next;
  notifySessionListeners();
}

export function getDeveloperSessionToken(): string | null {
  return developerSessionToken;
}

export function setDeveloperSessionToken(token: string | null): void {
  const next = token && token.trim() ? token.trim() : null;
  if (developerSessionToken === next) return;
  developerSessionToken = next;
  notifySessionListeners();
}

export function getPreferredAuthToken(preferDeveloper = false): string | null {
  if (preferDeveloper) {
    return developerSessionToken || appSessionToken;
  }
  return appSessionToken || developerSessionToken;
}

export function getCurrentDatabaseProvider(): DatabaseProvider {
  return currentDatabaseProvider;
}

export function setCurrentDatabaseProvider(provider: DatabaseProvider): void {
  currentDatabaseProvider = provider;
}

export type FetchTransport = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

let customFetchTransport: FetchTransport | null = null;

export function setApiFetchTransport(transport: FetchTransport | null): void {
  customFetchTransport = transport;
}

function runFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (customFetchTransport) {
    return customFetchTransport(input, init);
  }
  return fetch(input, init);
}

export async function apiFetch(
  input: string,
  init: RequestInit & { preferDeveloperToken?: boolean } = {}
): Promise<Response> {
  const { preferDeveloperToken, headers: rawHeaders, ...rest } = init;
  const headers = new Headers(rawHeaders || {});
  if (!headers.has("Content-Type") && rest.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  const token = getPreferredAuthToken(Boolean(preferDeveloperToken));
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return runFetch(input, {
    ...rest,
    headers,
  });
}

export async function requestWorkspaceSessionToken(): Promise<string | null> {
  try {
    const res = await runFetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "workspace" }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; token?: string };
    if (data.ok && data.token) {
      setAppSessionToken(data.token);
      return data.token;
    }
  } catch {
    // offline or server restarting
  }
  return null;
}

export interface SessionAuthAttemptResult {
  ok: boolean;
  token: string | null;
  status?: number;
  error?: string;
  cooldownSeconds?: number;
}

export async function requestLoginSessionTokenDetailed(
  username: string,
  password: string
): Promise<SessionAuthAttemptResult> {
  try {
    const res = await runFetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "login", username, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      error?: string;
      cooldownSeconds?: number;
    };
    if (res.ok && data.ok && data.token) {
      setAppSessionToken(data.token);
      return { ok: true, token: data.token, status: res.status };
    }
    return {
      ok: false,
      token: null,
      status: res.status,
      error: data.error,
      cooldownSeconds: data.cooldownSeconds,
    };
  } catch {
    return { ok: false, token: null };
  }
}

export async function requestLoginSessionToken(
  username: string,
  password: string
): Promise<string | null> {
  const result = await requestLoginSessionTokenDetailed(username, password);
  return result.token;
}

export async function requestDeveloperSessionTokenDetailed(
  pin: string
): Promise<SessionAuthAttemptResult> {
  try {
    const res = await runFetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "developer", pin }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      error?: string;
      cooldownSeconds?: number;
    };
    if (res.ok && data.ok && data.token) {
      setDeveloperSessionToken(data.token);
      return { ok: true, token: data.token, status: res.status };
    }
    return {
      ok: false,
      token: null,
      status: res.status,
      error: data.error,
      cooldownSeconds: data.cooldownSeconds,
    };
  } catch {
    return { ok: false, token: null };
  }
}

export async function requestDeveloperSessionToken(pin: string): Promise<string | null> {
  const result = await requestDeveloperSessionTokenDetailed(pin);
  return result.token;
}

