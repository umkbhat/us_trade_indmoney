import { newYorkDate, newYorkMinutes, readBars, rebuildBars, storeSnapshots, type CandleBar } from "@/lib/candles";
import { oneWayCost } from "@/lib/costs";
import { sql } from "@/lib/db";
import {
  getActiveHoldings,
  getFullQuotes,
  getInstruments,
  getMarketStatus,
  getWallet,
  hasLiveToken,
} from "@/lib/indmoney";
import { hasPendingSell, liveSymbols, placeMarketOrder, syncLiveOrders } from "@/lib/live-orders";
import { isComplianceBlocked } from "@/lib/restrictions";
import { tradingMode } from "@/lib/trading-mode";

const PAPER_CASH = 1000;
const MAX_POSITIONS = 3;
const MAX_ORDER = 200;
const WATCH_CAP = 25;
const CANDIDATE_CAP = 150;

type PaperFill = {
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  amount: number;
  fees: number;
  realized_pnl: number | null;
  reason: string;
  filled_at: string;
};

type PaperPosition = {
  symbol: string;
  security_id: string;
  quantity: number;
  avg_price: number;
  stop_price: number | null;
};

function quoteNumber(raw: Record<string, unknown>, key: string): number | null {
  const value = raw[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function openingRange(bars: CandleBar[]): { high: number; low: number } | null {
  const range = bars.filter((bar) => {
    const minutes = newYorkMinutes(new Date(bar.bar_start));
    return minutes >= 9 * 60 + 30 && minutes < 9 * 60 + 45;
  });
  if (range.length < 3) return null;
  return {
    high: Math.max(...range.map((bar) => bar.high)),
    low: Math.min(...range.map((bar) => bar.low)),
  };
}

async function paperCash(sessionDate: string): Promise<number> {
  const rows = await sql<{ spent: string | number | null }>(
    `select coalesce(sum(case when side = 'BUY' then amount + fees else -(amount - fees) end), 0) as spent
     from paper_fills where session_date = $1`,
    [sessionDate],
  );
  return PAPER_CASH - Number(rows[0]?.spent ?? 0);
}

async function writeFill(
  sessionDate: string,
  position: { symbol: string; security_id: string; quantity: number },
  side: "BUY" | "SELL",
  price: number,
  reason: string,
  realized: number | null,
): Promise<void> {
  const amount = position.quantity * price;
  const fees = oneWayCost("A", amount, side).total;
  await sql(
    `insert into paper_fills (
       session_date, symbol, security_id, side, quantity, price, amount, fees, realized_pnl, reason
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [sessionDate, position.symbol, position.security_id, side, position.quantity, price, amount, fees, realized, reason],
  );
}

async function flattenPosition(sessionDate: string, position: PaperPosition, price: number, reason: string) {
  const proceeds = position.quantity * price;
  const buyFees = oneWayCost("A", position.quantity * position.avg_price, "BUY").total;
  const sellFees = oneWayCost("A", proceeds, "SELL").total;
  const pnl = proceeds - position.quantity * position.avg_price - buyFees - sellFees;
  await writeFill(sessionDate, position, "SELL", price, reason, pnl);
  await sql("delete from paper_positions where session_date = $1 and symbol = $2", [sessionDate, position.symbol]);
}

export async function readPaperBook(symbol?: string) {
  const sessionDate = newYorkDate();
  const positions = await sql<PaperPosition>(
    `select symbol, security_id, quantity, avg_price, stop_price
     from paper_positions where session_date = $1 order by symbol`,
    [sessionDate],
  );
  const fills = await sql<PaperFill>(
    `select symbol, side, quantity, price, amount, fees, realized_pnl, reason, filled_at
     from paper_fills where session_date = $1 order by id`,
    [sessionDate],
  );
  const cycles = await sql<{ ran_at: string; session: string | null; note: string }>(
    "select ran_at, session, note from paper_cycles where session_date = $1 order by id desc limit 1",
    [sessionDate],
  );
  const bars = await readBars(sessionDate, symbol);
  const realized = fills.reduce((sum, fill) => sum + Number(fill.realized_pnl ?? 0), 0);
  return {
    session_date: sessionDate,
    paper_cash_start: PAPER_CASH,
    paper_cash: await paperCash(sessionDate),
    realized_pnl: realized,
    trading_mode: tradingMode(),
    live_order_placed: false,
    positions: positions.map((row) => ({
      ...row,
      quantity: Number(row.quantity),
      avg_price: Number(row.avg_price),
      stop_price: row.stop_price == null ? null : Number(row.stop_price),
    })),
    fills: fills.map((row) => ({
      ...row,
      quantity: Number(row.quantity),
      price: Number(row.price),
      amount: Number(row.amount),
      fees: Number(row.fees),
      realized_pnl: row.realized_pnl == null ? null : Number(row.realized_pnl),
      filled_at: new Date(row.filled_at).toISOString(),
    })),
    bars: bars.slice(-80),
    last_cycle: cycles[0] ?? null,
  };
}

export async function runPaperCycle(): Promise<{ note: string }> {
  if (!hasLiveToken()) {
    throw new Error("A live INDmoney token is required before a paper cycle can quote stocks.");
  }
  const sessionDate = newYorkDate();
  const market = await getMarketStatus();
  const session = market?.session ?? "CLOSED";
  const notes: string[] = [];

  if (tradingMode() === "live") {
    notes.push(...(await syncLiveOrders(sessionDate)));
  }

  const positions = await sql<PaperPosition>(
    `select symbol, security_id, quantity, avg_price, stop_price
     from paper_positions where session_date = $1`,
    [sessionDate],
  );
  const open = positions.map((row) => ({
    ...row,
    quantity: Number(row.quantity),
    avg_price: Number(row.avg_price),
    stop_price: row.stop_price == null ? null : Number(row.stop_price),
  }));

  const closeAt = market?.next_market_close ?? 0;
  const nowSec = market?.server_time || Math.floor(Date.now() / 1000);
  const flattenWindow = closeAt > 0 && nowSec >= closeAt - 20 * 60;

  if (session !== "REGULAR" && open.length === 0) {
    const note = [...notes, `Mode ${tradingMode()}. No trade. US session is ${session}.`].join(" ");
    await sql("insert into paper_cycles (session_date, session, note) values ($1,$2,$3)", [sessionDate, session, note]);
    return { note };
  }

  const holdings = await getActiveHoldings();
  const frozen = new Set(holdings.map((holding) => holding.symbol.toUpperCase()));
  const instruments = (await getInstruments()).filter(
    (row) =>
      row.region.toUpperCase() === "US" &&
      row.instrument_type.toUpperCase() === "STOCK" &&
      row.is_tradable &&
      !frozen.has(row.symbol.toUpperCase()) &&
      !isComplianceBlocked(row.symbol),
  );
  const candidates = instruments.slice(0, CANDIDATE_CAP);
  const ids = [...new Set([...candidates.map((row) => row.security_id), ...open.map((row) => row.security_id)])];
  const quotes = await getFullQuotes(ids);
  const byId = new Map(candidates.map((row) => [row.security_id, row]));

  const snapshots = Object.entries(quotes).flatMap(([securityId, raw]) => {
    const instrument = byId.get(securityId);
    const symbol = String(raw.symbol || instrument?.symbol || "").toUpperCase();
    if (!symbol) return [];
    return [{
      security_id: securityId,
      symbol,
      live_price: quoteNumber(raw, "live_price"),
      day_open: quoteNumber(raw, "day_open"),
      day_high: quoteNumber(raw, "day_high"),
      day_low: quoteNumber(raw, "day_low"),
      prev_close: quoteNumber(raw, "prev_close"),
      bid_price: quoteNumber(raw, "bid_price"),
      ask_price: quoteNumber(raw, "ask_price"),
      volume: quoteNumber(raw, "volume"),
      session: String(raw.session || session),
    }];
  });
  await storeSnapshots(sessionDate, snapshots);

  const watched = snapshots
    .filter((row) => (row.live_price ?? 0) >= 5 && (row.volume ?? 0) >= 500000)
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, WATCH_CAP);
  const watchIds = new Set([...watched.map((row) => row.security_id), ...open.map((row) => row.security_id)]);

  const barsById = new Map<string, CandleBar[]>();
  for (const securityId of watchIds) {
    barsById.set(securityId, await rebuildBars(sessionDate, securityId));
  }

  const lastPrice = (securityId: string) => quoteNumber(quotes[securityId] ?? {}, "live_price");

  if (flattenWindow || session !== "REGULAR") {
    for (const position of open) {
      const price = lastPrice(position.security_id);
      if (price == null) {
        notes.push(`${position.symbol} flatten skipped: no last price.`);
        continue;
      }
      if (tradingMode() === "live") {
        if (await hasPendingSell(sessionDate, position.symbol)) {
          notes.push(`${position.symbol} live sell is still open.`);
          continue;
        }
        const placed = await placeMarketOrder({
          sessionDate,
          securityId: position.security_id,
          symbol: position.symbol,
          side: "SELL",
          quantity: position.quantity,
          reason: "flatten",
          frozen,
        });
        notes.push(`${position.symbol} live market sell sent, order ${placed.order_id}.`);
      } else {
        await flattenPosition(sessionDate, position, price, "flatten");
        notes.push(`${position.symbol} paper flatten at ${price}.`);
      }
    }
  } else {
    for (const position of open) {
      const price = lastPrice(position.security_id);
      if (price != null && position.stop_price != null && price <= position.stop_price) {
        if (tradingMode() === "live") {
          if (await hasPendingSell(sessionDate, position.symbol)) {
            notes.push(`${position.symbol} live sell is still open.`);
            continue;
          }
          const placed = await placeMarketOrder({
            sessionDate,
            securityId: position.security_id,
            symbol: position.symbol,
            side: "SELL",
            quantity: position.quantity,
            reason: "stop",
            frozen,
          });
          notes.push(`${position.symbol} live market sell sent, order ${placed.order_id}.`);
        } else {
          await flattenPosition(sessionDate, position, price, "stop");
          notes.push(`${position.symbol} paper stop at ${price}.`);
        }
      }
    }

    const stillOpen = await sql<{ symbol: string }>(
      "select symbol from paper_positions where session_date = $1",
      [sessionDate],
    );
    let slots = MAX_POSITIONS - stillOpen.length;
    const held = new Set(stillOpen.map((row) => row.symbol));
    if (tradingMode() === "live") {
      for (const symbol of await liveSymbols(sessionDate)) held.add(symbol);
    }
    const wallet = tradingMode() === "live" ? await getWallet() : null;
    const cash = tradingMode() === "live" ? (wallet?.trading_balance ?? 0) : await paperCash(sessionDate);

    for (const row of watched) {
      if (slots <= 0 || cash < 20) break;
      if (held.has(row.symbol) || row.live_price == null) continue;
      const bars = barsById.get(row.security_id) ?? [];
      const range = openingRange(bars);
      if (!range) continue;
      const later = bars.filter((bar) => newYorkMinutes(new Date(bar.bar_start)) >= 9 * 60 + 45);
      const breakBar = later.find((bar) => {
        const lift = (bar.close - range.high) / range.high;
        return lift >= 0.0015 && lift <= 0.006;
      });
      if (!breakBar) continue;
      const retest = later.find(
        (bar) => bar.bar_start > breakBar.bar_start && bar.low <= range.high && bar.close > range.high,
      );
      if (!retest) continue;
      const amount = Math.min(MAX_ORDER, cash);
      const quantity = Math.floor((amount / retest.close) * 10000) / 10000;
      if (quantity <= 0) continue;
      const stop = Math.min(range.low, retest.close * 0.992);
      if (tradingMode() === "live") {
        const placed = await placeMarketOrder({
          sessionDate,
          securityId: row.security_id,
          symbol: row.symbol,
          side: "BUY",
          amount,
          quantity,
          stopPrice: stop,
          reason: "opening_range_retest",
          frozen,
        });
        notes.push(`${row.symbol} live market buy sent, order ${placed.order_id}.`);
      } else {
        await sql(
          `insert into paper_positions (session_date, symbol, security_id, quantity, avg_price, stop_price)
           values ($1,$2,$3,$4,$5,$6)`,
          [sessionDate, row.symbol, row.security_id, quantity, retest.close, stop],
        );
        await writeFill(
          sessionDate,
          { symbol: row.symbol, security_id: row.security_id, quantity },
          "BUY",
          retest.close,
          "opening_range_retest",
          null,
        );
        notes.push(`${row.symbol} paper buy at ${retest.close}.`);
      }
      held.add(row.symbol);
      slots -= 1;
    }
  }

  if (notes.length === 0) {
    notes.push(
      `Mode ${tradingMode()}. Stored ${snapshots.length} quotes and rebuilt candles. No new fill. Opening-range entries need the 9:30–9:45 New York bars.`,
    );
  }
  const note = notes.join(" ");
  await sql("insert into paper_cycles (session_date, session, note) values ($1,$2,$3)", [sessionDate, session, note]);
  return { note };
}
