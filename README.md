# US Session Desk

Review desk for INDmoney US stocks. It reads market status, wallet cash, and current holdings, then screens tradable US stocks during the session.

Existing US holdings are frozen: the desk can show their price and P&L, and it refuses any buy or sell on those names. `UHG`, `UNH`, `BHGE`, and `BKR` are also blocklisted for an employment restriction, so no automated transaction is allowed on those names. Live order placement is off.

## Run locally

```bash
npm install
npm run dev -- -H 127.0.0.1 -p 43127
```

Set `IND_MONEY_ACCESS_TOKEN` in the server environment if you want live account data. Do not put the token in source files, and do not prefix it with `NEXT_PUBLIC_`. Without the token, the desk shows labeled sample data.

## What it does not do

- It does not sell or add to current holdings.
- It does not buy or sell `UHG`, `UNH`, `BHGE`, or `BKR`.
- It does not place live orders.
- It does not store the access token in the repository.
