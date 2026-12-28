export type RestrictedName = {
  symbol: string;
  company: string;
  note: string;
};

/**
 * Employment restriction list. These names cannot be bought or sold by any
 * automated path on this desk, including preview tickets that later become orders.
 *
 * UHG and BHGE are the names requested. UNH and BKR are the current listed
 * tickers for UnitedHealth Group and Baker Hughes, so the restriction still
 * holds if an order uses the live symbol.
 */
export const COMPLIANCE_BLOCKLIST: RestrictedName[] = [
  {
    symbol: "UHG",
    company: "UnitedHealth Group",
    note: "Requested block. Current listed ticker is UNH.",
  },
  {
    symbol: "UNH",
    company: "UnitedHealth Group",
    note: "Current listed ticker for UnitedHealth Group.",
  },
  {
    symbol: "BHGE",
    company: "Baker Hughes",
    note: "Requested block. Current listed ticker is BKR.",
  },
  {
    symbol: "BKR",
    company: "Baker Hughes",
    note: "Current listed ticker for Baker Hughes. BHGE was the former ticker.",
  },
];

const BLOCKED = new Set(COMPLIANCE_BLOCKLIST.map((row) => row.symbol));

export function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function isComplianceBlocked(symbol: string): boolean {
  return BLOCKED.has(normalizeSymbol(symbol));
}

export function complianceBlockReason(symbol: string): string | null {
  const wanted = normalizeSymbol(symbol);
  const row = COMPLIANCE_BLOCKLIST.find((item) => item.symbol === wanted);
  if (!row) return null;
  return `${wanted} is blocklisted because of an employment restriction on ${row.company}. Automated buys and sells are refused.`;
}

export function blockedSymbols(): string[] {
  return COMPLIANCE_BLOCKLIST.map((row) => row.symbol);
}
