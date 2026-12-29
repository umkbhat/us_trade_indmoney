create table if not exists ledger_orders (
  market text not null,
  order_id text not null,
  symbol text,
  security_id text,
  isin text,
  issuer_name text,
  issue_name text,
  security_code text,
  side text,
  status text,
  quantity numeric,
  filled_quantity numeric,
  avg_price numeric,
  created_at timestamptz,
  executed_at timestamptz,
  captured_at timestamptz not null default now(),
  primary key (market, order_id)
);

create table if not exists ledger_fills (
  market text not null,
  fill_id text not null,
  order_id text,
  symbol text,
  security_id text,
  isin text,
  issuer_name text,
  issue_name text,
  security_code text,
  side text,
  quantity numeric,
  price numeric,
  trade_at timestamptz,
  captured_at timestamptz not null default now(),
  primary key (market, fill_id)
);

create table if not exists ledger_holdings (
  market text not null,
  security_id text not null,
  symbol text,
  isin text,
  issuer_name text,
  issue_name text,
  security_code text,
  quantity numeric,
  avg_price numeric,
  as_of timestamptz not null default now(),
  primary key (market, security_id)
);

create table if not exists report_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  us_orders integer not null default 0,
  in_orders integer not null default 0,
  fills integer not null default 0,
  holdings integer not null default 0,
  note text
);
