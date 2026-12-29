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
       session_date, symbol, security_id, side, order_id, status, amount, quantity, reason
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.sessionDate,
      symbol,
      input.securityId,
      input.side,
      orderId,
      status,
      input.amount ?? null,
      input.quantity ?? null,
      input.reason,
    ],
  );
  return { order_id: orderId, order_status: status };
}

export async function openLiveQuantity(sessionDate: string, symbol: string): Promise<number> {
  const rows = await sql<{ side: string; filled_quantity: string | number | null; quantity: string | number | null }>(
    `select side, filled_quantity, quantity from bot_orders
     where session_date = $1 and symbol = $2 and status not in ('REJECTED', 'CANCELLED')`,
    [sessionDate, symbol],
  );
  return rows.reduce((sum, row) => {
    const qty = Number(row.filled_quantity ?? row.quantity ?? 0);
    return sum + (row.side === "SELL" ? -qty : qty);
  }, 0);
}
