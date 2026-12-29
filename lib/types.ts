export type DataMode = "live" | "sample";

export type MarketSession = "PRE" | "REGULAR" | "POST" | "CLOSED" | string;

export type MarketStatus = {
  exchange: string;
  is_open: boolean;
  is_market_day: boolean;
  session: MarketSession;
  extended_hours_live: boolean;
  next_market_open: number;
  next_market_close: number;
  server_time: number;
};

export type Wallet = {
  wallet: string;
  currency: string;
  trading_balance: number;
  withdrawable_balance: number;
  blocked_balance: number;
  actual_trading_balance: number;
};

export type Holding = {
  security_id: string;
  symbol: string;
  quantity: number;
  avg_price: number;
  invested_amount: number | null;
  is_active: boolean;
  live_price: number | null;
  market_value: number | null;
  pnl: number | null;
  pnl_pct: number | null;
  frozen: boolean;
};

export type Instrument = {
  security_id: string;
  symbol: string;
  name: string;
  exchange: string;
  region: string;
  instrument_type: string;
  isin: string;
  trade_status: string;
  is_tradable: boolean;
  is_fractionable: boolean;
  ext_hours_eligible: boolean;
  tick_size: number;
};

export type ReportRow = {
  market: string;
  gis_id: string;
  issuer_name: string;
  issue_name: string;
  security_code: string;
  symbol: string;
  side: string;
  quantity: number | null;
  date_acquired: string | null;
  disposal_date: string | null;
  source: string;
  note: string;
};

export type Quote = {
  security_id: string;
  symbol: string;
  name?: string;
  live_price: number | null;
  day_change_percentage: number | null;
  day_open: number | null;
  day_high: number | null;
  day_low: number | null;
  prev_close: number | null;
  bid_price: number | null;
  ask_price: number | null;
  volume: number | null;
  session: MarketSession;
  spread_pct: number | null;
  frozen: boolean;
  blocked: boolean;
  tradable: boolean;
};

export type UniverseStats = {
  total_rows: number;
  us_rows: number;
  us_stocks: number;
  us_etfs: number;
  us_tradable: number;
  us_stocks_tradable: number;
  us_etfs_tradable: number;
  fractionable: number;
  extended_hours: number;
  uk_rows: number;
};

export type CredentialStatus = {
  access_token: boolean;
  client_id: boolean;
  mpin: boolean;
  totp_secret: boolean;
  totp_ready: boolean;
};

export type Overview = {
  mode: DataMode;
  account_status: string;
  market: MarketStatus | null;
  wallet: Wallet | null;
  holdings: Holding[];
  frozen_symbols: string[];
  blocked_symbols: string[];
  universe: UniverseStats | null;
  live_trading_enabled: boolean;
  credentials: CredentialStatus;
  notice: string | null;
};

export type ScreenResult = {
  mode: DataMode;
  scanned: number;
  quoted: number;
  rows: Quote[];
  filters: {
    min_price: number;
    min_volume: number;
    max_spread_pct: number;
  };
};
