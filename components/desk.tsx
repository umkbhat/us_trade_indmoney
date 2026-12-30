"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScanChecks, type ScanCheck, type StockTrail } from "@/components/scan-checks";
import { recommendPlan, roundTripCost, type PlanId } from "@/lib/costs";
import type { CredentialStatus, Overview, Quote, ReportRow, ScreenResult } from "@/lib/types";

function money(value: number | null | undefined, digits = 2) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function pct(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function tone(value: number | null | undefined) {
  if (value == null) return "text-muted-foreground";
  if (value > 0) return "text-emerald-400";
  if (value < 0) return "text-rose-400";
  return "text-muted-foreground";
}

export function Desk({ initialOverview }: { initialOverview: Overview | null }) {
  const [overview, setOverview] = useState<Overview | null>(initialOverview);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [screen, setScreen] = useState<ScreenResult | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [screening, setScreening] = useState(false);
  const [minPrice, setMinPrice] = useState("5");
  const [minVolume, setMinVolume] = useState("500000");
  const [maxSpread, setMaxSpread] = useState("0.40");
  const [symbol, setSymbol] = useState("");
  const [lookup, setLookup] = useState<Quote | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [ticket, setTicket] = useState("200");
  const [plan, setPlan] = useState<PlanId>("A");
  const [preview, setPreview] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<CredentialStatus | null>(
    initialOverview?.credentials ?? null,
  );
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [refreshingToken, setRefreshingToken] = useState(false);
  const [reportRows, setReportRows] = useState<ReportRow[]>([]);
  const [reportNote, setReportNote] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [tradingModeLabel, setTradingModeLabel] = useState("paper");
  const [paperNote, setPaperNote] = useState<string | null>(null);
  const [paperBusy, setPaperBusy] = useState(false);
  const [paperCash, setPaperCash] = useState<number | null>(null);
  const [paperPnl, setPaperPnl] = useState<number | null>(null);
  const [paperFills, setPaperFills] = useState<
    { symbol: string; side: string; quantity: number; price: number; realized_pnl: number | null; reason: string; filled_at?: string }[]
  >([]);
  const [paperPositions, setPaperPositions] = useState<
    {
      symbol: string;
      quantity: number;
      avg_price: number;
      stop_price: number | null;
      last_price: number | null;
      unrealized_pnl: number | null;
      charges: number | null;
      expected_pnl: number | null;
    }[]
  >([]);
  const [paperOpenPnl, setPaperOpenPnl] = useState<number | null>(null);
  const [livePositions, setLivePositions] = useState<
    {
      symbol: string;
      quantity: number;
      avg_price: number;
      stop_price: number | null;
      last_price: number | null;
      unrealized_pnl: number | null;
      charges: number | null;
      expected_pnl: number | null;
    }[]
  >([]);
  const [liveFills, setLiveFills] = useState<
    {
      symbol: string;
      side: string;
      quantity: number;
      price: number;
      realized_pnl: number | null;
      reason: string;
      filled_at?: string;
      status?: string;
    }[]
  >([]);
  const [livePnl, setLivePnl] = useState<number | null>(null);
  const [liveOpenPnl, setLiveOpenPnl] = useState<number | null>(null);
  const [paperChecks, setPaperChecks] = useState<ScanCheck[]>([]);
  const [stockTrails, setStockTrails] = useState<StockTrail[]>([]);

  async function loadOverview() {
    setLoading(true);
    setOverviewError(null);
    try {
      const response = await fetch("/api/overview");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the desk.");
      setOverview(data as Overview);
      setCredentials((data as Overview).credentials);
    } catch (error) {
      setOverviewError(error instanceof Error ? error.message : "Could not load the desk.");
    } finally {
      setLoading(false);
    }
  }

  async function loadCredentials() {
    try {
      const response = await fetch("/api/credentials");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not read variable status.");
      setCredentials(data as CredentialStatus);
    } catch (error) {
      setRefreshNote(error instanceof Error ? error.message : "Could not read variable status.");
    }
  }

  function applyPaper(data: {
    trading_mode?: string;
    paper_cash?: number;
    realized_pnl?: number;
    open_pnl?: number;
    fills?: { symbol: string; side: string; quantity: number; price: number; realized_pnl: number | null; reason: string; filled_at?: string }[];
    positions?: {
      symbol: string;
      quantity: number;
      avg_price: number;
      stop_price: number | null;
      last_price: number | null;
      unrealized_pnl: number | null;
      charges: number | null;
      expected_pnl: number | null;
    }[];
    live_positions?: {
      symbol: string;
      quantity: number;
      avg_price: number;
      stop_price: number | null;
      last_price: number | null;
      unrealized_pnl: number | null;
      charges: number | null;
      expected_pnl: number | null;
    }[];
    live_fills?: {
      symbol: string;
      side: string;
      quantity: number;
      price: number;
      realized_pnl: number | null;
      reason: string;
      filled_at?: string;
      status?: string;
    }[];
    live_realized_pnl?: number;
    live_open_pnl?: number;
    last_cycle?: { note?: string } | null;
    cycle?: { note?: string };
    checks?: ScanCheck[];
    stock_trails?: StockTrail[];
  }) {
    setTradingModeLabel(data.trading_mode === "live" ? "live" : "paper");
    setPaperCash(data.paper_cash ?? null);
    setPaperPnl(data.realized_pnl ?? null);
    setPaperOpenPnl(data.open_pnl ?? null);
    setPaperFills(data.fills ?? []);
    setPaperPositions(data.positions ?? []);
    setLivePositions(data.live_positions ?? []);
    setLiveFills(data.live_fills ?? []);
    setLivePnl(data.live_realized_pnl ?? null);
    setLiveOpenPnl(data.live_open_pnl ?? null);
    setPaperNote(data.cycle?.note ?? data.last_cycle?.note ?? "No paper cycle has run yet.");
    setPaperChecks(data.checks ?? []);
    setStockTrails(data.stock_trails ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    async function refreshPaper() {
      try {
        const response = await fetch("/api/paper");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not read the paper book.");
        if (!cancelled) applyPaper(data);
      } catch (error) {
        if (!cancelled) {
          setPaperNote(error instanceof Error ? error.message : "Could not read the paper book.");
        }
      }
    }
    void refreshPaper();
    const timer = window.setInterval(() => {
      void refreshPaper();
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  async function loadPaper() {
    try {
      const response = await fetch("/api/paper");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not read the paper book.");
      applyPaper(data);
    } catch (error) {
      setPaperNote(error instanceof Error ? error.message : "Could not read the paper book.");
    }
  }

  async function runPaper() {
    setPaperBusy(true);
    setPaperNote(null);
    try {
      const response = await fetch("/api/paper", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Paper cycle failed.");
      applyPaper(data);
    } catch (error) {
      setPaperNote(error instanceof Error ? error.message : "Paper cycle failed.");
    } finally {
      setPaperBusy(false);
    }
  }

  async function loadReport() {
    try {
      const response = await fetch("/api/report");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not read the report.");
      setReportRows((data.rows ?? []) as ReportRow[]);
      setReportNote(data.last_run?.note ?? "No capture has been stored yet.");
    } catch (error) {
      setReportNote(error instanceof Error ? error.message : "Could not read the report.");
    }
  }

  async function captureReport() {
    setCapturing(true);
    setReportNote(null);
    try {
      const response = await fetch("/api/report", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Capture failed.");
      setReportRows((data.rows ?? []) as ReportRow[]);
      setReportNote(data.capture?.note ?? "Capture stored.");
    } catch (error) {
      setReportNote(error instanceof Error ? error.message : "Capture failed.");
    } finally {
      setCapturing(false);
    }
  }

  async function generateToken() {
    setRefreshingToken(true);
    setRefreshNote(null);
    try {
      const response = await fetch("/api/refresh-token", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Token generation failed.");
      setRefreshNote(data.message);
      await loadOverview();
      await loadCredentials();
    } catch (error) {
      setRefreshNote(error instanceof Error ? error.message : "Token generation failed.");
    } finally {
      setRefreshingToken(false);
    }
  }

  const holdingsValue = useMemo(() => {
    return (overview?.holdings ?? []).reduce((sum, row) => sum + (row.market_value ?? 0), 0);
  }, [overview]);

  const holdingsPnl = useMemo(() => {
    return (overview?.holdings ?? []).reduce((sum, row) => sum + (row.pnl ?? 0), 0);
  }, [overview]);

  async function runScreen() {
    setScreening(true);
    setScreenError(null);
    try {
      const params = new URLSearchParams({
        min_price: minPrice,
        min_volume: minVolume,
        max_spread_pct: maxSpread,
      });
      const response = await fetch(`/api/screen?${params.toString()}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Screen failed.");
      setScreen(data as ScreenResult);
    } catch (error) {
      setScreenError(error instanceof Error ? error.message : "Screen failed.");
    } finally {
      setScreening(false);
    }
  }

  async function runLookup() {
    setLookupError(null);
    setLookup(null);
    try {
      const response = await fetch(`/api/quote?symbol=${encodeURIComponent(symbol)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Lookup failed.");
      setLookup(data as Quote);
    } catch (error) {
      setLookupError(error instanceof Error ? error.message : "Lookup failed.");
    }
  }

  async function runPreview() {
    setPreview(null);
    try {
      const response = await fetch("/api/preview-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: lookup?.symbol || symbol,
          side: "BUY",
          amount: Number(ticket),
          plan,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Preview failed.");
      setPreview(
        `${data.symbol} buy preview: estimated charges ${money(data.estimated_cost.total)}. Cash available ${money(data.cash_available)}. No live order was sent.`,
      );
    } catch (error) {
      setPreview(error instanceof Error ? error.message : "Preview failed.");
    }
  }

  const ticketValue = Number(ticket) || 0;
  const planA = roundTripCost("A", ticketValue);
  const planB = roundTripCost("B", ticketValue);
  const suggestion = recommendPlan(ticketValue || 200);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs tracking-[0.2em] text-amber-300 uppercase">US session desk</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Review first. Restricted names stay blocked.</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            This desk reads your INDmoney US account, screens tradable US stocks, and refuses any automated buy or sell on current holdings and on the employment blocklist.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={overview?.mode === "live" ? "default" : "secondary"}>
            {overview?.mode === "live" ? "Live account" : "Sample data"}
          </Badge>
          <Badge variant="outline">{overview?.market?.session ?? "Session unknown"}</Badge>
          <Button variant="outline" onClick={() => void loadOverview()} disabled={loading}>
            Refresh
          </Button>
        </div>
      </header>

      {overview?.notice ? (
        <Alert>
          <AlertTitle>Sample mode</AlertTitle>
          <AlertDescription>{overview.notice}</AlertDescription>
        </Alert>
      ) : null}
      {!overview && !overviewError ? (
        <Alert variant="destructive">
          <AlertTitle>Desk could not load</AlertTitle>
          <AlertDescription>Refresh to try the account read again.</AlertDescription>
        </Alert>
      ) : null}
      {overviewError ? (
        <Alert variant="destructive">
          <AlertTitle>Desk could not load</AlertTitle>
          <AlertDescription>{overviewError}</AlertDescription>
        </Alert>
      ) : null}

      <OpenBook
        paperPositions={paperPositions}
        livePositions={livePositions}
        paperFills={paperFills}
        liveFills={liveFills}
        paperPnl={paperPnl}
        paperOpenPnl={paperOpenPnl}
        livePnl={livePnl}
        liveOpenPnl={liveOpenPnl}
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Account" value={loading ? "Loading" : overview?.account_status ?? "—"} />
        <Stat label="Trading cash" value={loading ? "Loading" : money(overview?.wallet?.trading_balance)} />
        <Stat label="Frozen holdings value" value={loading ? "Loading" : money(holdingsValue)} />
        <Stat
          label="Frozen holdings P&L"
          value={loading ? "Loading" : money(holdingsPnl)}
          className={tone(holdingsPnl)}
        />
      </section>

      <Tabs defaultValue="holdings">
        <TabsList className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="holdings">Frozen holdings</TabsTrigger>
          <TabsTrigger value="blocked">Blocklist</TabsTrigger>
          <TabsTrigger value="screen">US screen</TabsTrigger>
          <TabsTrigger value="costs">Charges</TabsTrigger>
          <TabsTrigger value="capacity">Capacity</TabsTrigger>
          <TabsTrigger value="variables">Variables</TabsTrigger>
          <TabsTrigger value="report">EY report</TabsTrigger>
          <TabsTrigger value="paper">Paper day</TabsTrigger>
        </TabsList>

        <TabsContent value="holdings" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Existing US stocks are locked</CardTitle>
              <CardDescription>
                Frozen means the desk can show price and P&L, and it will not buy more, sell, or rebalance these names.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-sm text-muted-foreground">Loading holdings…</p>
              ) : overview?.holdings.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Avg</TableHead>
                      <TableHead>Last</TableHead>
                      <TableHead>Value</TableHead>
                      <TableHead>P&L</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.holdings.map((row) => (
                      <TableRow key={row.security_id}>
                        <TableCell className="font-medium">{row.symbol}</TableCell>
                        <TableCell>{row.quantity.toFixed(4)}</TableCell>
                        <TableCell>{money(row.avg_price)}</TableCell>
                        <TableCell>{money(row.live_price)}</TableCell>
                        <TableCell>{money(row.market_value)}</TableCell>
                        <TableCell className={tone(row.pnl)}>
                          {money(row.pnl)} {pct(row.pnl_pct)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">Frozen</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No active US holdings were returned.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="blocked" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Employment blocklist</CardTitle>
              <CardDescription>
                UHG and BHGE are blocked. UNH and BKR are blocked too, because those are the current listed tickers for UnitedHealth Group and Baker Hughes. No automated buy or sell is allowed on these names.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Symbol</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Rule</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(overview?.blocked_symbols ?? ["UHG", "UNH", "BHGE", "BKR"]).map((symbol) => (
                    <TableRow key={symbol}>
                      <TableCell className="font-medium">{symbol}</TableCell>
                      <TableCell>{symbol === "UHG" || symbol === "UNH" ? "UnitedHealth Group" : "Baker Hughes"}</TableCell>
                      <TableCell>
                        <Badge variant="destructive">No automated trades</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="screen" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Scan tradable US stocks</CardTitle>
              <CardDescription>
                A full scan quotes every tradable US stock in batches of 1,000. Frozen holdings can appear in the list, marked locked, and cannot be ticketed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-4">
                <label className="space-y-1 text-sm">
                  Min price
                  <Input value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
                </label>
                <label className="space-y-1 text-sm">
                  Min volume
                  <Input value={minVolume} onChange={(event) => setMinVolume(event.target.value)} />
                </label>
                <label className="space-y-1 text-sm">
                  Max spread %
                  <Input value={maxSpread} onChange={(event) => setMaxSpread(event.target.value)} />
                </label>
                <div className="flex items-end">
                  <Button onClick={() => void runScreen()} disabled={screening}>
                    {screening ? "Scanning…" : "Scan universe"}
                  </Button>
                </div>
              </div>
              {screenError ? <p className="text-sm text-rose-400">{screenError}</p> : null}
              {screen ? (
                <p className="text-sm text-muted-foreground">
                  Scanned {screen.scanned.toLocaleString()} tradable US stocks, received {screen.quoted.toLocaleString()} quotes, showing {screen.rows.length} names after filters.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">No scan yet. Start one during US hours for live prices.</p>
              )}
              {screen?.rows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Last</TableHead>
                      <TableHead>Day</TableHead>
                      <TableHead>Volume</TableHead>
                      <TableHead>Spread</TableHead>
                      <TableHead>Desk</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {screen.rows.map((row) => (
                      <TableRow key={row.security_id}>
                        <TableCell className="font-medium">{row.symbol}</TableCell>
                        <TableCell>{money(row.live_price)}</TableCell>
                        <TableCell className={tone(row.day_change_percentage)}>{pct(row.day_change_percentage)}</TableCell>
                        <TableCell>{row.volume?.toLocaleString() ?? "—"}</TableCell>
                        <TableCell>{row.spread_pct == null ? "—" : `${row.spread_pct.toFixed(3)}%`}</TableCell>
                        <TableCell>{row.blocked ? "Blocked" : row.frozen ? "Frozen" : "Review only"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Look up one symbol</CardTitle>
              <CardDescription>Use this to inspect a name before any later trade ticket.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={symbol}
                  onChange={(event) => setSymbol(event.target.value.toUpperCase())}
                  placeholder="AAPL"
                />
                <Button variant="outline" onClick={() => void runLookup()}>
                  Get quote
                </Button>
              </div>
              {lookupError ? <p className="text-sm text-rose-400">{lookupError}</p> : null}
              {lookup ? (
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <p>
                    {lookup.symbol} last {money(lookup.live_price)} · day {pct(lookup.day_change_percentage)}
                  </p>
                  <p>
                    Bid {money(lookup.bid_price)} / ask {money(lookup.ask_price)} · {lookup.blocked ? "Employment blocklist" : lookup.frozen ? "Frozen holding" : "Not restricted"}
                  </p>
                </div>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input value={ticket} onChange={(event) => setTicket(event.target.value)} />
                <Button onClick={() => void runPreview()}>Preview buy, do not send</Button>
              </div>
              {preview ? <p className="text-sm">{preview}</p> : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="costs" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Plan A vs Plan B</CardTitle>
              <CardDescription>
                Recommended for a {money(ticketValue || 200)} ticket: Plan {suggestion.plan}. {suggestion.reason}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Button variant={plan === "A" ? "default" : "outline"} onClick={() => setPlan("A")}>
                  Plan A
                </Button>
                <Button variant={plan === "B" ? "default" : "outline"} onClick={() => setPlan("B")}>
                  Plan B
                </Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ticket</TableHead>
                    <TableHead>Plan A round trip</TableHead>
                    <TableHead>Plan B round trip</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>{money(ticketValue)}</TableCell>
                    <TableCell>
                      {money(planA.total)} ({planA.pct.toFixed(2)}%)
                    </TableCell>
                    <TableCell>
                      {money(planB.total)} ({planB.pct.toFixed(2)}%)
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <p className="text-sm text-muted-foreground">
                Estimates include brokerage, 18% GST on brokerage, IFSCA turnover fee, and the sell-side SEC fee. Spread, FX, and tax are extra. Confirm the plan in the INDmoney app.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="capacity" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>What US hours can support</CardTitle>
              <CardDescription>Regular session is 6.5 hours. Quote limits are generous. Order limits are tight.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              <Capacity title="Review" body="Quotes allow 1,000 symbols per call and 5 calls per second, so the tradable US stock list can be refreshed in a few seconds." />
              <Capacity title="Trade" body="Place order is limited to 5 per minute. A safe live pace is about 2 new orders per minute after status checks." />
              <Capacity title="Universe" body={overview?.universe ? `${overview.universe.us_stocks_tradable.toLocaleString()} tradable US stocks and ${overview.universe.us_etfs_tradable.toLocaleString()} tradable US ETFs.` : "Universe counts load with the account."} />
              <Capacity title="Live orders" body="This build does not send live orders. Preview checks the freeze list and cash only." />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="variables" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Update INDmoney variables</CardTitle>
              <CardDescription>
                Values stay in App Secrets and are never shown on this page. After you save them, refresh this desk.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Variable</TableHead>
                    <TableHead>What to enter</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <VariableRow
                    name="IND_MONEY_ACCESS_TOKEN"
                    hint="Today’s access token from the Access Tokens page."
                    set={credentials?.access_token}
                  />
                  <VariableRow
                    name="IND_MONEY_CLIENT_ID"
                    hint="Client ID shown after TOTP setup. Sent as x-api-key."
                    set={credentials?.client_id}
                  />
                  <VariableRow
                    name="IND_MONEY_MPIN"
                    hint="Your INDmoney account MPIN."
                    set={credentials?.mpin}
                  />
                  <VariableRow
                    name="IND_MONEY_TOTP_SECRET"
                    hint="Authenticator setup key, not the 6-digit code."
                    set={credentials?.totp_secret}
                  />
                </TableBody>
              </Table>
              <p className="text-sm text-muted-foreground">
                Update the values at{" "}
                <a
                  className="underline underline-offset-4"
                  href="https://cursor.com/dashboard/apps/security/secrets"
                  target="_blank"
                  rel="noreferrer"
                >
                  Apps &gt; App Secrets
                </a>
                . Do not paste them into chat or into this page.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void loadCredentials()}>
                  Recheck variables
                </Button>
                <Button
                  onClick={() => void generateToken()}
                  disabled={!credentials?.totp_ready || refreshingToken}
                >
                  {refreshingToken ? "Generating…" : "Generate today’s token"}
                </Button>
              </div>
              {refreshNote ? <p className="text-sm">{refreshNote}</p> : null}
              {!credentials?.totp_ready ? (
                <p className="text-sm text-muted-foreground">
                  Token generation stays off until Client ID, MPIN, and TOTP secret are all set.
                </p>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="paper" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Paper day</CardTitle>
              <CardDescription>
                Each cycle stores the quote fields INDmoney returns, builds 5-minute candles from those snapshots, and buys or sells. Paper mode records dummy fills. Live mode sends market orders only when TRADING_MODE=live and LIVE_TRADING=1. Shorts are ignored. Frozen holdings and the blocklist stay out.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void runPaper()} disabled={paperBusy}>
                  {paperBusy ? "Running…" : "Run paper cycle"}
                </Button>
                <Button variant="outline" onClick={() => void loadPaper()}>
                  Load paper book
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Mode {tradingModeLabel} · Paper cash {money(paperCash)} · Paper realized P&L {money(paperPnl)} · Paper open net P&L{" "}
                <span className={tone(paperOpenPnl)}>{money(paperOpenPnl)}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                Live realized P&L {money(livePnl)} · Live open net P&L{" "}
                <span className={tone(liveOpenPnl)}>{money(liveOpenPnl)}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                Gross P&L is the price move only. Charges are Plan A buy and sell costs. Net P&L and realized P&L are after those charges.
              </p>
              {paperNote ? <p className="text-sm">{paperNote}</p> : null}
              <ScanChecks checks={paperChecks} trails={stockTrails} />
              <p className="text-sm font-medium">Paper book</p>
              {paperPositions.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Open symbol</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Avg</TableHead>
                      <TableHead>Last</TableHead>
                      <TableHead>Stop</TableHead>
                      <TableHead>Gross P&L</TableHead>
                      <TableHead>Charges</TableHead>
                      <TableHead>Net P&L</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paperPositions.map((row) => (
                      <TableRow key={row.symbol}>
                        <TableCell>{row.symbol}</TableCell>
                        <TableCell>{row.quantity}</TableCell>
                        <TableCell>{money(row.avg_price)}</TableCell>
                        <TableCell>{money(row.last_price)}</TableCell>
                        <TableCell>{money(row.stop_price)}</TableCell>
                        <TableCell className={tone(row.unrealized_pnl)}>{money(row.unrealized_pnl)}</TableCell>
                        <TableCell>{money(row.charges)}</TableCell>
                        <TableCell className={tone(row.expected_pnl)}>{money(row.expected_pnl)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No open paper positions.</p>
              )}
              {paperFills.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Side</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Price</TableHead>
                      <TableHead>P&L</TableHead>
                      <TableHead>Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paperFills.map((row, index) => (
                      <TableRow key={`${row.symbol}-${row.side}-${index}`}>
                        <TableCell>{row.symbol}</TableCell>
                        <TableCell>{row.side}</TableCell>
                        <TableCell>{row.quantity}</TableCell>
                        <TableCell>{money(row.price)}</TableCell>
                        <TableCell className={tone(row.realized_pnl)}>{money(row.realized_pnl)}</TableCell>
                        <TableCell>{row.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No paper fills stored for this New York date.</p>
              )}
              <p className="text-sm font-medium">Live book</p>
              {livePositions.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Open symbol</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Avg</TableHead>
                      <TableHead>Last</TableHead>
                      <TableHead>Stop</TableHead>
                      <TableHead>Gross P&L</TableHead>
                      <TableHead>Charges</TableHead>
                      <TableHead>Net P&L</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {livePositions.map((row) => (
                      <TableRow key={row.symbol}>
                        <TableCell>{row.symbol}</TableCell>
                        <TableCell>{row.quantity}</TableCell>
                        <TableCell>{money(row.avg_price)}</TableCell>
                        <TableCell>{money(row.last_price)}</TableCell>
                        <TableCell>{money(row.stop_price)}</TableCell>
                        <TableCell className={tone(row.unrealized_pnl)}>{money(row.unrealized_pnl)}</TableCell>
                        <TableCell>{money(row.charges)}</TableCell>
                        <TableCell className={tone(row.expected_pnl)}>{money(row.expected_pnl)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No open live positions.</p>
              )}
              {liveFills.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Side</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Price</TableHead>
                      <TableHead>P&L</TableHead>
                      <TableHead>Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {liveFills.map((row, index) => (
                      <TableRow key={`${row.symbol}-${row.side}-${index}`}>
                        <TableCell>{row.symbol}</TableCell>
                        <TableCell>{row.side}</TableCell>
                        <TableCell>{row.status ?? "—"}</TableCell>
                        <TableCell>{row.quantity}</TableCell>
                        <TableCell>{row.status === "FILLED" ? money(row.price) : "—"}</TableCell>
                        <TableCell className={tone(row.realized_pnl)}>{money(row.realized_pnl)}</TableCell>
                        <TableCell>{row.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No live orders stored for this New York date.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="report" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>EY transaction report</CardTitle>
              <CardDescription>
                Capture stores today’s US and Indian orders, fills, and holdings in Postgres. GIS ID stays blank because INDmoney does not provide EY’s identifier.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void captureReport()} disabled={capturing}>
                  {capturing ? "Capturing…" : "Capture today"}
                </Button>
                <Button variant="outline" onClick={() => void loadReport()}>
                  Load stored report
                </Button>
                <a
                  className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm"
                  href="/api/report?format=csv"
                >
                  Download CSV
                </a>
              </div>
              {reportNote ? <p className="text-sm text-muted-foreground">{reportNote}</p> : null}
              {reportRows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Market</TableHead>
                      <TableHead>Issuer</TableHead>
                      <TableHead>Security code</TableHead>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Side</TableHead>
                      <TableHead>Acquired</TableHead>
                      <TableHead>Disposed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reportRows.map((row, index) => (
                      <TableRow key={`${row.market}-${row.symbol}-${row.side}-${index}`}>
                        <TableCell>{row.market}</TableCell>
                        <TableCell>{row.issuer_name || "—"}</TableCell>
                        <TableCell>{row.security_code || "—"}</TableCell>
                        <TableCell>{row.symbol}</TableCell>
                        <TableCell>{row.side}</TableCell>
                        <TableCell>{row.date_acquired || "—"}</TableCell>
                        <TableCell>{row.disposal_date || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No stored rows yet. Capture today after the token is valid.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

type BookPosition = {
  symbol: string;
  quantity: number;
  avg_price: number;
  stop_price: number | null;
  last_price: number | null;
  unrealized_pnl: number | null;
  charges: number | null;
  expected_pnl: number | null;
};

type BookFillRow = {
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  realized_pnl: number | null;
  reason: string;
  status?: string;
};

function BookTables({
  title,
  positions,
  fills,
  emptyPositions,
  emptyFills,
}: {
  title: string;
  positions: BookPosition[];
  fills: BookFillRow[];
  emptyPositions: string;
  emptyFills: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          Gross P&L is the price move. Charges are Plan A buy and sell costs. Net P&L is gross minus those charges.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {positions.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Open symbol</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Avg</TableHead>
                <TableHead>Last</TableHead>
                <TableHead>Stop</TableHead>
                <TableHead>Gross P&L</TableHead>
                <TableHead>Charges</TableHead>
                <TableHead>Net P&L</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.map((row) => (
                <TableRow key={row.symbol}>
                  <TableCell>{row.symbol}</TableCell>
                  <TableCell>{row.quantity}</TableCell>
                  <TableCell>{money(row.avg_price)}</TableCell>
                  <TableCell>{money(row.last_price)}</TableCell>
                  <TableCell>{money(row.stop_price)}</TableCell>
                  <TableCell className={tone(row.unrealized_pnl)}>{money(row.unrealized_pnl)}</TableCell>
                  <TableCell>{money(row.charges)}</TableCell>
                  <TableCell className={tone(row.expected_pnl)}>{money(row.expected_pnl)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">{emptyPositions}</p>
        )}
        {fills.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead>Side</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>P&L</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fills.map((row, index) => (
                <TableRow key={`${row.symbol}-${row.side}-${index}`}>
                  <TableCell>{row.symbol}</TableCell>
                  <TableCell>{row.side}</TableCell>
                  <TableCell>{row.quantity}</TableCell>
                  <TableCell>{row.status && row.status !== "FILLED" ? "—" : money(row.price)}</TableCell>
                  <TableCell className={tone(row.realized_pnl)}>{money(row.realized_pnl)}</TableCell>
                  <TableCell>{row.reason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">{emptyFills}</p>
        )}
      </CardContent>
    </Card>
  );
}

function OpenBook({
  paperPositions,
  livePositions,
  paperFills,
  liveFills,
  paperPnl,
  paperOpenPnl,
  livePnl,
  liveOpenPnl,
}: {
  paperPositions: BookPosition[];
  livePositions: BookPosition[];
  paperFills: BookFillRow[];
  liveFills: BookFillRow[];
  paperPnl: number | null;
  paperOpenPnl: number | null;
  livePnl: number | null;
  liveOpenPnl: number | null;
}) {
  return (
    <section className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Paper realized P&L" value={money(paperPnl)} className={tone(paperPnl)} />
        <Stat label="Paper net P&L if sold now" value={money(paperOpenPnl)} className={tone(paperOpenPnl)} />
        <Stat label="Live realized P&L" value={money(livePnl)} className={tone(livePnl)} />
        <Stat label="Live net P&L if sold now" value={money(liveOpenPnl)} className={tone(liveOpenPnl)} />
      </div>
      <BookTables
        title="Paper book"
        positions={paperPositions}
        fills={paperFills}
        emptyPositions="No open paper positions."
        emptyFills="No paper fills stored for this New York date."
      />
      <BookTables
        title="Live book"
        positions={livePositions}
        fills={liveFills}
        emptyPositions="No open live positions."
        emptyFills="No live orders stored for this New York date."
      />
    </section>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className={className}>{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function VariableRow({
  name,
  hint,
  set,
}: {
  name: string;
  hint: string;
  set: boolean | undefined;
}) {
  return (
    <TableRow>
      <TableCell className="font-medium">{name}</TableCell>
      <TableCell className="text-muted-foreground">{hint}</TableCell>
      <TableCell>
        <Badge variant={set ? "default" : "secondary"}>{set ? "Set" : "Missing"}</Badge>
      </TableCell>
    </TableRow>
  );
}

function Capacity({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}
