# US Session Desk

Review desk for INDmoney US stocks. It reads market status, wallet cash, and current holdings, then screens tradable US stocks during the session.

Existing US holdings are frozen: the desk can show their price and P&L, and it refuses any buy or sell on those names. `UHG`, `UNH`, `BHGE`, and `BKR` are also blocklisted for an employment restriction, so no automated transaction is allowed on those names. Live order placement is off.

Local setup, including `.env` and Postgres, is in [docs/local-setup.md](docs/local-setup.md). Clone from `https://github.com/umkbhat/us_trade_indmoney`.

## Run locally

```bash
npm install
npm run dev -- -H 127.0.0.1 -p 45217
```

Set these server secrets if you want live account data. Do not put them in source files, and do not prefix them with `NEXT_PUBLIC_`. Without a usable token, the desk shows labeled sample data.

- `IND_MONEY_ACCESS_TOKEN`: current access token
- `IND_MONEY_CLIENT_ID`: Client ID shown after TOTP setup
- `IND_MONEY_MPIN`: account MPIN
- `IND_MONEY_TOTP_SECRET`: authenticator setup key

When Client ID, MPIN, and TOTP secret are set, the desk can generate a new access token after the daily 07:00 IST expiry. On a local run, that new token is written back to `IND_MONEY_ACCESS_TOKEN` in `.env`. The Variables tab shows only whether each secret is set.

The EY report tab captures the current day’s US and Indian orders, fills, and holdings into Postgres and can download a CSV. GIS ID is left blank for lookup in EY GIS. Existing holdings have no acquisition date in the portfolio API.

## What it does not do

- It does not sell or add to current holdings.
- It does not buy or sell `UHG`, `UNH`, `BHGE`, or `BKR`.
- It does not place live orders.
- It does not store the access token, MPIN, or TOTP secret in the repository.
