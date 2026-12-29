import { connection } from "next/server";
import { beginExclusive, endExclusive, refuseCrossSiteWrite, refuseRepeat } from "@/lib/guard";
import { captureLedger, readReport, reportCsv } from "@/lib/ledger";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  try {
    const report = await readReport();
    const url = new URL(request.url);
    if (url.searchParams.get("format") === "csv") {
      return new Response(reportCsv(report.rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": "attachment; filename=ey-transaction-report.csv",
          "cache-control": "private, no-store",
        },
      });
    }
    return privateJson(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Report read failed";
    return privateJson({ error: message }, 502);
  }
}

export async function POST(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;
  const repeat = refuseRepeat("capture", 60_000);
  if (repeat) return repeat;
  const busy = beginExclusive("capture");
  if (busy) return busy;
  try {
    const result = await captureLedger();
    const report = await readReport();
    return privateJson({ capture: result, ...report });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Capture failed";
    return privateJson({ error: message }, 502);
  } finally {
    endExclusive("capture");
  }
}
