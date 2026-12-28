export type PlanId = "A" | "B";

export type SideCost = {
  brokerage: number;
  gst: number;
  ifsca: number;
  sec: number;
  total: number;
  pct: number;
};

function brokerage(plan: PlanId, value: number): number {
  if (plan === "A") return Math.min(value * 0.0025, 25);
  return Math.min(Math.max(value * 0.001, 0.6), 10);
}

function ifsca(value: number): number {
  return Math.max(value * 0.00005, 0.01);
}

function sec(value: number): number {
  return Math.max(value * 0.0000206, 0.01);
}

export function oneWayCost(plan: PlanId, value: number, side: "BUY" | "SELL"): SideCost {
  const broker = brokerage(plan, value);
  const gst = broker * 0.18;
  const turnover = ifsca(value);
  const secFee = side === "SELL" ? sec(value) : 0;
  const total = broker + gst + turnover + secFee;
  return {
    brokerage: round4(broker),
    gst: round4(gst),
    ifsca: round4(turnover),
    sec: round4(secFee),
    total: round4(total),
    pct: value > 0 ? round4((total / value) * 100) : 0,
  };
}

export function roundTripCost(plan: PlanId, value: number) {
  const buy = oneWayCost(plan, value, "BUY");
  const sell = oneWayCost(plan, value, "SELL");
  const total = buy.total + sell.total;
  return {
    buy,
    sell,
    total: round4(total),
    pct: value > 0 ? round4((total / value) * 100) : 0,
  };
}

export function recommendPlan(typicalTicketUsd: number): {
  plan: PlanId;
  reason: string;
} {
  if (typicalTicketUsd < 240) {
    return {
      plan: "A",
      reason:
        "Plan A is cheaper below about $240 per order because Plan B charges a $0.60 minimum.",
    };
  }
  return {
    plan: "B",
    reason:
      "Plan B is cheaper from about $240 per order upward, and the gap widens on larger tickets.",
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
