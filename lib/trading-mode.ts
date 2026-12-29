export type TradingMode = "paper" | "live";

export function tradingMode(): TradingMode {
  const requested = process.env.TRADING_MODE?.trim().toLowerCase();
  const armed = process.env.LIVE_TRADING === "1";
  return requested === "live" && armed ? "live" : "paper";
}
