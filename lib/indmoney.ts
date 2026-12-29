import { credentialStatus, totpReady } from "@/lib/credentials";
import { blockedSymbols, isComplianceBlocked } from "@/lib/restrictions";
import { sampleOverview, SAMPLE_QUOTES } from "@/lib/sample-data";
import {
  canUseLiveAccount,
  clearRememberedToken,
  getAccessToken,
  refreshAccessToken,
} from "@/lib/session-token";
import type {
  Holding,
  Instrument,
  MarketStatus,
  Overview,
  Quote,
  ScreenResult,
  UniverseStats,
  Wallet,
} from "@/lib/types";

const BASE = "https://api.indmoney.com/global";

type CacheBox<T> = { at: number; value: T };

let instrumentCache: CacheBox<Instrument[]> | null = null;
let lastQuoteCall = 0;

export function hasLiveToken(): boolean {
  return canUseLiveAccount();
}

export function liveTradingEnabled(): boolean {
  return process.env.LIVE_TRADING === "1";
}

async function apiGet(path: string, accept = "application/json"): Promise<Response> {
  const access = await getAccessToken();
  const response = await fetch(`${BASE}${path}`, {
    headers: {
      Authorization: access,
      Accept: accept,
    },
    cache: "no-store",
  });
  if ((response.status === 401 || response.status === 403) && totpReady()) {
    clearRememberedToken();
    const fresh = await refreshAccessToken();
    return fetch(`${BASE}${path}`, {
      headers: {
        Authorization: fresh,
        Accept: accept,
      },
      cache: "no-store",
    });
  }
  return response;
}

async function readJson(path: string): Promise<unknown> {
  const response = await apiGet(path);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`INDmoney ${path} failed with HTTP ${response.status}`);
  }
  return JSON.parse(text) as unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function truthy(value: unknown): boolean {
  return String(value).trim().toLowerCase() === "true";
}

export async function getMarketStatus(): Promise<MarketStatus | null> {
  const payload = asRecord(await readJson("/v1/market/status"));
  const rows = Array.isArray(payload.data) ? payload.data : [];
  const us = rows.map(asRecord).find((row) => row.exchange === "US");
  if (!us) return null;
  return {
    exchange: "US",
    is_open: Boolean(us.is_open),
    is_market_day: Boolean(us.is_market_day),
    session: str(us.session) || "CLOSED",
    extended_hours_live: Boolean(us.extended_hours_live),
    next_market_open: num(us.next_market_open) ?? 0,
    next_market_close: num(us.next_market_close) ?? 0,
    server_time: num(us.server_time) ?? 0,
  };
}

export async function getAccountStatus(): Promise<string> {
  const payload = asRecord(await readJson("/v1/user/profile"));
  const data = asRecord(payload.data);
  if (typeof data.status === "string") return data.status;
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const first = asRecord(accounts[0]);
  return str(first.status) || "UNKNOWN";
}

export async function getWallet(): Promise<Wallet | null> {
  const payload = asRecord(await readJson("/v1/wallet"));
  const data = asRecord(payload.data);
  const wallets = Array.isArray(data.wallets) ? data.wallets : [];
  const first = asRecord(wallets[0]);
  if (!first.wallet && first.trading_balance == null) return null;
  return {
    wallet: str(first.wallet) || "INDmoney Wallet",
    currency: str(first.currency) || "USD",
    trading_balance: num(first.trading_balance) ?? 0,
    withdrawable_balance: num(first.withdrawable_balance) ?? 0,
    blocked_balance: num(first.blocked_balance) ?? 0,
    actual_trading_balance: num(first.actual_trading_balance) ?? 0,
  };
}

export async function getActiveHoldings(): Promise<Holding[]> {
  const holdings: Holding[] = [];
  let offset = 0;
  for (let page = 0; page < 20; page += 1) {
    const payload = asRecord(
      await readJson(`/v1/portfolio?is_active=true&limit=10&offset=${offset}`),
    );
    const data = asRecord(payload.data);
    const rows = Array.isArray(data.holdings) ? data.holdings : [];
    for (const row of rows) {
      const item = asRecord(row);
      holdings.push({
        security_id: str(item.security_id),
        symbol: str(item.symbol).toUpperCase(),
        quantity: num(item.quantity) ?? 0,
        avg_price: num(item.avg_price) ?? 0,
        invested_amount: num(item.invested_amount),
        is_active: item.is_active !== false,
        live_price: null,
        market_value: null,
        pnl: null,
        pnl_pct: null,
        frozen: true,
      });
    }
    if (!data.has_more) break;
    offset = num(data.next_offset) ?? offset + rows.length;
  }
  return holdings;
}

