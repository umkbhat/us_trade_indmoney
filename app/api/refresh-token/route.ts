import { connection } from "next/server";
import { refuseCrossSiteWrite } from "@/lib/guard";
import { refreshAccessToken } from "@/lib/session-token";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function POST(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;

  try {
    await refreshAccessToken();
    return privateJson({
      refreshed: true,
      live_order_placed: false,
      message: "A new access token was generated and stored on the server. The token value is not shown.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token refresh failed";
    return privateJson({ error: message }, 502);
  }
}
