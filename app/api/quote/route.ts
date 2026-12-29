import { connection } from "next/server";
import { lookupSymbol } from "@/lib/indmoney";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  try {
    const quote = await lookupSymbol(symbol);
    if (!quote) {
      return privateJson({ error: "Symbol not found in the US instrument list." }, 404);
    }
    return privateJson(quote);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quote failed";
    return privateJson({ error: message }, 502);
  }
}