function parseCsv(text: string): Instrument[] {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]);
  const index = Object.fromEntries(headers.map((header, i) => [header, i]));
  const rows: Instrument[] = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line);
    const get = (key: string) => cols[index[key]] ?? "";
    rows.push({
      security_id: get("SECURITY_ID"),
      symbol: get("SYMBOL").toUpperCase(),
      name: get("NAME"),
      exchange: get("EXCHANGE"),
      region: get("REGION"),
      instrument_type: get("INSTRUMENT_TYPE"),
      isin: get("ISIN"),
      trade_status: get("TRADE_STATUS"),
      is_tradable: truthy(get("IS_TRADABLE")),
      is_fractionable: truthy(get("IS_FRACTIONABLE")),
      ext_hours_eligible: truthy(get("EXT_HOURS_ELIGIBLE")),
      tick_size: Number(get("TICK_SIZE")) || 0.01,
    });
  }
  return rows;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === "," && !quoted) {
      out.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

export async function getInstruments(): Promise<Instrument[]> {
  const now = Date.now();
  if (instrumentCache && now - instrumentCache.at < 12 * 60 * 60 * 1000) {
    return instrumentCache.value;
  }
  const response = await apiGet("/v1/market/instruments", "text/csv");
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Instrument download failed with HTTP ${response.status}`);
  }
  const rows = parseCsv(text);
  instrumentCache = { at: now, value: rows };
  return rows;
}

export function universeStats(rows: Instrument[]): UniverseStats {
  const us = rows.filter((row) => row.region.toUpperCase() === "US");
  const stocks = us.filter((row) => row.instrument_type.toUpperCase() === "STOCK");
  const etfs = us.filter((row) => row.instrument_type.toUpperCase() === "ETF");
  return {
    total_rows: rows.length,
    us_rows: us.length,
    us_stocks: stocks.length,
    us_etfs: etfs.length,
    us_tradable: us.filter((row) => row.is_tradable).length,
    us_stocks_tradable: stocks.filter((row) => row.is_tradable).length,
    us_etfs_tradable: etfs.filter((row) => row.is_tradable).length,
    fractionable: us.filter((row) => row.is_fractionable).length,
    extended_hours: us.filter((row) => row.ext_hours_eligible).length,
    uk_rows: rows.filter((row) => row.region.toUpperCase() === "UK").length,
  };
}

async function throttleQuotes() {
  const wait = 220 - (Date.now() - lastQuoteCall);
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastQuoteCall = Date.now();
}

export async function getFullQuotes(ids: string[]): Promise<Record<string, Record<string, unknown>>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out: Record<string, Record<string, unknown>> = {};
  for (let i = 0; i < unique.length; i += 1000) {
    await throttleQuotes();
    const chunk = unique.slice(i, i + 1000);
    const payload = asRecord(
      await readJson(`/v1/market/quotes/full?security_ids=${chunk.join(",")}`),
    );
    const data = asRecord(payload.data);
    for (const [key, value] of Object.entries(data)) {
      out[key] = asRecord(value);
    }
  }
  return out;
}

function spreadPct(bid: number | null, ask: number | null, last: number | null): number | null {
  if (bid == null || ask == null || !last) return null;
  return Math.round((((ask - bid) / last) * 100) * 1000) / 1000;
}

export function toQuote(
  raw: Record<string, unknown>,
  instrument: Instrument | undefined,
  frozen: Set<string>,
): Quote {
  const symbol = str(raw.symbol || instrument?.symbol).toUpperCase();
  const last = num(raw.live_price);
  const bid = num(raw.bid_price);
  const ask = num(raw.ask_price);
  return {
    security_id: str(raw.security_id || instrument?.security_id),
    symbol,
    name: instrument?.name,
    live_price: last,
    day_change_percentage: num(raw.day_change_percentage),
    day_open: num(raw.day_open),
    day_high: num(raw.day_high),
    day_low: num(raw.day_low),
    prev_close: num(raw.prev_close),
    bid_price: bid,
    ask_price: ask,
    volume: num(raw.volume),
    session: str(raw.session) || "CLOSED",
    spread_pct: spreadPct(bid, ask, last),
    frozen: frozen.has(symbol),
    blocked: isComplianceBlocked(symbol),
    tradable:
      Boolean(instrument?.is_tradable) &&
      !frozen.has(symbol) &&
      !isComplianceBlocked(symbol),
  };
}

function enrichHoldings(holdings: Holding[], quotes: Record<string, Record<string, unknown>>): Holding[] {
  return holdings.map((holding) => {
    const quote = quotes[holding.security_id];
    const live = quote ? num(quote.live_price) : null;
    const invested = holding.invested_amount ?? holding.quantity * holding.avg_price;
    const market = live == null ? null : holding.quantity * live;
    const pnl = market == null ? null : market - invested;
    return {
      ...holding,
      live_price: live,
      market_value: market,
      pnl,
      pnl_pct: pnl == null || invested === 0 ? null : (pnl / invested) * 100,
      frozen: true,
    };
  });
}

export async function loadOverview(): Promise<Overview> {
  if (!hasLiveToken()) {
    return { ...sampleOverview(), credentials: credentialStatus() };
  }

  const [market, account, wallet, holdings, instruments] = await Promise.all([
    getMarketStatus(),
    getAccountStatus(),
    getWallet(),
    getActiveHoldings(),
    getInstruments(),
  ]);
  const quotes = await getFullQuotes(holdings.map((holding) => holding.security_id));
  const enriched = enrichHoldings(holdings, quotes);
  return {
    mode: "live",
    account_status: account,
    market,
    wallet,
    holdings: enriched,
    frozen_symbols: enriched.map((holding) => holding.symbol),
    blocked_symbols: blockedSymbols(),
    universe: universeStats(instruments),
    live_trading_enabled: liveTradingEnabled(),
    credentials: credentialStatus(),
    notice: null,
  };
}

export async function screenUniverse(filters: {
  min_price: number;
  min_volume: number;
  max_spread_pct: number;
}): Promise<ScreenResult> {
  if (!hasLiveToken()) {
    const rows = SAMPLE_QUOTES.filter((row) => {
      if ((row.live_price ?? 0) < filters.min_price) return false;
      if ((row.volume ?? 0) < filters.min_volume) return false;
      if ((row.spread_pct ?? 99) > filters.max_spread_pct) return false;
      return true;
    });
    return {
      mode: "sample",
      scanned: SAMPLE_QUOTES.length,
      quoted: SAMPLE_QUOTES.length,
      rows,
      filters,
    };
  }

  const [holdings, instruments] = await Promise.all([getActiveHoldings(), getInstruments()]);
  const frozen = new Set(holdings.map((holding) => holding.symbol));
  const candidates = instruments.filter(
    (row) =>
      row.region.toUpperCase() === "US" &&
      row.instrument_type.toUpperCase() === "STOCK" &&
      row.is_tradable,
  );
  const quotes = await getFullQuotes(candidates.map((row) => row.security_id));
  const byId = new Map(candidates.map((row) => [row.security_id, row]));
  const rows = Object.values(quotes)
    .map((raw) => toQuote(raw, byId.get(str(raw.security_id)), frozen))
    .filter((row) => {
      if ((row.live_price ?? 0) < filters.min_price) return false;
      if ((row.volume ?? 0) < filters.min_volume) return false;
      if (row.spread_pct != null && row.spread_pct > filters.max_spread_pct) return false;
      return row.live_price != null;
    })
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, 75);

  return {
    mode: "live",
    scanned: candidates.length,
    quoted: Object.keys(quotes).length,
    rows,
    filters,
  };
}

export async function lookupSymbol(symbol: string): Promise<Quote | null> {
  const wanted = symbol.trim().toUpperCase();
  if (!wanted) return null;
  if (!hasLiveToken()) {
    return SAMPLE_QUOTES.find((row) => row.symbol === wanted) ?? null;
  }
  const [holdings, instruments] = await Promise.all([getActiveHoldings(), getInstruments()]);
  const frozen = new Set(holdings.map((holding) => holding.symbol));
  const instrument = instruments.find(
    (row) => row.symbol === wanted && row.region.toUpperCase() === "US",
  );
  if (!instrument) return null;
  const quotes = await getFullQuotes([instrument.security_id]);
  const raw = quotes[instrument.security_id];
  if (!raw) return null;
  return toQuote(raw, instrument, frozen);
}
