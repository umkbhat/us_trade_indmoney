create table if not exists quote_snapshots (
  id bigserial primary key,
  session_date date not null,
  security_id text not null,
  symbol text not null,
  captured_at timestamptz not null default now(),
  live_price numeric,
  day_open numeric,
  day_high numeric,
  day_low numeric,
  prev_close numeric,
  bid_price numeric,
  ask_price numeric,
  volume numeric,
  session text
);

create index if not exists quote_snapshots_day_symbol
  on quote_snapshots (session_date, security_id, captured_at);

create table if not exists candle_bars (
  session_date date not null,
  security_id text not null,
  symbol text not null,
  bar_start timestamptz not null,
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  volume numeric,
  samples integer not null,
  primary key (session_date, security_id, bar_start)
);

create table if not exists paper_fills (
  id bigserial primary key,
  session_date date not null,
  symbol text not null,
  security_id text not null,
  side text not null,
  quantity numeric not null,
  price numeric not null,
  amount numeric not null,
  fees numeric not null default 0,
  realized_pnl numeric,
  reason text not null,
  filled_at timestamptz not null default now()
);

create table if not exists paper_positions (
  session_date date not null,
  symbol text not null,
  security_id text not null,
  quantity numeric not null,
  avg_price numeric not null,
  stop_price numeric,
  opened_at timestamptz not null default now(),
  primary key (session_date, symbol)
);

create table if not exists paper_cycles (
  id bigserial primary key,
  session_date date not null,
  ran_at timestamptz not null default now(),
  session text,
  note text not null
);
