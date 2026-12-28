import { lookupSymbol } from "@/lib/indmoney";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  try {
    const quote = await lookupSymbol(symbol);
    if (!quote) {
      return Response.json({ error: "Symbol not found in the US instrument list." }, { status: 404 });
    }
    return Response.json(quote);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quote failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
