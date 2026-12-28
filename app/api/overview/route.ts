import { loadOverview } from "@/lib/indmoney";

export async function GET() {
  try {
    const overview = await loadOverview();
    return Response.json(overview);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Overview failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
