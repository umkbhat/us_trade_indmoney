import { sql } from "@/lib/db";
import { getActiveHoldings, getInstruments } from "@/lib/indmoney";
import { getAccessToken } from "@/lib/session-token";
import type { ReportRow } from "@/lib/types";

const US_BASE = "https://api.indmoney.com/global";
const IN_BASE = "https://api.indstocks.com";

type InstrumentRef = {
  security_id: string;
  symbol: string;
  name: string;
  isin: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function securityCode(isin: string, symbol: string): string {
  const clean = isin.trim().toUpperCase();
  if (clean.startsWith("US") && clean.length === 12) return clean.slice(2, 11);
  return clean || symbol;
}

function isoDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

async function apiGet(base: string, path: string, accept = "application/json"): Promise<Response> {
  const token = await getAccessToken();
  return fetch(`${base}${path}`, {
    headers: { Authorization: token, Accept: accept },
    cache: "no-store",
  });
}

async function readJson(base: string, path: string): Promise<unknown> {
  const response = await apiGet(base, path);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${path} failed with HTTP ${response.status}`);
  }
  return JSON.parse(text) as unknown;
}

async function usOrders(): Promise<Record<string, unknown>[]> {
  const orders: Record<string, unknown>[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page += 1) {
    const payload = asRecord(await readJson(US_BASE, `/v1/orders?status=all&limit=10&offset=${offset}`));
    const data = asRecord(payload.data);
    const rows = Array.isArray(data.orders) ? data.orders.map(asRecord) : [];
    orders.push(...rows);
    if (!data.has_more) break;
    offset = num(data.next_offset) ?? offset + rows.length;
    await new Promise((resolve) => setTimeout(resolve, 6500));
  }
  return orders;
}

async function indiaJson(path: string): Promise<unknown> {
  return readJson(IN_BASE, path);
}

async function indiaInstruments(): Promise<Map<string, InstrumentRef>> {
  const response = await apiGet(IN_BASE, "/market/instruments?source=equity", "text/csv");
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Indian instruments failed with HTTP ${response.status}`);
  }
  const lines = text.split(/\r?\n/).filter(Boolean);
  const headers = (lines[0] ?? "").split(",");
  const index = Object.fromEntries(headers.map((header, i) => [header, i]));
  const map = new Map<string, InstrumentRef>();
  for (const line of lines.slice(1)) {
    const cols = line.split(",");
    const securityId = cols[index.SECURITY_ID] ?? "";
    if (!securityId) continue;
    map.set(securityId, {
      security_id: securityId,
      symbol: (cols[index.SYMBOL_NAME] || cols[index.TRADING_SYMBOL] || "").toUpperCase(),
      name: cols[index.CUSTOM_SYMBOL] || cols[index.SYMBOL_NAME] || "",
      isin: cols[index.ISIN] || "",
    });
  }
  return map;
}

async function upsertOrder(row: {
  market: string;
  order_id: string;
  symbol: string;
  security_id: string;
  isin: string;
  name: string;
  side: string;
  status: string;
  quantity: number | null;
  filled_quantity: number | null;
  avg_price: number | null;
  created_at: string | null;
  executed_at: string | null;
}) {
  await sql(
    `insert into ledger_orders (
      market, order_id, symbol, security_id, isin, issuer_name, issue_name, security_code,
      side, status, quantity, filled_quantity, avg_price, created_at, executed_at, captured_at
    ) values ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
    on conflict (market, order_id) do update set
      symbol = excluded.symbol,
      security_id = excluded.security_id,
      isin = excluded.isin,
      issuer_name = excluded.issuer_name,
      issue_name = excluded.issue_name,
      security_code = excluded.security_code,
      side = excluded.side,
      status = excluded.status,
      quantity = excluded.quantity,
      filled_quantity = excluded.filled_quantity,
      avg_price = excluded.avg_price,
      created_at = excluded.created_at,
      executed_at = excluded.executed_at,
      captured_at = now()`,
    [
      row.market,
      row.order_id,
      row.symbol,
      row.security_id,
      row.isin,
      row.name,
      securityCode(row.isin, row.symbol),
      row.side,
      row.status,
      row.quantity,
      row.filled_quantity,
      row.avg_price,
      row.created_at,
      row.executed_at,
    ],
  );
}

async function upsertFill(row: {
  market: string;
  fill_id: string;
  order_id: string;
  symbol: string;
  security_id: string;
  isin: string;
  name: string;
  side: string;
  quantity: number | null;
  price: number | null;
  trade_at: string | null;
}) {
  await sql(
    `insert into ledger_fills (
      market, fill_id, order_id, symbol, security_id, isin, issuer_name, issue_name, security_code,
      side, quantity, price, trade_at, captured_at
    ) values ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12, now())
    on conflict (market, fill_id) do update set
      order_id = excluded.order_id,
      symbol = excluded.symbol,
      security_id = excluded.security_id,
      isin = excluded.isin,
      issuer_name = excluded.issuer_name,
      issue_name = excluded.issue_name,
      security_code = excluded.security_code,
      side = excluded.side,
      quantity = excluded.quantity,
      price = excluded.price,
      trade_at = excluded.trade_at,
      captured_at = now()`,
    [
      row.market,
      row.fill_id,
      row.order_id,
      row.symbol,
      row.security_id,
      row.isin,
      row.name,
      securityCode(row.isin, row.symbol),
      row.side,
      row.quantity,
      row.price,
      row.trade_at,
    ],
  );
}

