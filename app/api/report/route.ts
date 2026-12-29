import { connection } from "next/server";
import { refuseCrossSiteWrite } from "@/lib/guard";
import { captureLedger, readReport, reportCsv } from "@/lib/ledger";

export async function GET(request: Request) {
  await connection();
  try {
    const report = await readReport();
    const url = new URL(request.url);
    if (url.searchParams.get("format") === "csv") {
      return new Response(reportCsv(report.rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": "attachment; filename=ey-transaction-report.csv",
        },
      });
    }
    return Response.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Report read failed";
    return Response.json({ error: message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;
  try {
    const result = await captureLedger();
    const report = await readReport();
    return Response.json({ capture: result, ...report });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Capture failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
