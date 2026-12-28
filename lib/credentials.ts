export type CredentialStatus = {
  access_token: boolean;
  client_id: boolean;
  mpin: boolean;
  totp_secret: boolean;
  totp_ready: boolean;
};

function present(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

export function envAccessToken(): string | null {
  const value = process.env.IND_MONEY_ACCESS_TOKEN?.trim();
  return value ? value : null;
}

export function envClientId(): string | null {
  const value = process.env.IND_MONEY_CLIENT_ID?.trim();
  return value ? value : null;
}

export function envMpin(): string | null {
  const value = process.env.IND_MONEY_MPIN?.trim();
  return value ? value : null;
}

export function envTotpSecret(): string | null {
  const value = process.env.IND_MONEY_TOTP_SECRET?.trim();
  return value ? value : null;
}

export function totpReady(): boolean {
  return Boolean(envClientId() && envMpin() && envTotpSecret());
}

export function credentialStatus(): CredentialStatus {
  const clientId = present("IND_MONEY_CLIENT_ID");
  const mpin = present("IND_MONEY_MPIN");
  const totpSecret = present("IND_MONEY_TOTP_SECRET");
  return {
    access_token: present("IND_MONEY_ACCESS_TOKEN"),
    client_id: clientId,
    mpin,
    totp_secret: totpSecret,
    totp_ready: clientId && mpin && totpSecret,
  };
}
