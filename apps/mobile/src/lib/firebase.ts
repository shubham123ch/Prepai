declare const process: { env?: Record<string, string | undefined> };

export interface MobileAuthSession {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  refreshToken: string;
  expiresAtMs: number;
}

const FIREBASE_API_KEY = process.env?.EXPO_PUBLIC_FIREBASE_API_KEY ?? "demo-prepai-key";
const AUTH_EMULATOR_HOST = process.env?.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "";

function getIdentityToolkitBase(): string {
  if (AUTH_EMULATOR_HOST) {
    const clean = AUTH_EMULATOR_HOST.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return `http://${clean}/identitytoolkit.googleapis.com/v1`;
  }
  return "https://identitytoolkit.googleapis.com/v1";
}

function getSecureTokenBase(): string {
  if (AUTH_EMULATOR_HOST) {
    const clean = AUTH_EMULATOR_HOST.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return `http://${clean}/securetoken.googleapis.com/v1`;
  }
  return "https://securetoken.googleapis.com/v1";
}

let currentSession: MobileAuthSession | null = null;

export function getMobileSession(): MobileAuthSession | null {
  return currentSession;
}

export function clearMobileSession(): void {
  currentSession = null;
}

async function callAuthEndpoint<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Authentication failed (${res.status})`);
  }
  return data;
}

interface AuthPayload {
  localId: string;
  email: string;
  displayName?: string;
  idToken: string;
  refreshToken: string;
  expiresIn: string;
}

export async function signInMobileWithEmail(
  email: string,
  password: string
): Promise<MobileAuthSession> {
  const base = getIdentityToolkitBase();
  const data = await callAuthEndpoint<AuthPayload>(
    `${base}/accounts:signInWithPassword?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    { email, password, returnSecureToken: true }
  );
  currentSession = {
    uid: data.localId,
    email: data.email,
    displayName: data.displayName ?? data.email.split("@")[0] ?? "Student",
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAtMs: Date.now() + Number(data.expiresIn || 3600) * 1000,
  };
  return currentSession;
}

export async function registerMobileWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<MobileAuthSession> {
  const base = getIdentityToolkitBase();
  const data = await callAuthEndpoint<AuthPayload>(
    `${base}/accounts:signUp?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    { email, password, displayName: displayName?.trim() || undefined, returnSecureToken: true }
  );
  currentSession = {
    uid: data.localId,
    email: data.email,
    displayName: displayName?.trim() || data.email.split("@")[0] || "Student",
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAtMs: Date.now() + Number(data.expiresIn || 3600) * 1000,
  };
  return currentSession;
}

export async function getMobileAccessToken(): Promise<string | null> {
  if (!currentSession) return null;
  if (Date.now() < currentSession.expiresAtMs - 60_000) {
    return currentSession.idToken;
  }
  try {
    const res = await fetch(
      `${getSecureTokenBase()}/token?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(
          currentSession.refreshToken
        )}`,
      }
    );
    if (!res.ok) return currentSession.idToken;
    const refreshed = (await res.json()) as {
      id_token?: string;
      refresh_token?: string;
      expires_in?: string;
    };
    if (refreshed.id_token) {
      currentSession = {
        ...currentSession,
        idToken: refreshed.id_token,
        refreshToken: refreshed.refresh_token ?? currentSession.refreshToken,
        expiresAtMs: Date.now() + Number(refreshed.expires_in || 3600) * 1000,
      };
    }
    return currentSession.idToken;
  } catch {
    return currentSession.idToken;
  }
}
