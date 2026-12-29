import { connection } from "next/server";
import { refuseRepeat } from "@/lib/guard";
import { screenUniverse } from "@/lib/indmoney";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const busy = refuseRepeat("screen", 20_000);
  if (busy) return busy;

  const url = new URL(request.url);
  const minPrice = Number(url.searchParams.get("min_price") ?? "5");
  const minVolume = Number(url.searchParams.get("min_volume") ?? "500000");
  const maxSpread = Number(url.searchParams.get("max_spread_pct") ?? "0.4");
  try {
    const result = await screenUniverse({
      min_price: Number.isFinite(minPrice) ? minPrice : 5,
      min_volume: Number.isFinite(minVolume) ? minVolume : 500000,
      max_spread_pct: Number.isFinite(maxSpread) ? maxSpread : 0.4,
    });
    return privateJson(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Screen failed";
    return privateJson({ error: message }, 502);
  }
}
