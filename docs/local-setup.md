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
npm run dev -- -H 127.0.0.1 -p 43127
```

Open `http://127.0.0.1:43127`.

## Environment file

Create `.env` in the project root. Next.js loads it automatically. The migrate script loads it too. Do not commit this file, and do not prefix any name with `NEXT_PUBLIC_`.

```bash
IND_MONEY_ACCESS_TOKEN=
IND_MONEY_CLIENT_ID=
IND_MONEY_MPIN=
IND_MONEY_TOTP_SECRET=
DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/us_trading
LIVE_TRADING=
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `IND_MONEY_ACCESS_TOKEN` | Yes, for live data | Current INDmoney access token. It expires at 07:00 IST. |
| `IND_MONEY_CLIENT_ID` | For daily token refresh | Client ID shown on the Access Tokens page after TOTP setup. Sent as `x-api-key`. |
| `IND_MONEY_MPIN` | For daily token refresh | INDmoney account MPIN. |
| `IND_MONEY_TOTP_SECRET` | For daily token refresh | Authenticator setup key, not the 6-digit code. |
| `DATABASE_URL` | For local Postgres | Postgres connection string for the `us_trading` database. |
| `LIVE_TRADING` | No | Leave unset. Live order placement stays off. |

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

## What the desk does

- Reads US market status, wallet cash, holdings, and quotes
- Freezes current US holdings: no buy, sell, or rebalance
- Blocks automated trades on `UHG`, `UNH`, `BHGE`, and `BKR`
- Captures the current day’s US and Indian orders, fills, and holdings into the ledger
- Builds an EY CSV with issuer name, issue name, security code, date acquired, and disposal date

GIS ID is left blank. INDmoney does not provide EY’s GIS identifier. Existing holdings have no acquisition date in the portfolio API, so those dates need a one-time broker statement.

## Daily limits

INDmoney order and trade lists cover the current day only. Capture the ledger every day if you need an incremental EY report. A missed day cannot be rebuilt from the list APIs.
