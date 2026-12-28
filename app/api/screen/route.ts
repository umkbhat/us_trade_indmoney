import { screenUniverse } from "@/lib/indmoney";

export async function GET(request: Request) {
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
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Screen failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
