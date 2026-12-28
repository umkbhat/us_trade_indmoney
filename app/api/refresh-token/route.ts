import { refuseCrossSiteWrite } from "@/lib/guard";
import { refreshAccessToken } from "@/lib/session-token";

export async function POST(request: Request) {
  const blocked = refuseCrossSiteWrite(request);
  if (blocked) return blocked;

  try {
    await refreshAccessToken();
    return Response.json({
      refreshed: true,
      live_order_placed: false,
      message: "A new access token was generated and stored on the server. The token value is not shown.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token refresh failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
