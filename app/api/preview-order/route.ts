import { oneWayCost, type PlanId } from "@/lib/costs";
import { refuseCrossSiteWrite } from "@/lib/guard";
import { getActiveHoldings, getWallet, hasLiveToken, liveTradingEnabled, lookupSymbol } from "@/lib/indmoney";
import { complianceBlockReason, isComplianceBlocked, normalizeSymbol } from "@/lib/restrictions";

export async function POST(request: Request) {
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const symbol = normalizeSymbol(String(body.symbol ?? ""));
  const side = String(body.side ?? "BUY").toUpperCase();
  const amount = Number(body.amount);
  const plan = String(body.plan ?? "A").toUpperCase() === "B" ? "B" : "A";

  if (!symbol) return Response.json({ error: "Symbol is required." }, { status: 400 });
  if (side !== "BUY" && side !== "SELL") {
    return Response.json({ error: "Side must be BUY or SELL." }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return Response.json({ error: "Amount must be a positive USD number." }, { status: 400 });
  }

  if (isComplianceBlocked(symbol)) {
    return Response.json(
      {
        error: complianceBlockReason(symbol),
        blocked: true,
        live_order_placed: false,
      },
      { status: 409 },
    );
  }

  try {
    const quote = await lookupSymbol(symbol);
    if (!quote) {
      return Response.json({ error: "Symbol not found." }, { status: 404 });
    }

    const frozen = hasLiveToken()
      ? new Set((await getActiveHoldings()).map((holding) => holding.symbol))
      : new Set(quote.frozen ? [quote.symbol] : []);

    if (frozen.has(symbol)) {
      return Response.json(
        {
          error: `${symbol} is a frozen holding. This desk will not buy more of it or sell it.`,
          frozen: true,
        },
        { status: 409 },
      );
    }

    const wallet = hasLiveToken() ? await getWallet() : { trading_balance: 250 };
    const cash = wallet?.trading_balance ?? 0;
    const cost = oneWayCost(plan as PlanId, amount, side as "BUY" | "SELL");
    const needed = side === "BUY" ? amount + cost.total : cost.total;

    return Response.json({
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
    return Response.json({ error: message }, { status: 502 });
  }
}
