import {
  entryCutoffNewYorkMinutes,
  newYorkDate,
  newYorkMinutes,
  readBars,
  rebuildBars,
  storeSnapshots,
  type CandleBar,
} from "@/lib/candles";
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
import {
  analyzeSymbol,
  computeOpeningRange,
  findBreakBar,
  findRetestBar,
  isFreshRetestBar,
  rankScanRows,
  readScanChecks,
  readStockTrails,
  saveScanCheck,
} from "@/lib/scan-check";
import { tradingMode } from "@/lib/trading-mode";

const PAPER_CASH = 1000;
const MAX_POSITIONS = 3;
const MAX_ORDER = 200;
const LIQUID_CAP = 150;
const MIN_PRICE = 5;
const MIN_VOLUME = 500000;
const MIN_RANGE = 0.002;
const MAX_SPREAD = 0.005;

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

function isCommonStock(symbol: string, name: string): boolean {
  const upper = symbol.toUpperCase();
  if (!/^[A-Z]{1,5}$/.test(upper)) return false;
  return !/(PREFERRED|PREFERENCE|WARRANT|\bUNITS?\b)/.test(name.toUpperCase());
}

async function sessionEntryBlocks(
  sessionDate: string,
): Promise<{ orbEntered: Set<string>; stopSold: Set<string> }> {
  const orbEntered = new Set<string>();
  const stopSold = new Set<string>();
  const fills = await sql<{ symbol: string; side: string; reason: string }>(
    `select symbol, side, reason from paper_fills where session_date = $1`,
    [sessionDate],
  );
  for (const row of fills) {
    if (row.side === "BUY" && row.reason === "opening_range_retest") orbEntered.add(row.symbol);
    if (row.side === "SELL" && row.reason === "stop") stopSold.add(row.symbol);
  }
  if (tradingMode() === "live") {
    try {
      const orders = await sql<{ symbol: string; side: string; reason: string; status: string }>(
        `select symbol, side, reason, status from bot_orders where session_date = $1 and status = 'FILLED'`,
        [sessionDate],
      );
      for (const row of orders) {
        if (row.side === "BUY" && row.reason === "opening_range_retest") orbEntered.add(row.symbol);
        if (row.side === "SELL" && row.reason === "stop") stopSold.add(row.symbol);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("bot_orders")) throw error;
    }
  }
  return { orbEntered, stopSold };
}

async function lockWatchList(
  sessionDate: string,
  ranked: { security_id: string; symbol: string }[],
): Promise<{ security_id: string; symbol: string }[]> {
  const existing = await sql<{ security_id: string; symbol: string }>(
    `select security_id, symbol from watch_lock where session_date = $1 order by rank`,
    [sessionDate],
  );
  if (existing.length > 0) return existing;
  for (const [index, row] of ranked.entries()) {
    await sql(
      `insert into watch_lock (session_date, security_id, symbol, rank)
       values ($1,$2,$3,$4)
       on conflict (session_date, security_id) do nothing`,
      [sessionDate, row.security_id, row.symbol, index + 1],
    );
  }
  return ranked;
}

function spreadOk(bid: number | null, ask: number | null, price: number): boolean {
  if (bid == null || ask == null || price <= 0 || ask < bid) return false;
  return (ask - bid) / price <= MAX_SPREAD;
}

type MarkedPosition = {
  symbol: string;
  quantity: number;
  avg_price: number;
  stop_price: number | null;
  last_price: number | null;
  unrealized_pnl: number | null;
  charges: number | null;
  expected_pnl: number | null;
};

type BookFill = {
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  realized_pnl: number | null;
  reason: string;
  filled_at: string;
  status?: string;
};

function roundTripCharges(quantity: number, avgPrice: number, exitPrice: number): number {
  const buyFees = oneWayCost("A", quantity * avgPrice, "BUY").total;
  const sellFees = oneWayCost("A", quantity * exitPrice, "SELL").total;
  return buyFees + sellFees;
}

function closePnl(quantity: number, avgPrice: number, exitPrice: number): number {
  return quantity * exitPrice - quantity * avgPrice - roundTripCharges(quantity, avgPrice, exitPrice);
}

function markPosition(
  symbol: string,
  quantity: number,
  avgPrice: number,
  stopPrice: number | null,
  lastPrice: number | null,
): MarkedPosition {
  const unrealized = lastPrice == null ? null : (lastPrice - avgPrice) * quantity;
  return {
    symbol,
    quantity,
    avg_price: avgPrice,
    stop_price: stopPrice,
    last_price: lastPrice,
    unrealized_pnl: unrealized,
    charges: lastPrice == null ? null : roundTripCharges(quantity, avgPrice, lastPrice),
    expected_pnl: lastPrice == null ? null : closePnl(quantity, avgPrice, lastPrice),
  };
}

