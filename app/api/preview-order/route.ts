import { connection } from "next/server";
import { oneWayCost, type PlanId } from "@/lib/costs";
import { refuseCrossSiteWrite } from "@/lib/guard";
import { getActiveHoldings, getWallet, hasLiveToken, liveTradingEnabled, lookupSymbol } from "@/lib/indmoney";
import { complianceBlockReason, isComplianceBlocked, normalizeSymbol } from "@/lib/restrictions";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function POST(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return privateJson({ error: "Send a JSON body." }, 400);
  }

  const symbol = normalizeSymbol(String(body.symbol ?? ""));
  const side = String(body.side ?? "BUY").toUpperCase();
  const amount = Number(body.amount);
  const plan = String(body.plan ?? "A").toUpperCase() === "B" ? "B" : "A";

  if (!symbol) return privateJson({ error: "Symbol is required." }, 400);
  if (side !== "BUY" && side !== "SELL") {
    return privateJson({ error: "Side must be BUY or SELL." }, 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return privateJson({ error: "Amount must be a positive USD number." }, 400);
  }

  if (isComplianceBlocked(symbol)) {
    return privateJson(
      {
        error: complianceBlockReason(symbol),
        blocked: true,
        live_order_placed: false,
      },
      409,
    );
  }

  try {
    const quote = await lookupSymbol(symbol);
    if (!quote) {
      return privateJson({ error: "Symbol not found." }, 404);
    }

    const frozen = hasLiveToken()
      ? new Set((await getActiveHoldings()).map((holding) => holding.symbol))
      : new Set(quote.frozen ? [quote.symbol] : []);

    if (frozen.has(symbol)) {
      return privateJson(
        {
          error: `${symbol} is a frozen holding. This desk will not buy more of it or sell it.`,
          frozen: true,
        },
        409,
      );
    }

    const wallet = hasLiveToken() ? await getWallet() : { trading_balance: 250 };
    const cash = wallet?.trading_balance ?? 0;
    const cost = oneWayCost(plan as PlanId, amount, side as "BUY" | "SELL");
    const needed = side === "BUY" ? amount + cost.total : cost.total;

    return privateJson({
      preview: true,
      live_order_placed: false,
      live_trading_enabled: liveTradingEnabled(),
      symbol,
      side,
      amount,
      plan,
      last_price: quote.live_price,
      estimated_cost: cost,
      cash_available: cash,
      cash_ok: side === "SELL" ? true : cash >= needed,
      reason:
        "Live order placement is off. This endpoint only checks the freeze list, cash, and estimated charges.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Preview failed";
    return privateJson({ error: message }, 502);
  }
}
