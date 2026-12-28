create table if not exists indmoney_session (
  id integer primary key default 1,
  access_token text not null,
  expires_at bigint,
  updated_at timestamptz not null default now(),
  constraint indmoney_session_one_row check (id = 1)
);
