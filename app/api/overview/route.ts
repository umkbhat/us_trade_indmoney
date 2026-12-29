import { connection } from "next/server";
import { loadOverview } from "@/lib/indmoney";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  try {
    const overview = await loadOverview();
    return privateJson(overview);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Overview failed";
    return privateJson({ error: message }, 502);
  }
}