async function replaceHoldings(
  market: string,
  rows: Array<{
    security_id: string;
    symbol: string;
    isin: string;
    name: string;
    quantity: number | null;
    avg_price: number | null;
  }>,
) {
  await sql("delete from ledger_holdings where market = $1", [market]);
  for (const row of rows) {
    await sql(
      `insert into ledger_holdings (
        market, security_id, symbol, isin, issuer_name, issue_name, security_code, quantity, avg_price, as_of
      ) values ($1,$2,$3,$4,$5,$5,$6,$7,$8, now())`,
      [
        market,
        row.security_id,
        row.symbol,
        row.isin,
        row.name,
        securityCode(row.isin, row.symbol),
        row.quantity,
        row.avg_price,
      ],
    );
  }
}

export async function captureLedger(): Promise<{
  us_orders: number;
  in_orders: number;
  fills: number;
  holdings: number;
  note: string;
}> {
  const usInstruments = new Map(
    (await getInstruments()).map((row) => [
      row.security_id,
      { security_id: row.security_id, symbol: row.symbol, name: row.name, isin: row.isin },
    ]),
  );
  const usHoldings = await getActiveHoldings();
  await replaceHoldings(
    "US",
    usHoldings.map((holding) => {
      const instrument = usInstruments.get(holding.security_id);
      return {
        security_id: holding.security_id,
        symbol: holding.symbol,
        isin: instrument?.isin ?? "",
        name: instrument?.name || holding.symbol,
        quantity: holding.quantity,
        avg_price: holding.avg_price,
      };
    }),
  );

  const orders = await usOrders();
  let fills = 0;
  for (const order of orders) {
    const securityId = str(order.security_id);
    const instrument = usInstruments.get(securityId);
    const symbol = str(order.symbol || instrument?.symbol).toUpperCase();
    const filled = num(order.filled_quantity) ?? 0;
    const status = str(order.order_status);
    const executed = str(order.last_executed_at) || null;
    await upsertOrder({
      market: "US",
      order_id: str(order.order_id),
      symbol,
      security_id: securityId,
      isin: instrument?.isin ?? "",
      name: instrument?.name || symbol,
      side: str(order.txn_type),
      status,
      quantity: num(order.quantity),
      filled_quantity: filled,
      avg_price: num(order.avg_fill_price),
      created_at: str(order.created_at) || null,
      executed_at: executed,
    });
    if (filled > 0 && (status === "FILLED" || status === "CANCELLED" || status === "EXPIRED")) {
      await upsertFill({
        market: "US",
        fill_id: str(order.order_id),
        order_id: str(order.order_id),
        symbol,
        security_id: securityId,
        isin: instrument?.isin ?? "",
        name: instrument?.name || symbol,
        side: str(order.txn_type),
        quantity: filled,
        price: num(order.avg_fill_price),
        trade_at: executed,
      });
      fills += 1;
    }
  }

  let inOrders = 0;
  let indiaNote = "";
  try {
    const instruments = await indiaInstruments();
    const holdingsPayload = asRecord(await indiaJson("/portfolio/holdings"));
    const holdingRows = Array.isArray(holdingsPayload.data) ? holdingsPayload.data.map(asRecord) : [];
    await replaceHoldings(
      "IN",
      holdingRows.map((holding) => {
        const securityId = str(holding.security_id);
        const instrument = instruments.get(securityId);
        const symbol = str(holding.symbol || instrument?.symbol).toUpperCase();
        return {
          security_id: securityId,
          symbol,
          isin: str(holding.isin) || instrument?.isin || "",
          name: instrument?.name || symbol,
          quantity: num(holding.total_qty),
          avg_price: num(holding.avg_price),
        };
      }),
    );

    const book = await indiaJson("/order-book");
    const bookRows = Array.isArray(asRecord(book).data) ? (asRecord(book).data as unknown[]).map(asRecord) : [];
    inOrders = bookRows.length;
    const sideByOrder = new Map<string, string>();
    for (const order of bookRows) {
      const securityId = str(order.security_id);
      const instrument = instruments.get(securityId);
      const symbol = str(instrument?.symbol || order.name).toUpperCase();
      const orderId = str(order.id);
      sideByOrder.set(orderId, str(order.txn_type));
      await upsertOrder({
        market: "IN",
        order_id: orderId,
        symbol,
        security_id: securityId,
        isin: str(order.isin) || instrument?.isin || "",
        name: str(order.name) || instrument?.name || symbol,
        side: str(order.txn_type),
        status: str(order.status),
        quantity: num(order.requested_qty),
        filled_quantity: num(order.traded_qty),
        avg_price: num(order.traded_price),
        created_at: str(order.created_at) || null,
        executed_at: str(order.updated_at) || null,
      });
    }

    const trades = await indiaJson("/trade-book?segment=EQUITY");
    const tradeRows = Array.isArray(asRecord(trades).data) ? (asRecord(trades).data as unknown[]).map(asRecord) : [];
    for (const trade of tradeRows) {
      const securityId = str(trade.scrip_code);
      const instrument = instruments.get(securityId);
      const orderId = str(trade.exch_order_id);
      await upsertFill({
        market: "IN",
        fill_id: str(trade.fill_id),
        order_id: orderId,
        symbol: instrument?.symbol || securityId,
        security_id: securityId,
        isin: instrument?.isin || "",
        name: instrument?.name || instrument?.symbol || securityId,
        side: sideByOrder.get(orderId) || "",
        quantity: num(trade.quantity),
        price: num(trade.price),
        trade_at: str(trade.trade_date) || null,
      });
      fills += 1;
    }
  } catch (error) {
    indiaNote = error instanceof Error ? error.message : "Indian capture failed";
  }

  const holdings = usHoldings.length;
  const note = indiaNote
    ? `US capture finished. Indian capture: ${indiaNote}`
    : "US and Indian capture finished.";
  await sql(
    `insert into report_runs (us_orders, in_orders, fills, holdings, note)
     values ($1,$2,$3,$4,$5)`,
    [orders.length, inOrders, fills, holdings, note],
  );
  return { us_orders: orders.length, in_orders: inOrders, fills, holdings, note };
}

