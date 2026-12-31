# Local setup

This desk runs on your machine with Node.js. Live INDmoney data needs the values in `.env`. Transaction history is stored in Postgres when `DATABASE_URL` is set.

Clone the project from `https://github.com/umkbhat/us_trade_indmoney` into the folder you use for local runs.

## Requirements

- Node.js 20 or later
- npm
- A local Postgres database

## Install and start

```bash
npm install
node scripts/migrate.mjs
npm run dev -- -H 127.0.0.1 -p 45217
```

Open `http://127.0.0.1:45217`. If that port is taken, pass another free port.

## Environment file

Create `.env` in the project root. Next.js loads it automatically. The migrate script loads it too. Do not commit this file, and do not prefix any name with `NEXT_PUBLIC_`.

```bash
IND_MONEY_ACCESS_TOKEN=
IND_MONEY_CLIENT_ID=
IND_MONEY_MPIN=
IND_MONEY_TOTP_SECRET=
DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/us_trading
LIVE_TRADING=
ENTRY_CUTOFF=
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `IND_MONEY_ACCESS_TOKEN` | Yes, for live data | Current INDmoney access token. It expires at 07:00 IST. |
| `IND_MONEY_CLIENT_ID` | For daily token refresh | Client ID shown on the Access Tokens page after TOTP setup. Sent as `x-api-key`. |
| `IND_MONEY_MPIN` | For daily token refresh | INDmoney account MPIN. |
| `IND_MONEY_TOTP_SECRET` | For daily token refresh | Authenticator setup key, not the 6-digit code. |
| `DATABASE_URL` | For local Postgres | Postgres connection string for the `us_trading` database. |
| `LIVE_TRADING` | No | Leave unset. Live order placement stays off. |
| `ENTRY_CUTOFF` | No | Minutes since midnight **New York** after which no new opening-range buys run (default `930` = 3:30pm). Stops and end-of-day flatten are unchanged. |

Fill Client ID, MPIN, and the TOTP secret before the first live read. The access token can start empty. When those three values are set, a failed or expired token makes the desk generate a new one and write `IND_MONEY_ACCESS_TOKEN` back into `.env`. The new token is not printed.

Without a usable access token and without those three refresh values, the desk shows labeled sample data.

## Local Postgres

1. Create the database `us_trading` if it does not already exist.
2. Set `DATABASE_URL` in `.env`.
3. Create the tables:

```bash
node scripts/migrate.mjs
```

`npm run dev` reads `DATABASE_URL`, but it does not create tables. Run the migrate script after the database exists, and again after a new file is added under `migrations/`.

The migrate script uses `DATABASE_URL_UNPOOLED` when that variable is set, otherwise `DATABASE_URL`.

Tables:

- `indmoney_session`: generated access token for the current day
- `ledger_orders`: US and Indian orders captured that day
- `ledger_fills`: completed buys and sells
- `ledger_holdings`: current holdings snapshot
- `report_runs`: each EY report capture
- `quote_snapshots`: each quote poll, including the day open, high, low, previous close, and volume
- `candle_bars`: 5-minute candles built from those snapshots (buckets aligned to **America/New_York**, not UTC)
- `paper_fills` and `paper_positions`: dummy buys, sells, and profit for the New York date
- `paper_cycles`: the note from each paper cycle
- `scan_checks`: each paper or live candle check, newest shown first on the Paper day tab
- `watch_lock`: the top 150 liquid stocks locked for the New York date

## Paper day

`TRADING_MODE=paper` is the default. The top of the dashboard shows the paper book and the live book. The Paper day tab records dummy buys and sells, and it also lists live orders from the same New York date. Open paper and live rows show the latest stored quote, gross P&L, Plan A charges, and net P&L after those charges. A sell row shows realized P&L. Live orders are sent only when `TRADING_MODE=live` and `LIVE_TRADING=1` are both set, then the desk is restarted. Until then every cycle stays on paper.

Keep the desk running, then in another terminal:

```bash
node scripts/paper-session.mjs
```

The script posts a paper cycle every 30 seconds to `http://127.0.0.1:45217`. Set `DESK_URL` if the desk is on another port. The first regular-session cycle quotes tradable US common stocks, drops preferred shares, warrants, and units, keeps names priced at least $5 with day volume at least 500,000, and locks the top 150 by volume for that New York date. Later cycles keep quoting that locked list. It stores quotes and rebuilds 5-minute candles for that whole list. A paper buy still needs the 9:30–9:45 New York opening range, a later close 0.15% to 0.60% above the range high on stronger volume than the opening-range average, and a retest on the **current or previous** completed 5m bar that closes back above the range high. New entries are tried in **scan rank** order (`ready` before `near_break`, and so on), not raw watch-list volume order. At most **one** `opening_range_retest` buy per symbol per New York date, and **no** new buy after a `stop` sell that day. No new buys after **3:30pm New York** unless `ENTRY_CUTOFF` overrides. The stock must also be above the day open, the opening range must be at least 0.20% wide, and the bid-ask spread must be at most 0.50%. A paper sell uses the last price on a stop or in the last 20 minutes before the close. Shorts are not used. Frozen holdings and `UHG`, `UNH`, `BHGE`, and `BKR` are skipped.

Five-minute candles exist only for the time the desk was polling. The day-level open, high, and low from the quote API are stored, and they do not recreate earlier 5-minute bars.

After a paper session looks right, set `TRADING_MODE=live` and `LIVE_TRADING=1` in `.env`, restart the desk, and keep `node scripts/paper-session.mjs` running. The same scan then sends a market buy, and a market sell on a stop or flatten. It sells only a position this desk opened that day. It does not sell frozen holdings. Leave both values unset or set `TRADING_MODE=paper` to stay on dummy fills.

## What the desk does

- Reads US market status, wallet cash, holdings, and quotes
- Freezes current US holdings: no buy, sell, or rebalance
- Blocks automated trades on `UHG`, `UNH`, `BHGE`, and `BKR`
- Captures the current day’s US and Indian orders, fills, and holdings into the ledger
- Builds an EY CSV with issuer name, issue name, security code, date acquired, and disposal date

GIS ID is left blank. INDmoney does not provide EY’s GIS identifier. Existing holdings have no acquisition date in the portfolio API, so those dates need a one-time broker statement.

## Daily limits

INDmoney order and trade lists cover the current day only. Capture the ledger every day if you need an incremental EY report. A missed day cannot be rebuilt from the list APIs.
