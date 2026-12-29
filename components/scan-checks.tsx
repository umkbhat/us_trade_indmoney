"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type ScanRow = {
  symbol: string;
  last: number | null;
  range_high: number | null;
  range_low: number | null;
  vs_high_pct: number | null;
  spread_pct: number | null;
  or_bars: number;
  status: "ready" | "waiting_retest" | "near_break" | "blocked" | "incomplete";
  reason: string;
  rank: number;
};

export type ScanCheck = {
  id: number;
  ran_at: string;
  mode: string;
  session: string | null;
  note: string;
  rows: ScanRow[];
};

export type StockTrail = {
  symbol: string;
  scans: number;
  latest_status: ScanRow["status"];
  best_status: ScanRow["status"];
  latest_vs_high_pct: number | null;
  points: {
    ran_at: string;
    mode: string;
    status: ScanRow["status"];
    rank: number;
    last: number | null;
    vs_high_pct: number | null;
    reason: string;
  }[];
};

function istTime(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "short",
  });
}

function money(value: number | null) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function statusLabel(status: ScanRow["status"]) {
  if (status === "ready") return "Ready";
  if (status === "waiting_retest") return "Waiting retest";
  if (status === "near_break") return "Near break";
  if (status === "blocked") return "Blocked";
  return "Range incomplete";
}

function statusClass(status: ScanRow["status"]) {
  if (status === "ready") return "bg-emerald-500/15 text-emerald-300";
  if (status === "waiting_retest") return "bg-amber-500/15 text-amber-300";
  if (status === "near_break") return "bg-sky-500/15 text-sky-300";
  if (status === "blocked") return "bg-rose-500/15 text-rose-300";
  return "bg-muted text-muted-foreground";
}

function closenessWidth(row: ScanRow) {
  if (row.status === "ready") return 100;
  if (row.status === "waiting_retest") return 82;
  if (row.vs_high_pct == null) return 8;
  const distance = Math.min(3, Math.abs(row.vs_high_pct));
  return Math.max(8, Math.round(100 - distance * 28));
}

function CheckCard({ check, open }: { check: ScanCheck; open: boolean }) {
  const [expanded, setExpanded] = useState(open);
  const ready = check.rows.filter((row) => row.status === "ready").length;
  const waiting = check.rows.filter((row) => row.status === "waiting_retest").length;
  const closest = check.rows[0];

  return (
    <div className="rounded-xl border border-border bg-card/60">
      <button
        type="button"
        className="flex w-full flex-col gap-2 px-4 py-3 text-left sm:flex-row sm:items-center sm:justify-between"
        onClick={() => setExpanded((value) => !value)}
      >
        <div>
          <p className="text-sm font-medium">{istTime(check.ran_at)} IST</p>
          <p className="text-xs text-muted-foreground">
            {check.mode} · {check.session ?? "session unknown"} · {check.rows.length} names ranked
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{ready} ready</Badge>
          <Badge variant="outline">{waiting} waiting retest</Badge>
          {closest ? <Badge variant="secondary">Closest {closest.symbol}</Badge> : null}
        </div>
      </button>
      {expanded ? (
        <div className="space-y-3 border-t border-border px-4 py-3">
          <p className="text-sm text-muted-foreground">{check.note}</p>
          {check.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No candle ranking for this check.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last</TableHead>
                  <TableHead>Range high</TableHead>
                  <TableHead>Vs high</TableHead>
                  <TableHead>Closeness</TableHead>
                  <TableHead>Why</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {check.rows.slice(0, 25).map((row) => (
                  <TableRow key={`${check.id}-${row.symbol}`}>
                    <TableCell>{row.rank}</TableCell>
                    <TableCell className="font-medium">{row.symbol}</TableCell>
                    <TableCell>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(row.status)}`}>
                        {statusLabel(row.status)}
                      </span>
                    </TableCell>
                    <TableCell>{money(row.last)}</TableCell>
                    <TableCell>{money(row.range_high)}</TableCell>
                    <TableCell>
                      {row.vs_high_pct == null ? "—" : `${row.vs_high_pct > 0 ? "+" : ""}${row.vs_high_pct.toFixed(2)}%`}
                    </TableCell>
                    <TableCell className="min-w-28">
                      <div className="h-2 rounded-full bg-muted">
                        <div
                          className="h-2 rounded-full bg-sky-400"
                          style={{ width: `${closenessWidth(row)}%` }}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="max-w-xs text-xs text-muted-foreground">{row.reason}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {check.rows.length > 25 ? (
            <p className="text-xs text-muted-foreground">Showing the closest 25 of {check.rows.length} ranked names.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StockHistory({ trails }: { trails: StockTrail[] }) {
  const [selected, setSelected] = useState(trails[0]?.symbol ?? "");
  const active = trails.find((trail) => trail.symbol === selected) ?? trails[0];
  if (!active) {
    return <p className="text-sm text-muted-foreground">No stock history yet.</p>;
  }
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium">Stock history across scans</p>
        <p className="text-xs text-muted-foreground">
          Each stock links to every scan that ranked it. Newest scan is on top.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {trails.slice(0, 20).map((trail) => (
          <button
            key={trail.symbol}
            type="button"
            onClick={() => setSelected(trail.symbol)}
            className={`rounded-full border px-2.5 py-1 text-xs ${
              trail.symbol === active.symbol ? "border-sky-400 bg-sky-500/15 text-sky-200" : "border-border text-muted-foreground"
            }`}
          >
            {trail.symbol}
          </button>
        ))}
      </div>
      <div className="rounded-xl border border-border px-4 py-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{active.symbol}</p>
          <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(active.latest_status)}`}>
            {statusLabel(active.latest_status)}
          </span>
          <Badge variant="outline">{active.scans} scans</Badge>
          <Badge variant="secondary">Best {statusLabel(active.best_status)}</Badge>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Scan time</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Rank</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last</TableHead>
              <TableHead>Vs high</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {active.points.map((point) => (
              <TableRow key={`${active.symbol}-${point.ran_at}`}>
                <TableCell>{istTime(point.ran_at)} IST</TableCell>
                <TableCell>{point.mode}</TableCell>
                <TableCell>{point.rank}</TableCell>
                <TableCell>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(point.status)}`}>
                    {statusLabel(point.status)}
                  </span>
                </TableCell>
                <TableCell>{money(point.last)}</TableCell>
                <TableCell>
                  {point.vs_high_pct == null ? "—" : `${point.vs_high_pct > 0 ? "+" : ""}${point.vs_high_pct.toFixed(2)}%`}
                </TableCell>
                <TableCell className="max-w-xs text-xs text-muted-foreground">{point.reason}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function ScanChecks({ checks, trails }: { checks: ScanCheck[]; trails: StockTrail[] }) {
  if (checks.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No candle checks stored yet. The next paper or live cycle will add one, newest first.
      </p>
    );
  }
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">Candle checks</p>
            <p className="text-xs text-muted-foreground">Newest check is on top. Each check ranks names by how close they are to a buy.</p>
          </div>
          <Badge variant="outline">{checks.length} stored</Badge>
        </div>
        {checks.map((check, index) => (
          <CheckCard key={check.id} check={check} open={index === 0} />
        ))}
      </div>
      <StockHistory trails={trails} />
    </div>
  );
}
