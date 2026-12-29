import { sql } from "@/lib/db";
import { getAccessToken } from "@/lib/session-token";
import { isComplianceBlocked } from "@/lib/restrictions";

type PlacedOrder = {
  order_id: string;
  order_status: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export async function placeMarketOrder(input: {
  sessionDate: string;
  securityId: string;
  symbol: string;
  side: "BUY" | "SELL";
  amount?: number;
  quantity?: number;
  stopPrice?: number;
  reason: string;
  frozen: Set<string>;
}): Promise<PlacedOrder> {
  const symbol = input.symbol.toUpperCase();
  if (isComplianceBlocked(symbol) || input.frozen.has(symbol)) {
    throw new Error(`${symbol} is restricted. No live order was sent.`);
  }
  if (input.side === "SELL") {
    const open = await openLiveQuantity(input.sessionDate, symbol);
    if (open <= 0 || (input.quantity ?? 0) > open + 0.000001) {
      throw new Error(`${symbol} is not a position this desk opened. No live sell was sent.`);
    }
  }

  const body: Record<string, number | string> = {
    security_id: input.securityId,
    txn_type: input.side,
    order_type: "MARKET",
    validity: "DAY",
    remarks: "us-session-desk",
  };
  if (input.side === "BUY") body.amount = Math.round((input.amount ?? 0) * 100) / 100;
  else body.quantity = input.quantity ?? 0;

  const response = await fetch("https://api.indmoney.com/global/v1/order/place", {
    method: "POST",
    headers: {
      Authorization: await getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const payload = asRecord(await response.json().catch(() => ({})));
  const data = asRecord(payload.data);
  const orderId = typeof data.order_id === "string" ? data.order_id : "";
  const status = typeof data.order_status === "string" ? data.order_status : `HTTP ${response.status}`;
  if (!response.ok || !orderId) {
    throw new Error(typeof payload.message === "string" ? payload.message : `Live order failed with HTTP ${response.status}`);
  }

  await sql(
    `insert into bot_orders (
       session_date, symbol, security_id, side, order_id, status, amount, quantity, stop_price, reason
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.sessionDate,
      symbol,
      input.securityId,
      input.side,
      orderId,
      status,
      input.amount ?? null,
      input.quantity ?? null,
      input.stopPrice ?? null,
      input.reason,
    ],
  );
  return { order_id: orderId, order_status: status };
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export async function syncLiveOrders(sessionDate: string): Promise<string[]> {
  const notes: string[] = [];
  const pending = await sql<{
    order_id: string;
    symbol: string;
    security_id: string;
    side: string;
    stop_price: string | number | null;
  }>(
    `select order_id, symbol, security_id, side, stop_price from bot_orders
     where session_date = $1 and order_id is not null
       and status not in ('FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED')`,
    [sessionDate],
  );
  for (const row of pending) {
    const response = await fetch(`https://api.indmoney.com/global/v1/orders/${encodeURIComponent(row.order_id)}`, {
      headers: { Authorization: await getAccessToken() },
      cache: "no-store",
    });
    const payload = asRecord(await response.json().catch(() => ({})));
    const data = asRecord(payload.data);
    if (!response.ok) {
      notes.push(`${row.symbol} order ${row.order_id} could not be read.`);
      continue;
    }
    const status = typeof data.order_status === "string" ? data.order_status : "UNKNOWN";
    const filled = numberOrNull(data.filled_quantity) ?? 0;
    const avg = numberOrNull(data.avg_fill_price);
    await sql(
      `update bot_orders set status = $1, filled_quantity = $2, avg_price = $3 where order_id = $4`,
      [status, filled, avg, row.order_id],
    );
    if (row.side === "BUY" && status === "FILLED" && filled > 0) {
      const price = avg ?? 0;
      await sql(
        `insert into paper_positions (session_date, symbol, security_id, quantity, avg_price, stop_price)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (session_date, symbol) do update set quantity = excluded.quantity, avg_price = excluded.avg_price`,
        [sessionDate, row.symbol, row.security_id, filled, price, row.stop_price],
      );
      notes.push(`${row.symbol} live buy filled ${filled}.`);
    }
    if (row.side === "SELL" && status === "FILLED") {
      await sql("delete from paper_positions where session_date = $1 and symbol = $2", [sessionDate, row.symbol]);
      notes.push(`${row.symbol} live sell filled.`);
    }
    if (status === "REJECTED" || status === "CANCELLED" || status === "EXPIRED") {
      notes.push(`${row.symbol} live ${row.side.toLowerCase()} ${status.toLowerCase()}.`);
    }
  }
  return notes;
}

export async function liveSymbols(sessionDate: string): Promise<string[]> {
  const rows = await sql<{ symbol: string }>(
    `select distinct symbol from bot_orders
     where session_date = $1 and status not in ('REJECTED', 'CANCELLED', 'EXPIRED')`,
    [sessionDate],
  );
  return rows.map((row) => row.symbol);
}

export async function hasPendingSell(sessionDate: string, symbol: string): Promise<boolean> {
  const rows = await sql<{ order_id: string }>(
    `select order_id from bot_orders
     where session_date = $1 and symbol = $2 and side = 'SELL'
       and status not in ('FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED')`,
    [sessionDate, symbol],
  );
  return rows.length > 0;
}

export async function openLiveQuantity(sessionDate: string, symbol: string): Promise<number> {
  const rows = await sql<{ side: string; filled_quantity: string | number | null; quantity: string | number | null }>(
    `select side, filled_quantity, quantity from bot_orders
     where session_date = $1 and symbol = $2 and status not in ('REJECTED', 'CANCELLED')`,
    [sessionDate, symbol],
  );
  return rows.reduce((sum, row) => {
    const qty = Number(row.filled_quantity ?? 0);
    return sum + (row.side === "SELL" ? -qty : qty);
  }, 0);
}
