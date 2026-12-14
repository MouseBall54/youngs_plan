# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Purpose

A personal asset manager for one Korean user, opened mainly on a phone over the home network. It holds everything in one place (Korean and US stocks, dividend stocks, bonds, savings, cash, real estate) and answers:

1. What do I have now, and what changed since the last trading day or over a period?
2. Why did it change: money moved in or out, prices, or the exchange rate?
3. How much can I turn into cash by a given date, and what is locked until when?
4. What will I have later, given expected income, unlock dates and bond maturities?

There is no login or multi-user support, and it does not connect to brokers: trades are typed in, only prices and FX rates are fetched.

## Direction

Inferred from the commit history. Use it to choose between designs.

- **Correct numbers first.** The same date must show the same total everywhere, and edits must never corrupt past trades. Refuse a bad entry with a clear message rather than guess.
- **Explain, don't just display.** Lead with recent change, its cause and things to act on. Remove repeated figures instead of adding tiles.
- **Won and dollars are separate money.** Totals default to KRW; a currency view shows native amounts side by side without converting. Price gain and exchange gain are always distinguishable.
- **Easy daily entry on a phone.** Few fields, one refresh button, errors next to the field that caused them, details folded until tapped.

## Commands

```bash
npm run dev          # backend :4000 (tsx watch) + frontend :5173; first stops this repo's stale dev processes
npm run build
npm run lint         # type check only (tsc --noEmit); there is no ESLint
npm test             # both workspaces
npm run db:schema    # apply db/schema.sql to DATABASE_URL

# one test file / one test (run inside the workspace)
cd backend && npx vitest run tests/valuation.test.ts
cd frontend && npx vitest run src/insights.test.ts -t "part of the test name"
```

`backend/tests/db.test.ts` needs a running PostgreSQL: it creates a temporary `test_*` schema inside the `DATABASE_URL` database. The same database holds the user's real financial data, so never experiment on its normal tables. First-time setup and the `.env` format are in README.md.

Schema changes go in `db/schema.sql`, written so they can be applied repeatedly. Existing data that needs converting gets a dated file in `db/migrations/`; nothing runs those automatically (apply with `psql`).

## Architecture

npm workspaces: Express + `pg` backend (ESM, so relative imports end in `.js`), Vite + React frontend. They share no code: API types are declared in both `backend/src/types.ts` and `frontend/src/types.ts`, so change both.

### Lots and the ledger (`backend/src/db.ts`)

- An `asset_items` row is one **purchase lot**, not a holding. Lots with the same `position_key` (account + ticker, or account + name/type/market/currency) form a position; `aggregatePositions` combines them for display.
- `asset_transactions` is the ledger. `asset_transaction_lots` records which lots a sale used, and `asset_transaction_cash_links` how each transaction moved cash.
- Sales match lots first in, first out (`fifo.ts`). Changing a past trade goes through `unmatchSales` → change → `rematchSales`, which recalculates realized gains. Don't update quantities or gains directly.
- Account cash is itself a `cash` asset. Buys, sales, dividends, maturities and transfers must change it through the cash helpers, inside the same DB transaction, so past balances can be rebuilt. If cash would go negative, `CashShortageError` becomes a 409 `cash_shortage`; the UI then asks whether to record an outside deposit and retries with `externalDeposit`.

### Valuation (`backend/src/valuation.ts`, `loadValuation` in `server.ts`)

- Headline totals, scoped views and charts all use the one data set from `loadValuation`. Don't add a second way to calculate a total.
- **FX rule:** cost uses `purchaseFxRateToKrw`, frozen at the trade date. Current value uses the `fx_rate_history` rate on or before the viewed date, with the rate stored on the asset only as a fallback when there is no history.
- From today on, assets use their current price, quantity and cash; earlier dates are rebuilt from price, FX, quantity and cash history.
- "Today" is the Korean calendar date (`koreanDateString`), and dates are `YYYY-MM-DD` strings throughout.
- Results are cached in memory and in `dashboard_snapshots`. Any route that writes data affecting valuation must call `dataChanged()`.

### Prices (`backend/src/price.ts`)

Yahoo Finance first, Stooq as fallback. A refresh also fills gaps in price and FX history. A failed ticker keeps its old price and stores the error on the asset without stopping the others.

### Frontend (`frontend/src`)

- `App.tsx` owns the state, data loading and handlers for the five tabs, one question each: 요약 (what do I have, why did it change), 자산 (what is held where: 종목별, 계좌별), 거래 (what was done and earned: 기록, 월별, 실현손익, 세금), 전망 (what comes later), 인사이트 (the market: 주간 테마, 일정, 결산). `route.ts` lists the tabs and their views and keeps the open one in the address hash.
- Every dialog goes through `AppDialog`, which fills a phone's screen for forms and closes on browser back. Date, type and currency controls show only on the views they affect.
- Opening a date shows the localStorage copy first, then the server snapshot, and only builds a fresh dashboard when no valid snapshot exists. If the dashboard shape changes, update the checks in `storage.ts` so old copies are rejected.
- Calculations live in plain `.ts` modules with tests beside them (`insights`, `currencySummary`, `simulationModel`, `assetPayload`, ...); `.tsx` files render. The simulation projection runs entirely in the frontend; the backend only stores expected incomes.
- A **scope** (`assetScopes` in `format.ts`) limits the overview, assets and trades tabs to some asset types. An empty list means everything. Scoped totals and history come from `/api/scope`.

### UI rules

- UI text and user-facing error messages (including the backend's) are in Korean.
- Use Astryx (`@astryxdesign/core`) components and the tokens in `app.css`.
- Red means profit and blue means loss, as is usual in Korea. Never use either for buttons, categories or errors.
- Controls are at least 44px tall.

## Private data

`data/` (gitignored) holds the user's real brokerage statements. Don't commit them or copy their contents into tests, docs or commits.
