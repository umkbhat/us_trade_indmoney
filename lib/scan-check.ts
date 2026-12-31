import { newYorkMinutes, type CandleBar } from "@/lib/candles";
import { sql } from "@/lib/db";

export const MIN_RANGE = 0.002;
export const MAX_SPREAD = 0.005;

export type ScanRow = {
  symbol: string;
  last: number | null;
  day_open: number | null;
  range_high: number | null;
  range_low: number | null;
  vs_high_pct: number | null;
  spread_pct: number | null;
  or_bars: number;
  status: "ready" | "waiting_retest" | "near_break" | "blocked" | "incomplete";
  reason: string;
  rank: number;
};

export type ScanCheck = {
  id: number;
  ran_at: string;
  mode: string;
  session: string | null;
  note: string;
  rows: ScanRow[];
};

export type StockTrailPoint = {
  ran_at: string;
  mode: string;
  status: ScanRow["status"];
  rank: number;
  last: number | null;
  vs_high_pct: number | null;
  reason: string;
};

export type StockTrail = {
  symbol: string;
  scans: number;
  latest_status: ScanRow["status"];
  best_status: ScanRow["status"];
  latest_vs_high_pct: number | null;
  points: StockTrailPoint[];
};

type QuoteView = {
  symbol: string;
  live_price: number | null;
  day_open: number | null;
  bid_price: number | null;
  ask_price: number | null;
};

function openingBars(bars: CandleBar[]): CandleBar[] {
  return bars.filter((bar) => {
    const minutes = newYorkMinutes(new Date(bar.bar_start));
    return minutes >= 9 * 60 + 30 && minutes < 9 * 60 + 45;
  });
}

export type OpeningRangeStats = {
  high: number;
  low: number;
  avgVolume: number | null;
  barCount: number;
};

export function computeOpeningRange(bars: CandleBar[]): OpeningRangeStats | null {
  const rangeBars = openingBars(bars);
  if (rangeBars.length < 3) return null;
  const volumes = rangeBars.map((bar) => bar.volume).filter((volume): volume is number => volume != null && volume > 0);
  return {
    high: Math.max(...rangeBars.map((bar) => bar.high)),
    low: Math.min(...rangeBars.map((bar) => bar.low)),
    avgVolume: volumes.length >= 2 ? volumes.reduce((sum, volume) => sum + volume, 0) / volumes.length : null,
    barCount: rangeBars.length,
  };
}

export function postOpeningBars(bars: CandleBar[]): CandleBar[] {
  return bars.filter((bar) => newYorkMinutes(new Date(bar.bar_start)) >= 9 * 60 + 45);
}

export function findBreakBar(
  bars: CandleBar[],
  rangeHigh: number,
  avgVolume: number | null,
): CandleBar | undefined {
  return postOpeningBars(bars).find((bar) => {
    const lift = (bar.close - rangeHigh) / rangeHigh;
    const volumeOk = avgVolume == null || bar.volume == null || bar.volume > avgVolume;
    return lift >= 0.0015 && lift <= 0.006 && volumeOk;
  });
}

export function findRetestBar(
  bars: CandleBar[],
  breakBar: CandleBar,
  rangeHigh: number,
): CandleBar | undefined {
  return postOpeningBars(bars).find(
    (bar) => bar.bar_start > breakBar.bar_start && bar.low <= rangeHigh && bar.close > rangeHigh,
  );
}

/** Retest must be the latest or immediately prior completed 5m bar in the series. */
export function isFreshRetestBar(retest: CandleBar, bars: CandleBar[]): boolean {
  if (bars.length === 0) return false;
  const latest = bars[bars.length - 1];
  if (retest.bar_start === latest.bar_start) return true;
  const previous = bars.length >= 2 ? bars[bars.length - 2] : null;
  return previous != null && retest.bar_start === previous.bar_start;
}

function spreadPct(bid: number | null, ask: number | null, price: number | null): number | null {
  if (bid == null || ask == null || price == null || price <= 0 || ask < bid) return null;
  return ((ask - bid) / price) * 100;
}

