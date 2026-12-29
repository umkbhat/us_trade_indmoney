export function refuseCrossSiteWrite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin" && site !== "none") {
      return Response.json(
        { error: "Cross-site writes are refused." },
        { status: 403 },
      );
    }
    return null;
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return Response.json(
      { error: "Cross-site writes are refused." },
      { status: 403 },
    );
  }
  return null;
}

const gates = globalThis as unknown as {
  deskBusy?: Set<string>;
  deskLastCall?: Map<string, number>;
};

export function refuseRepeat(key: string, windowMs: number): Response | null {
  gates.deskLastCall ??= new Map();
  const now = Date.now();
  const last = gates.deskLastCall.get(key) ?? 0;
  if (now - last < windowMs) {
    return Response.json(
      { error: "Wait a moment before calling this again." },
      { status: 429, headers: { "cache-control": "private, no-store" } },
    );
  }
  gates.deskLastCall.set(key, now);
  return null;
}

export function beginExclusive(key: string): Response | null {
  gates.deskBusy ??= new Set();
  if (gates.deskBusy.has(key)) {
    return Response.json(
      { error: "That request is already running." },
      { status: 429, headers: { "cache-control": "private, no-store" } },
    );
  }
  gates.deskBusy.add(key);
  return null;
}

export function endExclusive(key: string): void {
  gates.deskBusy?.delete(key);
}
