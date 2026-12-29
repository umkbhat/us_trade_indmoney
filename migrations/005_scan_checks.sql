create table if not exists scan_checks (
  id bigserial primary key,
  session_date date not null,
  ran_at timestamptz not null default now(),
  mode text not null,
  session text,
  note text not null,
  rows jsonb not null
);

create index if not exists scan_checks_day_time
  on scan_checks (session_date, ran_at desc);