async function latestMarks(sessionDate: string): Promise<Map<string, number>> {
  const rows = await sql<{ symbol: string; live_price: string | number | null }>(
    `select distinct on (symbol) symbol, live_price
     from quote_snapshots
     where session_date = $1 and live_price is not null
     order by symbol, captured_at desc`,
    [sessionDate],
  );
  return new Map(
    rows.flatMap((row) => {
      const price = Number(row.live_price);
      return Number.isFinite(price) ? [[row.symbol, price] as const] : [];
    }),
  );
}

function paperOpens(fills: PaperFill[], stops: Map<string, number | null>) {
  const books = new Map<string, { quantity: number; cost: number }>();
  for (const fill of fills) {
    const quantity = Number(fill.quantity);
    const price = Number(fill.price);
    const current = books.get(fill.symbol) ?? { quantity: 0, cost: 0 };
    if (fill.side === "BUY") {
      current.cost += quantity * price;
      current.quantity += quantity;
    } else {
      const avg = current.quantity > 0 ? current.cost / current.quantity : price;
      current.quantity -= quantity;
      current.cost = Math.max(0, current.quantity) * avg;
    }
    books.set(fill.symbol, current);
  }
  return [...books.entries()]
    .filter(([, book]) => book.quantity > 0.0000001)
    .map(([symbol, book]) => ({
      symbol,
      quantity: book.quantity,
      avg_price: book.cost / book.quantity,
      stop_price: stops.get(symbol) ?? null,
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

async function liveBook(sessionDate: string, marks: Map<string, number>) {
  let orders: {
    symbol: string;
    side: string;
    status: string;
    quantity: string | number | null;
    filled_quantity: string | number | null;
    avg_price: string | number | null;
    stop_price: string | number | null;
    reason: string;
    created_at: string;
  }[] = [];
  try {
    orders = await sql(
      `select symbol, side, status, quantity, filled_quantity, avg_price, stop_price, reason, created_at
       from bot_orders where session_date = $1 order by id`,
      [sessionDate],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.includes("bot_orders")) throw error;
  }
  const opens = new Map<string, { quantity: number; avg_price: number; stop_price: number | null }>();
  const fills: BookFill[] = [];
  let realized = 0;
  for (const order of orders) {
    const filled = Number(order.filled_quantity ?? 0);
    const price = order.avg_price == null ? null : Number(order.avg_price);
    const stop = order.stop_price == null ? null : Number(order.stop_price);
    if (order.status === "FILLED" && filled > 0 && price != null) {
      const current = opens.get(order.symbol);
      let pnl: number | null = null;
      if (order.side === "BUY") {
        opens.set(order.symbol, { quantity: filled, avg_price: price, stop_price: stop });
      } else if (current) {
        pnl = closePnl(filled, current.avg_price, price);
        realized += pnl;
        const left = current.quantity - filled;
        if (left > 0.0000001) opens.set(order.symbol, { ...current, quantity: left });
        else opens.delete(order.symbol);
      }
      fills.push({
        symbol: order.symbol,
        side: order.side,
        quantity: filled,
        price,
        realized_pnl: pnl,
        reason: order.reason,
        filled_at: new Date(order.created_at).toISOString(),
        status: order.status,
      });
    } else {
      fills.push({
        symbol: order.symbol,
        side: order.side,
        quantity: Number(order.quantity ?? filled ?? 0),
        price: price ?? 0,
        realized_pnl: null,
        reason: order.reason,
        filled_at: new Date(order.created_at).toISOString(),
        status: order.status,
      });
    }
  }
  const positions = [...opens.entries()]
    .map(([symbol, row]) => markPosition(symbol, row.quantity, row.avg_price, row.stop_price, marks.get(symbol) ?? null))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
  return {
    positions,
    fills,
    realized_pnl: realized,
    open_pnl: positions.reduce((sum, row) => sum + (row.expected_pnl ?? 0), 0),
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
  const marks = await latestMarks(sessionDate);
  const stops = new Map(
    positions.map((row) => [row.symbol, row.stop_price == null ? null : Number(row.stop_price)]),
  );
  const paperPositions = paperOpens(fills, stops).map((row) =>
    markPosition(row.symbol, row.quantity, row.avg_price, row.stop_price, marks.get(row.symbol) ?? null),
  );
  const live = await liveBook(sessionDate, marks);
  return {
    session_date: sessionDate,
    paper_cash_start: PAPER_CASH,
    paper_cash: await paperCash(sessionDate),
    realized_pnl: realized,
    open_pnl: paperPositions.reduce((sum, row) => sum + (row.expected_pnl ?? 0), 0),
    trading_mode: tradingMode(),
    live_order_placed: false,
    positions: paperPositions,
    live_positions: live.positions,
    live_fills: live.fills,
    live_realized_pnl: live.realized_pnl,
    live_open_pnl: live.open_pnl,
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
    checks: await readScanChecks(sessionDate),
    stock_trails: await readStockTrails(sessionDate),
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
    await saveScanCheck(sessionDate, tradingMode(), session, note, []);
    return { note };
  }

  const holdings = await getActiveHoldings();
  const frozen = new Set(holdings.map((holding) => holding.symbol.toUpperCase()));
  const instruments = (await getInstruments()).filter(
    (row) =>
      row.region.toUpperCase() === "US" &&
      row.instrument_type.toUpperCase() === "STOCK" &&
      row.is_tradable &&
      isCommonStock(row.symbol, row.name) &&
      !frozen.has(row.symbol.toUpperCase()) &&
      !isComplianceBlocked(row.symbol),
  );
  const existingLock = await sql<{ security_id: string }>(
    "select security_id from watch_lock where session_date = $1",
    [sessionDate],
  );
  const quoteIds = existingLock.length > 0
    ? existingLock.map((row) => row.security_id)
    : instruments.map((row) => row.security_id);
  const ids = [...new Set([...quoteIds, ...open.map((row) => row.security_id)])];
  const quotes = await getFullQuotes(ids);
  const byId = new Map(instruments.map((row) => [row.security_id, row]));

  const quoted = Object.entries(quotes).flatMap(([securityId, raw]) => {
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
  const openIds = new Set(open.map((row) => row.security_id));
  const ranked = quoted
    .filter((row) => (row.live_price ?? 0) >= MIN_PRICE && (row.volume ?? 0) >= MIN_VOLUME)
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, LIQUID_CAP);
  const locked = await lockWatchList(sessionDate, ranked);
  const lockedIds = new Set(locked.map((row) => row.security_id));
  const watched = locked.flatMap((lock) => {
    const quote = quoted.find((row) => row.security_id === lock.security_id);
    return quote ? [quote] : [];
  });
  const snapshots = [
    ...watched,
    ...quoted.filter((row) => openIds.has(row.security_id) && !lockedIds.has(row.security_id)),
  ];
  await storeSnapshots(sessionDate, snapshots);
  const watchIds = new Set([...watched.map((row) => row.security_id), ...open.map((row) => row.security_id)]);

  const barsById = new Map<string, CandleBar[]>();
  for (const securityId of watchIds) {
    barsById.set(securityId, await rebuildBars(sessionDate, securityId));
  }

  const watchedBySymbol = new Map(watched.map((row) => [row.symbol, row]));
  const scanRows = rankScanRows(
    watched.map((row) => analyzeSymbol(row, barsById.get(row.security_id) ?? [])),
  );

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
    let cash = tradingMode() === "live" ? (wallet?.trading_balance ?? 0) : await paperCash(sessionDate);

    const nyNow = newYorkMinutes(new Date());
    if (nyNow >= entryCutoffNewYorkMinutes()) {
      notes.push(`Past ${formatNyCutoff()} New York entry cutoff; no new buys.`);
    } else {
      const { orbEntered, stopSold } = await sessionEntryBlocks(sessionDate);
      for (const scan of scanRows) {
        if (slots <= 0 || cash < 20) break;
        if (scan.status !== "ready") continue;
        const row = watchedBySymbol.get(scan.symbol);
        if (!row || held.has(row.symbol) || row.live_price == null) continue;
        if (orbEntered.has(row.symbol) || stopSold.has(row.symbol)) continue;
        if (row.day_open == null || row.live_price <= row.day_open) continue;
        if (!spreadOk(row.bid_price, row.ask_price, row.live_price)) continue;
        const bars = barsById.get(row.security_id) ?? [];
        const range = computeOpeningRange(bars);
        if (!range || range.low <= 0 || (range.high - range.low) / range.low < MIN_RANGE) continue;
        const breakBar = findBreakBar(bars, range.high, range.avgVolume);
        if (!breakBar) continue;
        const retest = findRetestBar(bars, breakBar, range.high);
        if (!retest || !isFreshRetestBar(retest, bars)) continue;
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
        orbEntered.add(row.symbol);
        held.add(row.symbol);
        cash -= amount;
        slots -= 1;
      }
    }
  }

  if (notes.length === 0) {
    notes.push(
      `Mode ${tradingMode()}. Quoted liquid common stocks, stored ${snapshots.length} quotes, and rebuilt candles for that list. No new fill.`,
    );
  }
  const note = notes.join(" ");
  await sql("insert into paper_cycles (session_date, session, note) values ($1,$2,$3)", [sessionDate, session, note]);
  await saveScanCheck(sessionDate, tradingMode(), session, note, scanRows);
  return { note };
}

function formatNyCutoff(): string {
  const minutes = entryCutoffNewYorkMinutes();
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${hour}:${String(minute).padStart(2, "0")}`;
}
