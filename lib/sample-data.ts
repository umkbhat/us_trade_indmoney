import { blockedSymbols, isComplianceBlocked } from "@/lib/restrictions";
import type { Holding, MarketStatus, Overview, Quote, UniverseStats, Wallet } from "@/lib/types";

export const SAMPLE_MARKET: MarketStatus = {
  exchange: "US",
  is_open: true,
  is_market_day: true,
  session: "REGULAR",
  extended_hours_live: false,
  next_market_open: 0,
  next_market_close: 0,
  server_time: 0,
};

export const SAMPLE_WALLET: Wallet = {
  wallet: "Sample wallet",
  currency: "USD",
  trading_balance: 250,
  withdrawable_balance: 250,
  blocked_balance: 0,
  actual_trading_balance: 250,
};

export const SAMPLE_HOLDINGS: Holding[] = [
  {
    security_id: "sample-1",
    symbol: "HOLD",
    quantity: 4,
    avg_price: 20,
    invested_amount: 80,
    is_active: true,
    live_price: 22.5,
    market_value: 90,
    pnl: 10,
    pnl_pct: 12.5,
    frozen: true,
  },
];

export const SAMPLE_UNIVERSE: UniverseStats = {
  total_rows: 12000,
  us_rows: 10000,
  us_stocks: 8000,
  us_etfs: 2000,
  us_tradable: 9900,
  us_stocks_tradable: 7950,
  us_etfs_tradable: 1950,
  fractionable: 9000,
  extended_hours: 8800,
  uk_rows: 2000,
};

export const SAMPLE_QUOTES: Quote[] = [
  sampleQuote("SMPL", "Sample Liquid Corp", 48.2, 1.4, 2_400_000, 48.18, 48.22),
  sampleQuote("WIDE", "Sample Wide Spread", 6.1, -2.2, 180_000, 6.0, 6.25),
  sampleQuote("THIN", "Sample Thin Name", 3.4, 0.6, 12_000, 3.3, 3.5),
  sampleQuote("HOLD", "Sample Frozen Holding", 22.5, 0.8, 900_000, 22.48, 22.52),
  sampleQuote("UNH", "UnitedHealth Group", 520, 0.2, 3_000_000, 519.9, 520.1),
  sampleQuote("BKR", "Baker Hughes", 48, -0.4, 2_200_000, 47.98, 48.02),
];

export function sampleOverview(): Overview {
  return {
    mode: "sample",
    account_status: "SAMPLE",
    market: SAMPLE_MARKET,
    wallet: SAMPLE_WALLET,
    holdings: SAMPLE_HOLDINGS,
    frozen_symbols: ["HOLD"],
    blocked_symbols: blockedSymbols(),
    universe: SAMPLE_UNIVERSE,
    live_trading_enabled: false,
    credentials: {
      access_token: false,
      client_id: false,
      mpin: false,
      totp_secret: false,
      totp_ready: false,
    },
    notice:
      "Sample data is showing because no INDmoney token is available in this environment. Live holdings and quotes appear after the token is provided as a server secret.",
  };
}

function sampleQuote(
  symbol: string,
  name: string,
  price: number,
  change: number,
  volume: number,
  bid: number,
  ask: number,
): Quote {
  const spread = ((ask - bid) / price) * 100;
  return {
    security_id: symbol,
    symbol,
    name,
    live_price: price,
    day_change_percentage: change,
    day_open: price,
    day_high: price,
    day_low: price,
    prev_close: price,
    bid_price: bid,
    ask_price: ask,
    volume,
    session: "REGULAR",
    spread_pct: Math.round(spread * 1000) / 1000,
    frozen: symbol === "HOLD",
    blocked: isComplianceBlocked(symbol),
    tradable: symbol !== "HOLD" && !isComplianceBlocked(symbol),
  };
}
