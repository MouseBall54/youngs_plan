# Young's Plan

Smartphone-first personal asset manager with separated PostgreSQL storage, backend calculations, ticker price refresh, and responsive charts.

## Structure

- `db/schema.sql` - PostgreSQL tables for accounts, assets, and valuation history.
- `backend/` - Express API, valuation logic, CRUD routes, and ticker refresh.
- `frontend/` - Vite React mobile-first UI with bottom tabs and charts.

## Setup

```bash
npm install
npm run db:create
npm run db:schema
npm run dev
```

The backend defaults to `http://localhost:4000`; the frontend defaults to `http://localhost:5173`.
With `VITE_API_BASE=auto`, the frontend calls the API on its own port and Vite passes it on to the backend. One port is enough for `localhost` on the PC, `http://192.168.0.4:5173` from a phone on the same network, or a port forwarded by VS Code.

`npm run dev` first stops stale dev processes from this repository on ports `4000`, `5173`, and old fallback `5174`. Vite also uses a strict `5173` port so the phone URL stays stable.

## Database Setup

The app uses a dedicated PostgreSQL database named `youngs_plan`. The root `.env` should point at that database:

```dotenv
DATABASE_URL=postgresql:///youngs_plan?host=/var/run/postgresql
PORT=4000
VITE_API_BASE=auto
```

Create the database and apply the schema:

```bash
cp .env.example .env
npm run db:create
npm run db:schema
```

`npm run db:create` uses `createdb` and the database name from `DATABASE_URL`. `npm run db:schema` reads `DATABASE_URL` from the root `.env` file and applies `db/schema.sql`.

If `npm run db:create` fails with `permission denied to create database`, the current PostgreSQL role does not have `CREATEDB`. Ask an administrator to create the app database:

```bash
sudo -u postgres createdb -O young youngs_plan
```

Then run:

```bash
npm run db:schema
```

For password-based TCP access, use this form instead:

```bash
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/DB_NAME
```

Do not use the existing `MacroX` database as the default for this app. Any old `asset_accounts` or `asset_items` tables in `MacroX` are legacy test data and are not part of the app setup.

## Weekly Themes

`npm run report:weekly` has Claude Code read the web and stores market themes and five stocks in `theme_reports`. It sends no asset data, allows only web search and page reading, and skips a week that already has a report. It needs a logged-in `claude` command and uses that plan's allowance.

To run it every Monday at 07:00, or at the next login when the computer was off:

```bash
npm run db:schema
mkdir -p ~/.config/systemd/user && cp scripts/systemd/* ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now youngs-plan-report.timer
journalctl --user -u youngs-plan-report   # what happened last time
```

The service expects this repository at `~/Git/youngs_plan`.

## Core Workflow

1. Add accounts such as brokerage, bank, real estate, or bond accounts.
2. Register assets by type: stock, real estate, cash, or bond.
3. For stocks, enter average cost, quantity, currency, and KRW exchange rate for USD holdings.
4. For stocks, enter a company name and choose `국내` or `미국`; the form searches matching tickers such as `005930.KS` or `AAPL`.
5. For US assets, USD is the default display currency. The form auto-fills the purchase-date USD/KRW rate and current USD/KRW rate; the price refresh button updates the current rate with the latest quote.
6. Optionally enter a ticker manually. The price refresh button uses Yahoo Finance first and Stooq as a fallback for supported symbols; unsupported symbols keep the manual price and show an error on the asset.
7. Use `매수일` for the purchase date. Turn on `매도 제한` only when the asset cannot be sold immediately, then set the sale-available date.
8. Choose a target date and range to see total value, cash-convertible value, locked value, profit/loss, allocation, pie chart, and liquidity projection charts.

## Editing Data

Use the bottom tabs:

- `요약` - total and its trend by day or month, for everything or one asset type picked in the list below it, causes of change, allocation, cash availability, and gains; each opens its details.
- `자산` - `종목별` lists holdings, with a chart of value against cost, and edits or deletes them; `계좌별` does the same for accounts. Deleting an account also deletes connected assets.
- `거래 등록` - records a buy, sale, dividend or cash movement, from any tab.
- `거래` - every trade (`기록`), totals by month (`월별`), realized gains (`실현손익`), and capital gains tax on US stocks by person, the first word of the account name, with what selling at a loss would save (`세금`).
- `전망` - future value and cash availability from expected income, unlock dates and maturities.
- `인사이트` - `주간 테마`: market themes and five stocks written every Monday, older weeks folded in a list of ten a page (see Weekly Themes; each stock opens a three-year chart with market cap, PER, expected PER and the reasons). `일정`: issue days from January 2026 to December 2027 (rate decisions, US data, market shocks, closures, own trades and maturities). `결산`: the year 2026 in cards.

After schema changes, always run:

```bash
npm run db:schema
```
