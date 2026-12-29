import { connection } from "next/server";
import { beginExclusive, endExclusive, refuseCrossSiteWrite, refuseRepeat } from "@/lib/guard";
import { readPaperBook, runPaperCycle } from "@/lib/paper";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  try {
    const url = new URL(request.url);
    const symbol = url.searchParams.get("symbol")?.trim().toUpperCase() || undefined;
    return privateJson(await readPaperBook(symbol));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paper book read failed";
    return privateJson({ error: message }, 502);
  }
}

export async function POST(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;
  const repeat = refuseRepeat("paper", 20_000);
  if (repeat) return repeat;
  const busy = beginExclusive("paper");
  if (busy) return busy;
  try {
    const cycle = await runPaperCycle();
    const book = await readPaperBook();
    return privateJson({ cycle, ...book });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paper cycle failed";
    return privateJson({ error: message }, 502);
  } finally {
    endExclusive("paper");
  }
}
