create table if not exists bot_orders (
  id bigserial primary key,
  session_date date not null,
  symbol text not null,
  security_id text not null,
  side text not null,
  order_id text,
  status text not null,
  amount numeric,
  quantity numeric,
  filled_quantity numeric,
  avg_price numeric,
  stop_price numeric,
  reason text not null,
  created_at timestamptz not null default now()
);
