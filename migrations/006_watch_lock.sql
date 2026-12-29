create table if not exists watch_lock (
  session_date date not null,
  security_id text not null,
  symbol text not null,
  rank integer not null,
  locked_at timestamptz not null default now(),
  primary key (session_date, security_id)
);