export function analyzeSymbol(quote: QuoteView, bars: CandleBar[]): Omit<ScanRow, "rank"> {
  const rangeBars = openingBars(bars);
  const lastBar = bars.at(-1);
  const last = lastBar?.close ?? quote.live_price;
  const spread = spreadPct(quote.bid_price, quote.ask_price, quote.live_price);
  const base = {
    symbol: quote.symbol,
    last,
    day_open: quote.day_open,
    range_high: null as number | null,
    range_low: null as number | null,
    vs_high_pct: null as number | null,
    spread_pct: spread,
    or_bars: rangeBars.length,
  };

  const range = computeOpeningRange(bars);
  if (!range) {
    return {
      ...base,
      status: "incomplete",
      reason: `Opening range has ${rangeBars.length} of 3 bars from 9:30–9:45 New York.`,
    };
  }

  const { high, low, avgVolume } = range;
  const vs = last != null && high > 0 ? ((last - high) / high) * 100 : null;
  const withRange = { ...base, range_high: high, range_low: low, vs_high_pct: vs };

  if (quote.live_price == null || quote.day_open == null || quote.live_price <= quote.day_open) {
    return { ...withRange, status: "blocked", reason: "Price is not above the day open." };
  }
  if (spread == null || spread > MAX_SPREAD * 100) {
    return { ...withRange, status: "blocked", reason: "Bid-ask spread is wider than 0.50%." };
  }
  if (low <= 0 || (high - low) / low < MIN_RANGE) {
    return { ...withRange, status: "blocked", reason: "Opening range is narrower than 0.20%." };
  }

  const breakBar = findBreakBar(bars, high, avgVolume);
  if (!breakBar) {
    if (vs != null && vs > 0.6) {
      return { ...withRange, status: "blocked", reason: "Close is more than 0.60% above the range high." };
    }
    const gap = vs == null ? "no close yet" : `${Math.abs(vs).toFixed(2)}% ${vs < 0 ? "below" : "above"} the range high`;
    return { ...withRange, status: "near_break", reason: `No break yet. Last close is ${gap}.` };
  }
  if (avgVolume != null && breakBar.volume != null && breakBar.volume <= avgVolume) {
    return { ...withRange, status: "blocked", reason: "Break candle volume is not above the opening-range average." };
  }
  const retest = findRetestBar(bars, breakBar, high);
  if (!retest) {
    return { ...withRange, status: "waiting_retest", reason: "Break is in. Waiting for a retest that closes back above the range high." };
  }
  if (!isFreshRetestBar(retest, bars)) {
    return {
      ...withRange,
      status: "waiting_retest",
      reason: "Retest is from an older 5m bar; need a retest on the current or previous completed New York candle.",
    };
  }
  return { ...withRange, status: "ready", reason: "Break and a fresh retest are both in." };
}

const STATUS_ORDER: Record<ScanRow["status"], number> = {
  ready: 0,
  waiting_retest: 1,
  near_break: 2,
  blocked: 3,
  incomplete: 4,
};

export function rankScanRows(rows: Omit<ScanRow, "rank">[]): ScanRow[] {
  return [...rows]
    .sort((a, b) => {
      const status = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (status !== 0) return status;
      const aGap = a.vs_high_pct == null ? 99 : Math.abs(a.vs_high_pct - 0.15);
      const bGap = b.vs_high_pct == null ? 99 : Math.abs(b.vs_high_pct - 0.15);
      return aGap - bGap;
    })
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

export async function saveScanCheck(
  sessionDate: string,
  mode: string,
  session: string,
  note: string,
  rows: ScanRow[],
): Promise<void> {
  await sql(
    `insert into scan_checks (session_date, mode, session, note, rows)
     values ($1,$2,$3,$4,$5::jsonb)`,
    [sessionDate, mode, session, note, JSON.stringify(rows)],
  );
}

const STATUS_RANK: Record<ScanRow["status"], number> = {
  ready: 0,
  waiting_retest: 1,
  near_break: 2,
  blocked: 3,
  incomplete: 4,
};

export async function readStockTrails(sessionDate: string): Promise<StockTrail[]> {
  const checks = await sql<{
    ran_at: string | Date;
    mode: string;
    rows: ScanRow[] | string;
  }>(
    `select ran_at, mode, rows
     from scan_checks where session_date = $1
     order by ran_at desc, id desc`,
    [sessionDate],
  );
  const trails = new Map<string, StockTrail>();
  for (const check of checks) {
    const rows = typeof check.rows === "string" ? (JSON.parse(check.rows) as ScanRow[]) : check.rows;
    const ranAt = new Date(check.ran_at).toISOString();
    for (const row of rows) {
      const point: StockTrailPoint = {
        ran_at: ranAt,
        mode: check.mode,
        status: row.status,
        rank: row.rank,
        last: row.last,
        vs_high_pct: row.vs_high_pct,
        reason: row.reason,
      };
      const existing = trails.get(row.symbol);
      if (!existing) {
        trails.set(row.symbol, {
          symbol: row.symbol,
          scans: 1,
          latest_status: row.status,
          best_status: row.status,
          latest_vs_high_pct: row.vs_high_pct,
          points: [point],
        });
        continue;
      }
      existing.scans += 1;
      if (STATUS_RANK[row.status] < STATUS_RANK[existing.best_status]) existing.best_status = row.status;
      if (existing.points.length < 40) existing.points.push(point);
    }
  }
  return [...trails.values()].sort((a, b) => {
    const status = STATUS_RANK[a.latest_status] - STATUS_RANK[b.latest_status];
    if (status !== 0) return status;
    const aGap = a.latest_vs_high_pct == null ? 99 : Math.abs(a.latest_vs_high_pct - 0.15);
    const bGap = b.latest_vs_high_pct == null ? 99 : Math.abs(b.latest_vs_high_pct - 0.15);
    return aGap - bGap;
  });
}

export async function readScanChecks(sessionDate: string): Promise<ScanCheck[]> {
  const rows = await sql<{
    id: string | number;
    ran_at: string | Date;
    mode: string;
    session: string | null;
    note: string;
    rows: ScanRow[] | string;
  }>(
    `select id, ran_at, mode, session, note, rows
     from scan_checks where session_date = $1
     order by ran_at desc, id desc
     limit 40`,
    [sessionDate],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    ran_at: new Date(row.ran_at).toISOString(),
    mode: row.mode,
    session: row.session,
    note: row.note,
    rows: typeof row.rows === "string" ? (JSON.parse(row.rows) as ScanRow[]) : row.rows,
  }));
}