export async function readReport(): Promise<{
  rows: ReportRow[];
  last_run: { ran_at: string; note: string } | null;
}> {
  const fills = await sql<{
    market: string;
    issuer_name: string | null;
    issue_name: string | null;
    security_code: string | null;
    symbol: string | null;
    side: string | null;
    quantity: string | number | null;
    trade_at: string | null;
  }>(
    `select market, issuer_name, issue_name, security_code, symbol, side, quantity, trade_at
     from ledger_fills
     order by trade_at desc nulls last, captured_at desc`,
  );
  const holdings = await sql<{
    market: string;
    issuer_name: string | null;
    issue_name: string | null;
    security_code: string | null;
    symbol: string | null;
    quantity: string | number | null;
  }>(
    `select market, issuer_name, issue_name, security_code, symbol, quantity
     from ledger_holdings
     order by market, symbol`,
  );
  const runs = await sql<{ ran_at: string; note: string }>(
    "select ran_at, note from report_runs order by id desc limit 1",
  );

  const rows: ReportRow[] = fills.map((fill) => {
    const side = (fill.side || "").toUpperCase();
    const day = isoDate(fill.trade_at);
    return {
      market: fill.market,
      gis_id: "",
      issuer_name: fill.issuer_name || "",
      issue_name: fill.issue_name || "",
      security_code: fill.security_code || "",
      symbol: fill.symbol || "",
      side,
      quantity: fill.quantity == null ? null : Number(fill.quantity),
      date_acquired: side === "BUY" ? day : null,
      disposal_date: side === "SELL" ? day : null,
      source: "fill",
      note: "GIS ID must be looked up in EY GIS. INDmoney does not provide it.",
    };
  });

  for (const holding of holdings) {
    const symbol = holding.symbol || "";
    const already = rows.some(
      (row) => row.market === holding.market && row.symbol === symbol && row.side === "BUY" && !row.disposal_date,
    );
    if (already) continue;
    rows.push({
      market: holding.market,
      gis_id: "",
      issuer_name: holding.issuer_name || "",
      issue_name: holding.issue_name || "",
      security_code: holding.security_code || "",
      symbol,
      side: "HOLD",
      quantity: holding.quantity == null ? null : Number(holding.quantity),
      date_acquired: null,
      disposal_date: null,
      source: "holding",
      note: "Opening holding. Acquisition date is not in the portfolio API and needs the broker statement.",
    });
  }

  return { rows, last_run: runs[0] ?? null };
}

export function reportCsv(rows: ReportRow[]): string {
  const header = [
    "Market",
    "Security GIS id",
    "Issuer name",
    "Issue name",
    "Security code",
    "Symbol",
    "Side",
    "Quantity",
    "Date acquired",
    "Disposal date",
    "Source",
    "Note",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.market,
        row.gis_id,
        row.issuer_name,
        row.issue_name,
        row.security_code,
        row.symbol,
        row.side,
        row.quantity ?? "",
        row.date_acquired ?? "",
        row.disposal_date ?? "",
        row.source,
        row.note,
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(","),
    );
  }
  return lines.join("\n");
}
