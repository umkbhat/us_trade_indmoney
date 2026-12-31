import { sql } from "@/lib/db";

export type QuoteSnapshot = {
  security_id: string;
  symbol: string;
  live_price: number | null;
  day_open: number | null;
  day_high: number | null;
  day_low: number | null;
  prev_close: number | null;
  bid_price: number | null;
  ask_price: number | null;
  volume: number | null;
  session: string;
};

export type CandleBar = {
  security_id: string;
  symbol: string;
  bar_start: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  samples: number;
};

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function newYorkDate(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

export function newYorkMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

/** Minutes since midnight New York; default 15:30 — no new opening-range entries after this. */
export function entryCutoffNewYorkMinutes(): number {
  const raw = process.env.ENTRY_CUTOFF?.trim();
  if (raw && /^\d+$/.test(raw)) return Number(raw);
  return 15 * 60 + 30;
}

type NewYorkParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function newYorkParts(at: Date): NewYorkParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const num = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: num("year"),
    month: num("month"),
    day: num("day"),
    hour: num("hour"),
    minute: num("minute"),
    second: num("second"),
  };
}

function utcInstantFromNewYork(parts: NewYorkParts): Date {
  const targetDay = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  const targetMinutes = parts.hour * 60 + parts.minute;
  let guess = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  for (let i = 0; i < 4; i++) {
    const actual = newYorkParts(new Date(guess));
    const actualDay = `${actual.year}-${String(actual.month).padStart(2, "0")}-${String(actual.day).padStart(2, "0")}`;
    const actualMinutes = actual.hour * 60 + actual.minute;
    let dayOffset = 0;
    if (actualDay < targetDay) dayOffset = 1;
    else if (actualDay > targetDay) dayOffset = -1;
    const minuteDelta = dayOffset * 24 * 60 + (targetMinutes - actualMinutes);
    guess += minuteDelta * 60_000 + (parts.second - actual.second) * 1000;
  }
  return new Date(guess);
}

/** Floor snapshot time to the start of its 5-minute bucket in America/New_York. */
export function barStartAmericaNewYork(at: Date): Date {
  const ny = newYorkParts(at);
  const flooredMinute = Math.floor(ny.minute / 5) * 5;
  return utcInstantFromNewYork({ ...ny, minute: flooredMinute, second: 0 });
}

export async function storeSnapshots(sessionDate: string, rows: QuoteSnapshot[]): Promise<void> {
  for (const row of rows) {
    await sql(
      `insert into quote_snapshots (
         session_date, security_id, symbol, live_price, day_open, day_high, day_low,
         prev_close, bid_price, ask_price, volume, session
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        sessionDate,
        row.security_id,
        row.symbol,
        row.live_price,
        row.day_open,
        row.day_high,
        row.day_low,
        row.prev_close,
        row.bid_price,
        row.ask_price,
        row.volume,
        row.session,
      ],
    );
  }
}

export async function rebuildBars(sessionDate: string, securityId: string): Promise<CandleBar[]> {
  const snapshots = await sql<{
    symbol: string;
    captured_at: string | Date;
    live_price: string | number | null;
    volume: string | number | null;
  }>(
    `select symbol, captured_at, live_price, volume
     from quote_snapshots
     where session_date = $1 and security_id = $2 and live_price is not null
     order by captured_at`,
    [sessionDate, securityId],
  );

  const groups = new Map<string, { symbol: string; prices: number[]; volumes: number[] }>();
  for (const row of snapshots) {
    const price = num(row.live_price);
    if (price == null) continue;
    const start = barStartAmericaNewYork(new Date(row.captured_at)).toISOString();
    const group = groups.get(start) ?? { symbol: row.symbol, prices: [], volumes: [] };
    group.prices.push(price);
    const volume = num(row.volume);
    if (volume != null) group.volumes.push(volume);
    groups.set(start, group);
  }

  const bars: CandleBar[] = [];
  let previousVolume: number | null = null;
  for (const [start, group] of groups) {
    const firstVolume = group.volumes[0] ?? null;
    const lastVolume = group.volumes.at(-1) ?? null;
    const measured =
      lastVolume == null
        ? null
        : previousVolume == null
          ? firstVolume == null
            ? null
            : Math.max(0, lastVolume - firstVolume)
          : Math.max(0, lastVolume - previousVolume);
    const barVolume = measured == null || measured === 0 ? null : measured;
    if (lastVolume != null) previousVolume = lastVolume;
    const bar: CandleBar = {
      security_id: securityId,
      symbol: group.symbol,
      bar_start: start,
      open: group.prices[0],
      high: Math.max(...group.prices),
      low: Math.min(...group.prices),
      close: group.prices[group.prices.length - 1],
      volume: barVolume,
      samples: group.prices.length,
    };
    bars.push(bar);
    await sql(
      `insert into candle_bars (
         session_date, security_id, symbol, bar_start, open, high, low, close, volume, samples
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (session_date, security_id, bar_start) do update set
         open = excluded.open,
         high = excluded.high,
         low = excluded.low,
         close = excluded.close,
         volume = excluded.volume,
         samples = excluded.samples`,
      [
        sessionDate,
        securityId,
        bar.symbol,
        bar.bar_start,
        bar.open,
        bar.high,
        bar.low,
        bar.close,
        bar.volume,
        bar.samples,
      ],
    );
  }
  return bars;
}

export async function readBars(sessionDate: string, symbol?: string): Promise<CandleBar[]> {
  const rows = symbol
    ? await sql<CandleBar>(
        `select security_id, symbol, bar_start, open, high, low, close, volume, samples
         from candle_bars where session_date = $1 and symbol = $2
         order by bar_start`,
        [sessionDate, symbol],
      )
    : await sql<CandleBar>(
        `select security_id, symbol, bar_start, open, high, low, close, volume, samples
         from candle_bars where session_date = $1
         order by symbol, bar_start`,
        [sessionDate],
      );
  return rows.map((row) => ({
    ...row,
    bar_start: new Date(row.bar_start).toISOString(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: row.volume == null ? null : Number(row.volume),
    samples: Number(row.samples),
  }));
}
