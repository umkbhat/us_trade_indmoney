import {
  envAccessToken,
  envClientId,
  envMpin,
  envTotpSecret,
  totpReady,
} from "@/lib/credentials";
import { sql } from "@/lib/db";
import { writeLocalAccessToken } from "@/lib/local-env";
import { generateTotp } from "@/lib/totp";

type StoredToken = {
  access_token: string;
  expires_at: number | null;
};

const memory = globalThis as unknown as {
  indmoneyToken?: string;
  indmoneyTokenExp?: number | null;
  indmoneyRefreshAt?: number;
};

function jwtExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

function stillValid(token: string, expiresAt: number | null): boolean {
  const exp = expiresAt ?? jwtExpiry(token);
  if (exp == null) return true;
  return exp * 1000 > Date.now() + 60_000;
}

async function readStoredToken(): Promise<StoredToken | null> {
  try {
    const rows = await sql<StoredToken>(
      "select access_token, expires_at from indmoney_session where id = 1",
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

async function writeStoredToken(token: string, expiresAt: number | null): Promise<void> {
  try {
    await sql(
      `insert into indmoney_session (id, access_token, expires_at, updated_at)
       values (1, $1, $2, now())
       on conflict (id) do update
       set access_token = excluded.access_token,
           expires_at = excluded.expires_at,
           updated_at = now()`,
      [token, expiresAt],
    );
  } catch {
    // Memory still holds the token for this process if persistence is unavailable.
  }
}

function remember(token: string, expiresAt: number | null) {
  memory.indmoneyToken = token;
  memory.indmoneyTokenExp = expiresAt ?? jwtExpiry(token);
}

export function canUseLiveAccount(): boolean {
  return Boolean(envAccessToken() || totpReady() || memory.indmoneyToken);
}

export async function getAccessToken(): Promise<string> {
  if (memory.indmoneyToken && stillValid(memory.indmoneyToken, memory.indmoneyTokenExp ?? null)) {
    return memory.indmoneyToken;
  }

  const stored = await readStoredToken();
  if (stored?.access_token && stillValid(stored.access_token, stored.expires_at)) {
    remember(stored.access_token, stored.expires_at);
    return stored.access_token;
  }

  const envToken = envAccessToken();
  if (envToken && stillValid(envToken, jwtExpiry(envToken))) {
    remember(envToken, jwtExpiry(envToken));
    return envToken;
  }

  if (totpReady()) {
    return refreshAccessToken();
  }

  if (envToken) return envToken;
  throw new Error("INDmoney token is not configured.");
}

export async function refreshAccessToken(): Promise<string> {
  if (!totpReady()) {
    throw new Error("Client ID, MPIN, and TOTP secret must be set before a token can be generated.");
  }
  const last = memory.indmoneyRefreshAt ?? 0;
  if (Date.now() - last < 60_000 && memory.indmoneyToken) {
    return memory.indmoneyToken;
  }

  const clientId = envClientId();
  const mpin = envMpin();
  const secret = envTotpSecret();
  if (!clientId || !mpin || !secret) {
    throw new Error("Client ID, MPIN, and TOTP secret must be set before a token can be generated.");
  }

  const response = await fetch("https://api.indmoney.com/generate/token", {
    method: "POST",
    headers: {
      "x-api-key": clientId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mpin,
      totp: generateTotp(secret),
    }),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => ({}))) as {
    token?: string;
    expires_in?: number;
    message?: string;
  };
  if (!response.ok || !payload.token) {
    throw new Error(payload.message || `Token generation failed with HTTP ${response.status}`);
  }

  const expiresAt = typeof payload.expires_in === "number" ? payload.expires_in : jwtExpiry(payload.token);
  remember(payload.token, expiresAt);
  memory.indmoneyRefreshAt = Date.now();
  await writeStoredToken(payload.token, expiresAt);
  await writeLocalAccessToken(payload.token).catch(() => undefined);
  return payload.token;
}

export function clearRememberedToken() {
  memory.indmoneyToken = undefined;
  memory.indmoneyTokenExp = undefined;
}
