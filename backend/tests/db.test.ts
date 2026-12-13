import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { koreanDateString } from "../src/date.js";
import { buildProjectionHistory, summarizeByDate } from "../src/valuation.js";

let db: typeof import("../src/db.js");
let databaseUrl: string;
let schemaName: string;

beforeAll(async () => {
  const baseUrl = loadDatabaseUrl();
  schemaName = `test_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  databaseUrl = withSearchPath(baseUrl, schemaName);

  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schemaName}`);
  await admin.end();

  const schemaClient = new pg.Client({ connectionString: databaseUrl });
  await schemaClient.connect();
  await schemaClient.query(readSchemaSql());
  await schemaClient.end();

  process.env.DATABASE_URL = databaseUrl;
  db = await import("../src/db.js");
});

beforeEach(async () => {
  await db.pool.query(
     `TRUNCATE
       dashboard_snapshots,
       simulation_incomes,
       asset_transaction_cash_links,
       asset_transaction_lots,
       asset_transactions,
       fx_rate_history,
       asset_price_history,
       asset_value_history,
       asset_items,
       asset_accounts
     RESTART IDENTITY CASCADE`
  );
});

afterAll(async () => {
  await db?.pool.end();
  if (!schemaName) return;

  const admin = new pg.Client({ connectionString: loadDatabaseUrl() });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
  await admin.end();
});

describe("stock prices", () => {
  it("lists the daily closes of one ticker, oldest first", async () => {
    const price = (ticker: string, priceDate: string, closePrice: number) =>
      db.upsertAssetPriceHistory({ market: "us", ticker, priceDate, closePrice, currency: "USD", source: "yahoo" });
    await price("GOOG", "2026-01-06", 2);
    await price("GOOG", "2026-01-05", 1);
    await price("GOOGL", "2026-01-05", 9);
    expect(await db.listTickerPrices("goog")).toEqual([
      { date: "2026-01-05", price: 1, currency: "USD" },
      { date: "2026-01-06", price: 2, currency: "USD" }
    ]);
  });
});

describe("asset transactions", () => {
  it("creates and updates account liquidity restrictions", async () => {
    const account = await db.createAccount({
      name: "ISA",
      institution: "Brokerage",
      iconKey: "brokerage",
      liquidityRestricted: true,
      liquidityUnlockDate: "2028-12-31",
      liquidityRestrictionReason: "ISA"
    });

    expect(account.iconKey).toBe("brokerage");
    expect(account.liquidityRestricted).toBe(true);
    expect(account.liquidityUnlockDate).toBe("2028-12-31");
    expect(account.liquidityRestrictionReason).toBe("ISA");

    const updated = await db.updateAccount(account.id, {
      name: "ISA",
      institution: "Brokerage",
      iconKey: "pension",
      liquidityRestricted: false,
      liquidityUnlockDate: "2028-12-31",
      liquidityRestrictionReason: "ISA"
    });

    expect(updated?.iconKey).toBe("pension");
    expect(updated?.liquidityRestricted).toBe(false);
    expect(updated?.liquidityUnlockDate).toBeNull();
    expect(updated?.liquidityRestrictionReason).toBeNull();
  });

  it("sets editable KRW and USD cash balances for accounts", async () => {
    const account = await db.createAccount({
      name: "Brokerage",
      cashKrw: 1_000,
      cashUsd: 25,
      cashUsdFxRateToKrw: 1300
    });

    expect(await cashRows()).toEqual([
      expect.objectContaining({ accountId: account.id, market: "domestic", currency: "KRW", currentValue: 1_000 }),
      expect.objectContaining({ accountId: account.id, market: "us", currency: "USD", currentValue: 25 })
    ]);

    await db.updateAccount(account.id, {
      name: "Brokerage",
      cashKrw: 200,
      cashUsd: 10,
      cashUsdFxRateToKrw: 1300
    });

    const targetDate = koreanDateString();
    const summary = summarizeByDate(await db.listAssets(), targetDate);

    expect(await cashRows()).toEqual([
      expect.objectContaining({ accountId: account.id, currency: "KRW", currentValue: 200 }),
      expect.objectContaining({ accountId: account.id, currency: "USD", currentValue: 10 })
    ]);
    expect(summary.totalValueKrw).toBe(13_200);
  });

  it("keeps the original buy transaction when an update fails", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { name: "Original", ticker: "AAA" }));

    await expect(
      db.updateTransaction(buy.id, buyInput("missing-account", { name: "Replacement", ticker: "BBB" }))
    ).rejects.toThrow();

    const transactions = await db.listTransactions();
    const assets = await db.listAssets();
    expect(transactions.map((transaction) => transaction.id)).toContain(buy.id);
    expect(assets).toHaveLength(1);
    expect(assets[0].name).toBe("Original");
  });

  it("keeps the original sell transaction and sold quantity when an update fails", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { quantity: 10, price: 100, ticker: "AAA" }));
    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: buy.positionKey,
      quantity: 3,
      price: 150,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    await expect(
      db.updateTransaction(sell.id, {
        transactionType: "sell",
        positionKey: buy.positionKey,
        quantity: 99,
        price: 150,
        currency: "KRW",
        fxRateToKrw: 1,
        transactionDate: "2026-01-10"
      })
    ).rejects.toThrow("보유 수량보다 많이 매도할 수 없습니다.");

    const transactions = await db.listTransactions();
    const [{ quantity }] = (
      await db.pool.query<{ quantity: number }>("SELECT quantity::float AS quantity FROM asset_items WHERE id = $1", [buy.assetId])
    ).rows;
    expect(transactions.map((transaction) => transaction.id)).toContain(sell.id);
    expect(quantity).toBe(7);
  });

  it("keeps the original dividend transaction when an update fails", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
    const dividend = await db.createTransaction({
      transactionType: "dividend",
      positionKey: buy.positionKey,
      amount: 10,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    await expect(
      db.updateTransaction(dividend.id, {
        transactionType: "dividend",
        positionKey: buy.positionKey,
        amount: 0,
        currency: "KRW",
        fxRateToKrw: 1,
        transactionDate: "2026-01-10"
      })
    ).rejects.toThrow("배당금은 0보다 커야 합니다.");

    const transactions = await db.listTransactions();
    expect(transactions.map((transaction) => transaction.id)).toContain(dividend.id);
    expect(await db.transactionTotalsUntil("2026-01-10")).toMatchObject({ dividendIncomeKrw: 10 });
  });

  it("keeps transaction ids when updates succeed", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { name: "Original", ticker: "AAA", quantity: 10 }));
    const updatedBuy = await db.updateTransaction(
      buy.id,
      buyInput(account.id, { name: "Updated", ticker: "BBB", quantity: 12, price: 150 })
    );

    expect(updatedBuy?.id).toBe(buy.id);
    expect(updatedBuy?.assetName).toBe("Updated");

    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: updatedBuy?.positionKey ?? "",
      quantity: 3,
      price: 200,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });
    const updatedSell = await db.updateTransaction(sell.id, {
      transactionType: "sell",
      positionKey: updatedBuy?.positionKey ?? "",
      quantity: 4,
      price: 200,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    const transactions = await db.listTransactions();
    const [{ quantity }] = (
      await db.pool.query<{ quantity: number }>("SELECT quantity::float AS quantity FROM asset_items WHERE id = $1", [updatedBuy?.assetId])
    ).rows;
    expect(updatedSell?.id).toBe(sell.id);
    expect(transactions.map((transaction) => transaction.id)).toEqual(expect.arrayContaining([buy.id, sell.id]));
    expect(quantity).toBe(8);
  });

  it("uses FIFO lots for sell gains and restores partial sells on delete", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const firstBuy = await db.createTransaction(buyInput(account.id, { quantity: 10, price: 100, ticker: "AAA" }));
    await db.createTransaction(buyInput(account.id, { quantity: 10, price: 200, ticker: "AAA", transactionDate: "2026-01-02" }));

    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: firstBuy.positionKey,
      quantity: 15,
      price: 300,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    const lots = (
      await db.pool.query<{ quantity: number; realizedGainKrw: number }>(
        `SELECT l.quantity::float AS quantity, l.realized_gain_krw::float AS "realizedGainKrw"
         FROM asset_transaction_lots l
         JOIN asset_items a ON a.id = l.asset_id
         WHERE l.transaction_id = $1
         ORDER BY a.valuation_date ASC`,
        [sell.id]
      )
    ).rows;
    expect(sell.realizedGainKrw).toBe(2_500);
    expect(lots).toEqual([
      { quantity: 10, realizedGainKrw: 2_000 },
      { quantity: 5, realizedGainKrw: 500 }
    ]);

    await db.deleteTransaction(sell.id);
    const restored = (
      await db.pool.query<{ quantity: number }>("SELECT quantity::float AS quantity FROM asset_items WHERE type <> 'cash' ORDER BY valuation_date ASC")
    ).rows;
    expect(restored.map((asset) => asset.quantity)).toEqual([10, 10]);
  });

  it("rejects sells dated before the shares were bought", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = (transactionDate: string) =>
      db.createTransaction({
        transactionType: "buy",
        accountId: account.id,
        type: "stock",
        name: "Backdated",
        market: "domestic",
        ticker: "000001.KS",
        currency: "KRW",
        quantity: 10,
        price: 100,
        transactionDate,
        externalDeposit: true
      });
    const first = await buy("2026-01-10");
    await buy("2026-03-10");
    const sell = (transactionDate: string, quantity: number) =>
      db.createTransaction({
        transactionType: "sell",
        positionKey: first.positionKey,
        quantity,
        price: 120,
        currency: "KRW",
        transactionDate
      });

    await expect(sell("2026-01-09", 1)).rejects.toThrow("매도일");
    await expect(sell("2026-02-01", 11)).rejects.toThrow("매도일");
    await expect(sell("2026-03-10", 21)).rejects.toThrow("보유 수량보다");
    expect((await sell("2026-02-01", 10)).lots).toHaveLength(1);
    expect((await sell("2026-03-10", 10)).quantity).toBe(10);
  });

  it("rejects buys and asset edits with a missing quantity or price", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const base = {
      transactionType: "buy" as const,
      accountId: account.id,
      name: "Incomplete",
      market: "domestic",
      currency: "KRW",
      transactionDate: "2026-01-10",
      externalDeposit: true
    };
    await expect(db.createTransaction({ ...base, type: "stock", quantity: null, price: 100 })).rejects.toThrow("수량과 단가");
    await expect(db.createTransaction({ ...base, type: "stock", quantity: 1, price: null })).rejects.toThrow("수량과 단가");
    await expect(db.createTransaction({ ...base, type: "stock", currentValue: 100 })).rejects.toThrow("수량과 단가");
    await expect(db.createTransaction({ ...base, type: "real_estate" })).rejects.toThrow("평가액");
    await db.createTransaction({ ...base, type: "real_estate", currentValue: 1_000 });

    await db.createTransaction({ ...base, type: "stock", quantity: 1, price: 100 });
    const asset = (await db.listAssets()).find((item) => item.type === "stock")!;
    await expect(db.updateAsset({ ...asset, quantity: null })).rejects.toThrow("수량과 단가");
  });

  it("adds sell proceeds to same-account cash and reverses them on delete", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { quantity: 10, price: 100, ticker: "AAA" }));

    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: buy.positionKey,
      quantity: 4,
      price: 150,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    const cashAfterSell = await cashRows();
    expect(cashAfterSell).toEqual([
      expect.objectContaining({
        accountId: account.id,
        name: "현금",
        currency: "KRW",
        currentValue: 600
      })
    ]);

    await db.deleteTransaction(sell.id);

    const cashAfterDelete = await cashRows();
    expect(cashAfterDelete).toEqual([
      expect.objectContaining({
        currentValue: 0
      })
    ]);
  });

  it("adds sell proceeds to existing cash only in the sold asset account", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const otherAccount = await db.createAccount({ name: "Other Brokerage" });
    const otherCash = await db.createAsset(assetInput(otherAccount.id, { name: "현금", currentValue: 500 }));
    const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 1_100 }));
    const buy = await db.createTransaction(buyInput(account.id, { quantity: 10, price: 100, ticker: "AAA" }));

    await db.createTransaction({
      transactionType: "sell",
      positionKey: buy.positionKey,
      quantity: 4,
      price: 150,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    expect(await cashValue(cash.id)).toBe(700);
    expect(await cashValue(otherCash.id)).toBe(500);
  });

  it("deducts same-account cash for buys without going negative and restores the deducted amount on delete", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const otherAccount = await db.createAccount({ name: "Other Brokerage" });
    const otherCash = await db.createAsset(assetInput(otherAccount.id, { name: "현금", currentValue: 500 }));
    const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 1_000 }));

    const buy = await db.createTransaction(buyInput(account.id, { quantity: 15, price: 100, ticker: "AAA" }));

    expect(await cashValue(cash.id)).toBe(0);
    expect(await cashValue(otherCash.id)).toBe(500);
    const links = (
      await db.pool.query<{ assetId: string; amount: number }>(
        `SELECT asset_id AS "assetId", amount::float AS amount
         FROM asset_transaction_cash_links
         WHERE transaction_id = $1`,
        [buy.id]
      )
    ).rows;
    expect(links).toEqual([{ assetId: cash.id, amount: 1_500 }]);

    await db.deleteTransaction(buy.id);

    expect(await cashValue(cash.id)).toBe(1_000);
  });

  it("deducts USD cash for US buys without touching KRW cash or going negative", async () => {
    const account = await db.createAccount({ name: "US Brokerage" });
    const krwCash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 1_000 }));
    const usdCash = await db.createAsset(
      assetInput(account.id, {
        name: "현금",
        market: "us",
        currency: "USD",
        currentValue: 250,
        purchaseFxRateToKrw: 1300,
        fxRateToKrw: 1300
      })
    );

    const buy = await db.createTransaction(
      buyInput(account.id, {
        market: "us",
        currency: "KRW",
        quantity: 3,
        price: 100,
        currentValue: 100,
        purchaseFxRateToKrw: 1300,
        fxRateToKrw: 1300,
        ticker: "AAA"
      })
    );

    expect(buy.currency).toBe("USD");
    expect(await cashValue(usdCash.id)).toBe(0);
    expect(await cashValue(krwCash.id)).toBe(1_000);
    const links = (
      await db.pool.query<{ assetId: string; amount: number }>(
        `SELECT asset_id AS "assetId", amount::float AS amount
         FROM asset_transaction_cash_links
         WHERE transaction_id = $1`,
        [buy.id]
      )
    ).rows;
    expect(links).toEqual([{ assetId: usdCash.id, amount: 300 }]);
  });

  it("adds US sell proceeds to USD cash even if the request currency is KRW", async () => {
    const account = await db.createAccount({ name: "US Brokerage" });
    const buy = await db.createTransaction(
      buyInput(account.id, {
        market: "us",
        currency: "USD",
        quantity: 10,
        price: 100,
        currentValue: 100,
        purchaseFxRateToKrw: 1300,
        fxRateToKrw: 1300,
        ticker: "AAA"
      })
    );

    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: buy.positionKey,
      quantity: 2,
      price: 200,
      currency: "KRW",
      fxRateToKrw: 1350,
      transactionDate: "2026-01-10"
    });

    expect(sell.currency).toBe("USD");
    expect(await cashRows()).toEqual([
      expect.objectContaining({
        accountId: account.id,
        market: "us",
        currency: "USD",
        currentValue: 400
      })
    ]);
  });

  it("returns realized sell lot details for currency gain breakdowns", async () => {
    const account = await db.createAccount({ name: "US Brokerage" });
    const firstBuy = await db.createTransaction(
      buyInput(account.id, {
        market: "us",
        currency: "USD",
        quantity: 10,
        price: 100,
        currentValue: 100,
        purchaseFxRateToKrw: 1200,
        fxRateToKrw: 1200,
        ticker: "AAA"
      })
    );
    await db.createTransaction(
      buyInput(account.id, {
        market: "us",
        currency: "USD",
        quantity: 10,
        price: 150,
        currentValue: 150,
        purchaseFxRateToKrw: 1300,
        fxRateToKrw: 1300,
        ticker: "AAA",
        transactionDate: "2026-01-02"
      })
    );

    const sell = await db.createTransaction({
      transactionType: "sell",
      positionKey: firstBuy.positionKey,
      quantity: 15,
      price: 200,
      currency: "USD",
      fxRateToKrw: 1400,
      transactionDate: "2026-01-10"
    });

    expect(sell.realizedGainKrw).toBe(2_025_000);
    expect(sell.lots).toEqual([
      expect.objectContaining({
        quantity: 10,
        averageCost: 100,
        purchaseFxRateToKrw: 1200,
        currency: "USD",
        realizedGainKrw: 1_600_000
      }),
      expect.objectContaining({
        quantity: 5,
        averageCost: 150,
        purchaseFxRateToKrw: 1300,
        currency: "USD",
        realizedGainKrw: 425_000
      })
    ]);

    const listedSell = (await db.listTransactions()).find((transaction) => transaction.id === sell.id);
    expect(listedSell?.lots.map((lot) => ({
      quantity: lot.quantity,
      averageCost: lot.averageCost,
      purchaseFxRateToKrw: lot.purchaseFxRateToKrw,
      realizedGainKrw: lot.realizedGainKrw
    }))).toEqual([
      { quantity: 10, averageCost: 100, purchaseFxRateToKrw: 1200, realizedGainKrw: 1_600_000 },
      { quantity: 5, averageCost: 150, purchaseFxRateToKrw: 1300, realizedGainKrw: 425_000 }
    ]);
  });

  it("calculates dividend income in KRW", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { currency: "USD", fxRateToKrw: 1300, ticker: "AAA" }));

    const dividend = await db.createTransaction({
      transactionType: "dividend",
      positionKey: buy.positionKey,
      amount: 12,
      currency: "USD",
      fxRateToKrw: 1300,
      transactionDate: "2026-01-10"
    });

    expect(dividend.dividendIncomeKrw).toBe(15_600);
    expect(await db.transactionTotalsUntil("2026-01-10")).toMatchObject({ dividendIncomeKrw: 15_600 });
  });

  it("deletes zero-quantity buy transactions without requiring dependent transactions to be removed first", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const zeroBuy = await db.createTransaction(buyInput(account.id, { quantity: 0, price: 100, ticker: "AAA" }));
    await db.pool.query(
      `INSERT INTO asset_transactions (
         id, asset_id, position_key, account_id, transaction_type, transaction_date, amount, currency, fx_rate_to_krw, dividend_income_krw
       )
       VALUES ('dependent-dividend', $1, $2, $3, 'dividend', '2026-01-10', 10, 'KRW', 1, 10)`,
      [zeroBuy.assetId, zeroBuy.positionKey, account.id]
    );

    await expect(db.deleteTransaction(zeroBuy.id)).resolves.toBe(true);

    const rows = await db.listTransactions();
    expect(rows.map((transaction) => transaction.id)).not.toContain(zeroBuy.id);
    expect(rows.map((transaction) => transaction.id)).toContain("dependent-dividend");
  });

  it("does not keep generated initial buys when a real buy transaction exists for the asset", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const realBuy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
    const legacyAsset = await db.createAsset(assetInput(account.id, { name: "Legacy", type: "stock", quantity: 5, averageCost: 200 }));

    await db.pool.query(
      `INSERT INTO asset_transactions (
         id, asset_id, position_key, account_id, transaction_type, transaction_date, quantity, price, amount, currency, fx_rate_to_krw, notes
       )
       VALUES ($1, $2, $3, $4, 'buy', '2026-01-01', 10, 100, 1000, 'KRW', 1, '기존 자산 초기 매수 이력')`,
      [`initial-buy-${realBuy.assetId}`, realBuy.assetId, realBuy.positionKey, account.id]
    );

    await db.pool.query(readSchemaSql());

    const transactions = await db.listTransactions();
    const transactionIds = transactions.map((transaction) => transaction.id);
    expect(transactionIds).toContain(realBuy.id);
    expect(transactionIds).not.toContain(`initial-buy-${realBuy.assetId}`);
    expect(transactionIds).toContain(`initial-buy-${legacyAsset.id}`);
  });

  it("reconstructs quantity history from buy and sell lot events", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { quantity: 10, price: 100, ticker: "AAA" }));
    await db.createTransaction({
      transactionType: "sell",
      positionKey: buy.positionKey,
      quantity: 4,
      price: 120,
      currency: "KRW",
      fxRateToKrw: 1,
      transactionDate: "2026-01-10"
    });

    const rows = await db.listAssetQuantityHistory([buy.assetId ?? ""]);

    expect(rows).toEqual([
      { assetId: buy.assetId, date: "2026-01-01", quantity: 10 },
      { assetId: buy.assetId, date: "2026-01-10", quantity: 6 }
    ]);
  });
});

describe("history and price persistence", () => {
  describe("account cash ledger", () => {
    const usd = { market: "us", currency: "USD", ticker: "AAA" };
    const cashHistory = async (assetId: string) =>
      Object.fromEntries((await db.listCashValueHistory([assetId])).map((row) => [row.date, row.value]));
    const transactionsOf = async (type: string) => (await db.listTransactions()).filter((item) => item.transactionType === type);

    it("keeps past balances when cash changes later", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 1_000 }));
      await db.createTransaction(buyInput(account.id, { quantity: 6, transactionDate: "2026-02-01", ticker: "AAA", externalDeposit: false }));

      expect(await cashHistory(cash.id)).toEqual({ "2026-01-01": 1_000, "2026-02-01": 400 });
      const assets = await db.listAssetsForHistory("2026-12-31");
      const data = {
        quantities: await db.listAssetQuantityHistory(assets.map((asset) => asset.id)),
        cashValues: await db.listCashValueHistory(assets.map((asset) => asset.id))
      };
      const points = buildProjectionHistory(assets, "2026-02-02", 5, {}, {}, data);
      expect(points.map((point) => point.totalValueKrw)).toEqual([1_000, 1_000, 1_000, 1_000, 1_000]);
    });

    it("refuses a buy without enough cash and records an external deposit once confirmed", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 100 }));
      await expect(db.createTransaction(buyInput(account.id, { externalDeposit: false }))).rejects.toMatchObject({
        shortage: 900,
        currency: "KRW"
      });
      expect(await cashValue(cash.id)).toBe(100);
      expect(await db.listTransactions()).toHaveLength(0);

      const buy = await db.createTransaction(buyInput(account.id));
      expect(await cashValue(cash.id)).toBe(0);
      expect((await transactionsOf("deposit")).map((item) => item.amount)).toEqual([900]);

      await db.updateTransaction(buy.id, buyInput(account.id, { quantity: 5 }));
      expect((await transactionsOf("deposit")).map((item) => item.amount)).toEqual([400]);

      await db.deleteTransaction(buy.id);
      expect(await cashValue(cash.id)).toBe(100);
      expect(await transactionsOf("deposit")).toHaveLength(0);
    });

    it("adds a dividend to cash only when asked and takes it back on delete", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
      const [cash] = await cashRows();
      const dividend = {
        transactionType: "dividend" as const,
        positionKey: buy.positionKey,
        amount: 500,
        currency: "KRW",
        fxRateToKrw: 1,
        transactionDate: "2026-02-01"
      };
      const untracked = await db.createTransaction(dividend);
      expect(untracked.affectsCash).toBe(false);
      expect(await cashValue(cash.id)).toBe(0);

      const tracked = await db.createTransaction({ ...dividend, creditCash: true });
      expect(tracked.affectsCash).toBe(true);
      expect(await cashValue(cash.id)).toBe(500);

      await db.updateTransaction(tracked.id, { ...dividend, amount: 700, creditCash: true });
      expect(await cashValue(cash.id)).toBe(700);
      await db.deleteTransaction(tracked.id);
      expect(await cashValue(cash.id)).toBe(0);
    });

    it("moves the exchange gain of spent dollars into realized gain and restores it on delete", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const cash = await db.createAsset(
        assetInput(account.id, { name: "현금", market: "us", currency: "USD", currentValue: 1_000, purchaseFxRateToKrw: 1_300, fxRateToKrw: 1_400 })
      );
      const buy = await db.createTransaction(
        buyInput(account.id, { ...usd, quantity: 12, price: 100, purchaseFxRateToKrw: 1_400, fxRateToKrw: 1_400 })
      );
      expect(buy.realizedGainKrw).toBe(100_000);
      expect((await db.transactionTotalsUntil("2026-12-31")).realizedGainKrw).toBe(100_000);

      await db.deleteTransaction(buy.id);
      const restored = (await db.listAssets()).find((asset) => asset.id === cash.id);
      expect(restored).toMatchObject({ currentValue: 1_000, purchaseFxRateToKrw: 1_300 });
    });

    it("leaves locked deposits alone", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const locked = await db.createAsset(assetInput(account.id, { name: "정기예금", currentValue: 1_000, liquidFrom: "2027-01-01" }));
      const buy = await db.createTransaction(buyInput(account.id, { quantity: 1, ticker: "AAA" }));
      await db.createTransaction({
        transactionType: "sell", positionKey: buy.positionKey, quantity: 1, price: 150, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-02-01"
      });
      const assets = await db.listAssets();
      expect(assets.find((asset) => asset.id === locked.id)).toMatchObject({ currentValue: 1_000, liquidFrom: "2027-01-01" });
      expect(assets.find((asset) => asset.name === "현금")?.currentValue).toBe(150);
    });

    it("does not hide spent sale proceeds when the sale is deleted", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
      const sellInput = {
        transactionType: "sell" as const, positionKey: buy.positionKey, quantity: 10, price: 100, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-02-01"
      };
      const sell = await db.createTransaction(sellInput);
      await db.createTransaction(buyInput(account.id, { ticker: "BBB", transactionDate: "2026-02-02", externalDeposit: false }));

      await expect(db.deleteTransaction(sell.id)).rejects.toMatchObject({ shortage: 1_000 });
      await expect(db.updateTransaction(sell.id, { ...sellInput, price: 90 })).rejects.toMatchObject({ shortage: 100 });
      await db.updateTransaction(sell.id, { ...sellInput, price: 110 });
      expect((await cashRows())[0].currentValue).toBe(100);
      await db.deleteTransaction(sell.id, { externalDeposit: true });
      expect((await cashRows())[0].currentValue).toBe(0);
    });

    it("keeps the buy and cash in step when an asset is edited or deleted", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 1_000 }));
      await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
      const asset = (await db.listAssets()).find((item) => item.type === "stock")!;

      await db.updateAsset({ ...asset, quantity: 5 });
      expect(await cashValue(cash.id)).toBe(500);
      expect((await transactionsOf("buy"))[0]).toMatchObject({ quantity: 5, amount: 500 });
      expect(await db.listAssetQuantityHistory([asset.id])).toEqual([{ assetId: asset.id, date: "2026-01-01", quantity: 5 }]);
      await expect(db.updateAsset({ ...asset, quantity: 20 })).rejects.toMatchObject({ shortage: 1_000 });

      const sell = await db.createTransaction({
        transactionType: "sell", assetId: asset.id, quantity: 1, price: 100, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-02-01"
      });
      await expect(db.updateAsset({ ...asset, quantity: 3 })).rejects.toThrow("매도 이력");
      await expect(db.deleteAsset(asset.id)).rejects.toThrow("매도/배당 이력");
      await db.deleteTransaction(sell.id);

      expect(await db.deleteAsset(asset.id)).toBe(true);
      expect(await cashValue(cash.id)).toBe(1_000);
      expect(await transactionsOf("buy")).toHaveLength(0);
    });

    it("does not ask again about a shortage that was already covered, only about what an edit adds", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const cash = await db.createAsset(assetInput(account.id, { name: "현금", currentValue: 100 }));
      const buy = await db.createTransaction(buyInput(account.id));
      const edit = (overrides: Parameters<typeof buyInput>[1]) => db.updateTransaction(buy.id, buyInput(account.id, { externalDeposit: false, ...overrides }));
      const deposits = async () => (await transactionsOf("deposit")).map((item) => [item.transactionDate, item.amount]);

      // Money that came in later is not taken for the old shortage.
      await db.createCashFlow({ accountId: account.id, kind: "deposit", date: "2026-03-01", currency: "KRW", amount: 50, fxRateToKrw: 1 });
      await edit({ transactionDate: "2026-02-02" });
      expect(await cashValue(cash.id)).toBe(50);
      expect(await deposits()).toEqual(expect.arrayContaining([["2026-02-02", 900], ["2026-03-01", 50]]));

      await expect(edit({ transactionDate: "2026-02-02", quantity: 12 })).rejects.toMatchObject({ shortage: 150 });
      expect(await cashValue(cash.id)).toBe(50);
      await edit({ transactionDate: "2026-02-02", quantity: 12, externalDeposit: true });
      expect(await cashValue(cash.id)).toBe(0);
      expect(await deposits()).toEqual(expect.arrayContaining([["2026-02-02", 1050], ["2026-03-01", 50]]));

      await db.deleteTransaction(buy.id);
      expect(await cashValue(cash.id)).toBe(150);
    });

    it("leaves the shortage of a buy from before deposits were recorded as it is", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const usd = { market: "us" as const, currency: "USD", purchaseFxRateToKrw: 1300, fxRateToKrw: 1300, externalDeposit: false };
      const cash = await db.createAsset(assetInput(account.id, { name: "현금", market: "us", currency: "USD", currentValue: 100, purchaseFxRateToKrw: 1200, fxRateToKrw: 1200 }));
      const buy = await db.createTransaction(buyInput(account.id, { ...usd, externalDeposit: true }));
      await db.pool.query("DELETE FROM asset_transactions WHERE id = $1", [`deposit-${buy.id}`]);
      await db.pool.query("UPDATE asset_transaction_cash_links SET amount = 100 WHERE transaction_id = $1", [buy.id]);
      const linked = async () =>
        (await db.pool.query(`SELECT amount::float AS amount FROM asset_transaction_cash_links WHERE transaction_id = $1`, [buy.id])).rows.map((row) => row.amount);

      // Another day has another rate: only the 100 dollars really spent realize a gain.
      const moved = await db.updateTransaction(buy.id, buyInput(account.id, { ...usd, transactionDate: "2026-02-02", purchaseFxRateToKrw: 1400 }));
      expect(moved).toMatchObject({ transactionDate: "2026-02-02", realizedGainKrw: 20_000 });
      expect(await linked()).toEqual([100]);
      expect(await cashValue(cash.id)).toBe(0);
      expect(await transactionsOf("deposit")).toHaveLength(0);

      await expect(db.updateTransaction(buy.id, buyInput(account.id, { ...usd, quantity: 11 }))).rejects.toMatchObject({ shortage: 100, currency: "USD" });
      await db.updateTransaction(buy.id, buyInput(account.id, { ...usd, quantity: 5 }));
      expect(await linked()).toEqual([100]);
    });

    it("does not charge cash when editing a buy that never used it", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const asset = await db.createAsset(assetInput(account.id, { type: "stock", quantity: 1, averageCost: 100, currentValue: 100 }));
      await db.pool.query(
        `INSERT INTO asset_transactions (id, asset_id, account_id, transaction_type, transaction_date, quantity, price, amount)
         VALUES ('legacy', $1, $2, 'buy', '2026-01-01', 1, 100, 100)`,
        [asset.id, account.id]
      );
      await db.updateAsset({ ...asset, quantity: 2 });
      expect(await cashRows()).toHaveLength(0);
      expect((await transactionsOf("buy"))[0]).toMatchObject({ quantity: 2, amount: 200 });

      await db.updateTransaction("legacy", buyInput(account.id, { quantity: 3, externalDeposit: false }));
      expect(await cashRows()).toHaveLength(0);
      expect((await transactionsOf("buy"))[0]).toMatchObject({ id: "legacy", quantity: 3 });
    });

    it("records manual balance changes so the previous balance stays visible", async () => {
      const account = await db.createAccount({ name: "Brokerage", cashKrw: 1_000 });
      await db.updateAccount(account.id, { name: "Brokerage", cashKrw: 400 });
      const cash = (await db.listAssets())[0];
      await db.updateAsset({ ...cash, currentValue: 650 });
      expect((await transactionsOf("deposit")).map((item) => item.amount).sort((a, b) => a! - b!)).toEqual([-600, 250, 1_000]);
      expect(await cashValue(cash.id)).toBe(650);
    });
  });

  describe("changing trades after the fact", () => {
    const sale = (positionKey: string | null, overrides: object = {}) => ({
      transactionType: "sell" as const, positionKey, quantity: 10, price: 300, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-03-01", ...overrides
    });
    const find = async (id: string) => (await db.listTransactions()).find((item) => item.id === id)!;

    it("edits and deletes purchases that have later sales and dividends", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const first = await db.createTransaction(buyInput(account.id, { ticker: "AAA", price: 100 }));
      const second = await db.createTransaction(buyInput(account.id, { ticker: "AAA", price: 200, transactionDate: "2026-02-01" }));
      const sell = await db.createTransaction(sale(first.positionKey, { quantity: 5 }));
      await db.createTransaction({ ...sale(first.positionKey), transactionType: "dividend", amount: 50 });

      await db.updateTransaction(first.id, buyInput(account.id, { ticker: "AAA", price: 120, notes: "fixed" }));
      expect(await find(sell.id)).toMatchObject({ realizedGainKrw: 900 });
      expect(await find(first.id)).toMatchObject({ assetId: first.assetId, quantity: 10, notes: "fixed" });
      await expect(db.updateTransaction(first.id, buyInput(account.id, { ticker: "AAA", transactionDate: "2026-03-02", quantity: 4 }))).resolves.toBeTruthy();
      expect((await find(sell.id)).lots.map((lot) => lot.assetId)).toEqual([second.assetId]);

      await db.deleteTransaction(first.id, { externalDeposit: true });
      await expect(db.updateTransaction(second.id, buyInput(account.id, { ticker: "AAA", transactionDate: "2026-02-01", quantity: 4 }))).rejects.toThrow("보유 수량");
      await expect(db.deleteTransaction(second.id)).rejects.toThrow("매도/배당 이력");
    });

    it("matches later sales again when an earlier one is deleted or entered late", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA", price: 100 }));
      await db.createTransaction(buyInput(account.id, { ticker: "AAA", price: 200, transactionDate: "2026-02-01" }));
      const later = await db.createTransaction(sale(buy.positionKey));
      const earlier = await db.createTransaction(sale(buy.positionKey, { transactionDate: "2026-01-15" }));
      expect([(await find(earlier.id)).realizedGainKrw, (await find(later.id)).realizedGainKrw]).toEqual([2_000, 1_000]);
      await db.deleteTransaction(earlier.id, { externalDeposit: true });
      expect((await find(later.id)).realizedGainKrw).toBe(2_000);
    });

    it("takes dividends after everything is sold but not before the first purchase", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
      await db.createTransaction(sale(buy.positionKey));
      const dividend = { ...sale(buy.positionKey), transactionType: "dividend" as const, amount: 100, fee: 15, creditCash: true, transactionDate: "2026-03-10" };
      expect(await db.createTransaction(dividend)).toMatchObject({ dividendIncomeKrw: 85 });
      expect((await cashRows())[0].currentValue).toBe(3_085);
      await expect(db.createTransaction({ ...dividend, transactionDate: "2025-12-31" })).rejects.toThrow("첫 매수일");
    });

    it("takes fees out of cash and profit, and leaves cash alone when asked", async () => {
      const account = await db.createAccount({ name: "Brokerage", cashKrw: 2_000 });
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA", fee: 10, externalDeposit: false }));
      expect(buy.realizedGainKrw).toBe(-10);
      expect((await cashRows())[0].currentValue).toBe(990);
      expect(await db.createTransaction(sale(buy.positionKey, { fee: 20 }))).toMatchObject({ realizedGainKrw: 1_980 });
      expect((await cashRows())[0].currentValue).toBe(3_970);
      await db.createTransaction(buyInput(account.id, { ticker: "BBB", creditCash: false }));
      expect((await cashRows())[0].currentValue).toBe(3_970);
    });

    it("keeps what an asset without a market price was worth before", async () => {
      const account = await db.createAccount({ name: "Home" });
      const buy = await db.createTransaction(buyInput(account.id, { type: "real_estate", quantity: null, price: null, amount: 1_000, currentValue: 1_000 }));
      const house = (await db.listAssets()).find((item) => item.type === "real_estate")!;
      await db.updateAsset({ ...house, currentValue: 1_500 });
      expect(await db.listAssetValueHistory([buy.assetId!])).toEqual([
        { assetId: house.id, date: "2026-01-01", value: 1_000 },
        { assetId: house.id, date: koreanDateString(), value: 1_500 }
      ]);
      const assets = await db.listAssets();
      const on = (date: string) => summarizeByDate(assets.filter((item) => item.id === house.id), date, {}, { manualValues: [{ assetId: house.id, date: "2026-01-01", value: 1_000 }, { assetId: house.id, date: "2026-06-01", value: 1_500 }] });
      expect([on("2026-03-01").totalValueKrw, on("2026-06-01").unrealizedGainKrw]).toEqual([1_000, 500]);
    });

    it("records dated deposits, withdrawals and exchanges, and undoes an exchange as a whole", async () => {
      const account = await db.createAccount({ name: "Brokerage" });
      const flow = { accountId: account.id, date: "2026-02-01", currency: "KRW" as const, fxRateToKrw: 1 };
      await db.createCashFlow({ ...flow, kind: "deposit", amount: 20_000 });
      await db.createCashFlow({ ...flow, kind: "withdraw", amount: 5_000 });
      await db.createCashFlow({ ...flow, kind: "exchange", amount: 13_000, receivedAmount: 10 });
      const balances = async () => Object.fromEntries((await cashRows()).map((row) => [row.currency, row.currentValue]));
      expect(await balances()).toEqual({ KRW: 2_000, USD: 10 });
      await expect(db.createCashFlow({ ...flow, kind: "withdraw", amount: 3_000 })).rejects.toThrow("2,000 KRW");
      await db.deleteTransaction((await db.listTransactions()).find((item) => item.id.endsWith("-in"))!.id);
      expect(await balances()).toEqual({ KRW: 15_000, USD: 0 });
    });

    it("counts income for the picked asset types only", async () => {
      const account = await db.createAccount({ name: "Bank" });
      const savings = await db.createTransaction(buyInput(account.id, { type: "savings", ticker: null, name: "Savings", creditCash: false }));
      const stock = await db.createTransaction(buyInput(account.id, { ticker: "AAA", creditCash: false }));
      const dividend = { transactionType: "dividend" as const, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-02-01" };
      await db.createTransaction({ ...dividend, positionKey: savings.positionKey, amount: 30 });
      await db.createTransaction({ ...dividend, positionKey: stock.positionKey, amount: 7 });
      expect((await db.transactionTotalsUntil("2026-12-31")).dividendIncomeKrw).toBe(37);
      expect((await db.transactionTotalsUntil("2026-12-31", ["savings", "real_estate"])).dividendIncomeKrw).toBe(30);
      expect(await db.transactionTotalsByDate("2026-01-01", "2026-12-31", ["stock"])).toContainEqual({ date: "2026-02-01", realizedGainKrw: 0, dividendIncomeKrw: 7 });
    });

    it("moves cash to another account at its cost, and undoes both sides", async () => {
      const from = await db.createAccount({ name: "From" });
      const to = await db.createAccount({ name: "To" });
      const flow = { accountId: from.id, date: "2026-02-01", currency: "USD" as const, fxRateToKrw: 1_200 };
      await db.createCashFlow({ ...flow, kind: "deposit", amount: 100 });
      const move = { ...flow, kind: "transfer" as const, toAccountId: to.id, fxRateToKrw: 1_500 };
      await expect(db.createCashFlow({ ...move, toAccountId: from.id, amount: 10 })).rejects.toThrow("다른 계좌");
      await expect(db.createCashFlow({ ...move, amount: 101 })).rejects.toThrow("100 USD");
      await db.createCashFlow({ ...move, amount: 40 });
      const balances = async () => Object.fromEntries((await db.listAssets()).filter((item) => item.type === "cash").map((item) => [item.accountId, [item.currentValue, item.purchaseFxRateToKrw]]));
      expect(await balances()).toEqual({ [from.id]: [60, 1_200], [to.id]: [40, 1_200] });
      const halves = (await db.listTransactions()).filter((item) => item.id.startsWith("transfer-"));
      expect(halves.map((item) => [item.amount, item.realizedGainKrw]).sort()).toEqual([[-40, 0], [40, 0]]);
      await db.deleteTransaction(halves[0].id);
      expect((await balances())[from.id][0]).toBe(100);
      expect((await balances())[to.id]?.[0] ?? 0).toBe(0);
    });

    it("refuses to delete cash that trades have used, and bulk edits are all or nothing", async () => {
      const account = await db.createAccount({ name: "Brokerage", cashKrw: 5_000 });
      const cash = (await cashRows())[0];
      const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
      await db.createTransaction(buyInput(account.id, { ticker: "AAA", transactionDate: "2026-02-01" }));
      await expect(db.deleteAsset(cash.id)).rejects.toThrow("거래에 쓰인 현금");
      await db.createTransaction(sale(buy.positionKey, { quantity: 1 }));
      const lots = (await db.listAssets()).filter((item) => item.type === "stock");
      await expect(db.updateAssets([...lots].reverse().map((lot) => ({ ...lot, market: "us", currency: "USD", fxRateToKrw: 1_300 })))).rejects.toThrow();
      expect((await db.listAssets()).filter((item) => item.type === "stock").map((item) => item.currency)).toEqual(["KRW", "KRW"]);
    });
  });

  it("archives only accounts without holdings and keeps their trades", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const buy = await db.createTransaction(buyInput(account.id, { ticker: "AAA" }));
    await expect(db.setAccountArchived(account.id, true)).rejects.toThrow("보관할 수 없습니다");

    await db.createTransaction({
      transactionType: "sell", positionKey: buy.positionKey, quantity: 10, price: 120, currency: "KRW", fxRateToKrw: 1, transactionDate: "2026-02-01"
    });
    await expect(db.setAccountArchived(account.id, true)).rejects.toThrow("보관할 수 없습니다");
    await db.updateAccount(account.id, { name: "Brokerage", cashKrw: 0 });

    expect((await db.setAccountArchived(account.id, true))?.archivedAt).not.toBeNull();
    expect((await db.transactionTotalsUntil("2026-12-31")).realizedGainKrw).toBe(200);
    expect((await db.setAccountArchived(account.id, false))?.archivedAt).toBeNull();
  });

  it("creates, updates, lists, and deletes simulation incomes", async () => {
    const created = await db.createSimulationIncome({
      type: "monthly",
      name: "Salary",
      amountKrw: 1_000_000,
      startDate: "2026-06-01",
      endDate: null,
      repeatsIndefinitely: true,
      availability: "immediate",
      unlockDate: null,
      note: "base"
    });

    expect(await db.listSimulationIncomes()).toMatchObject([
      {
        id: created.id,
        type: "monthly",
        name: "Salary",
        amountKrw: 1_000_000,
        startDate: "2026-06-01",
        endDate: null,
        repeatsIndefinitely: true,
        availability: "immediate",
        unlockDate: null,
        note: "base"
      }
    ]);

    const updated = await db.updateSimulationIncome(created.id, {
      type: "one_time",
      name: "Bonus",
      amountKrw: 2_500_000,
      startDate: "2026-07-01",
      endDate: "2026-08-01",
      repeatsIndefinitely: true,
      availability: "unlock_date",
      unlockDate: "2026-09-01",
      note: "updated"
    });

    expect(updated).toMatchObject({
      type: "one_time",
      name: "Bonus",
      amountKrw: 2_500_000,
      startDate: "2026-07-01",
      endDate: null,
      repeatsIndefinitely: false,
      availability: "unlock_date",
      unlockDate: "2026-09-01",
      note: "updated"
    });
    expect(await db.deleteSimulationIncome(created.id)).toBe(true);
    expect(await db.listSimulationIncomes()).toHaveLength(0);
  });

  it("stores and returns the latest dashboard snapshot for a target date", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    await db.createAsset(assetInput(account.id, { name: "Cash", valuationDate: "2026-01-01", currentValue: 1000 }));
    const assets = await db.listAssets();
    const summary = summarizeByDate(assets, "2026-01-01");
    const payload = {
      accounts: await db.listAccounts(),
      summary,
      positions: db.aggregatePositions(summary.assets),
      currentAssets: summary.assets,
      currentPositions: db.aggregatePositions(summary.assets),
      history: [],
      transactions: await db.listTransactions()
    };

    await db.saveDashboardSnapshot("2026-01-01", payload);
    const snapshot = await db.getDashboardSnapshot("2026-01-01");

    expect(snapshot?.targetDate).toBe("2026-01-01");
    expect(snapshot?.payload.summary.totalValueKrw).toBe(1000);
    expect(snapshot?.payload.accounts[0].name).toBe("Brokerage");

    await db.expireDashboardSnapshots();
    const expired = await db.getDashboardSnapshot("2026-01-01");
    expect(new Date(expired!.syncedAt).getTime()).toBe(0);
  });

  it("keeps the full portfolio value on a date when another asset is bought", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    await db.createAsset(assetInput(account.id, {
      name: "전세금",
      type: "real_estate",
      quantity: 1,
      averageCost: 110_000_000,
      currentValue: 110_000_000,
      valuationDate: "2024-08-12",
      liquidFrom: "2027-08-12"
    }));
    await db.createAsset(assetInput(account.id, {
      name: "SHV",
      type: "bond",
      quantity: 23,
      averageCost: 110.37,
      currentValue: null,
      currency: "USD",
      purchaseFxRateToKrw: 1503.88,
      fxRateToKrw: 1503.88,
      valuationDate: "2026-04-29",
      liquidFrom: "2026-04-29"
    }));
    await db.createAsset(assetInput(account.id, {
      name: "파두",
      type: "stock",
      quantity: 1,
      averageCost: 127_100,
      currentValue: 111_400,
      valuationDate: "2026-05-22",
      liquidFrom: "2026-05-22"
    }));
    await db.createAsset(assetInput(account.id, {
      name: "파두",
      type: "stock",
      quantity: 17,
      averageCost: 115_100,
      currentValue: null,
      valuationDate: "2026-05-26",
      liquidFrom: "2026-05-26"
    }));

    const assets = await db.listAssets();
    const projection = buildProjectionHistory(assets, "2026-05-30", 30);
    const point = projection.find((item) => item.date === "2026-05-22");

    expect(point?.totalValueKrw).toBeGreaterThan(110_000_000);
    expect(point?.totalValueKrw).not.toBe(111_400);
  });

  it("records quote sources and price refresh errors", async () => {
    const account = await db.createAccount({ name: "Brokerage" });
    const asset = await db.createAsset(assetInput(account.id, { ticker: "AAA" }));

    await db.updateAssetPrice({ id: asset.id, currentValue: 120, fxRateToKrw: 1, source: "yahoo" });
    await db.markAssetPriceError(asset.id, "가격 업데이트 실패");

    const [updated] = await db.listAssets();
    expect(updated.priceSource).toBe("yahoo");
    expect(updated.currentValue).toBe(120);
    expect(updated.lastPriceError).toBe("가격 업데이트 실패");
  });

  it("upserts and lists asset price history without duplicates", async () => {
    await db.upsertAssetPriceHistory({
      market: "us",
      ticker: "aaa",
      priceDate: "2026-01-02",
      closePrice: 100,
      currency: "USD",
      source: "yahoo"
    });
    await db.upsertAssetPriceHistory({
      market: "us",
      ticker: "AAA",
      priceDate: "2026-01-02",
      closePrice: 120,
      currency: "USD",
      source: "yahoo"
    });

    const rows = await db.listAssetPriceHistory("2026-01-01", "2026-01-03", [{ market: "us", ticker: "AAA" }]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ market: "us", ticker: "AAA", priceDate: "2026-01-02", closePrice: 120 });
  });

  it("upserts and lists fx rate history without duplicates", async () => {
    await db.upsertFxRateHistory({
      baseCurrency: "usd",
      quoteCurrency: "krw",
      rateDate: "2026-01-02",
      rate: 1300,
      source: "yahoo"
    });
    await db.upsertFxRateHistory({
      baseCurrency: "USD",
      quoteCurrency: "KRW",
      rateDate: "2026-01-02",
      rate: 1310,
      source: "yahoo"
    });

    const rows = await db.listFxRateHistory("USD", "KRW", "2026-01-01", "2026-01-03");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ baseCurrency: "USD", quoteCurrency: "KRW", rateDate: "2026-01-02", rate: 1310 });
  });
});

function buyInput(
  accountId: string,
  overrides: Partial<Parameters<typeof db.createTransaction>[0]> = {}
): Parameters<typeof db.createTransaction>[0] {
  return {
    transactionType: "buy",
    accountId,
    type: "stock",
    name: "Asset",
    market: "domestic",
    ticker: null,
    quantity: 10,
    price: 100,
    currentValue: 100,
    currency: "KRW",
    purchaseFxRateToKrw: 1,
    fxRateToKrw: 1,
    transactionDate: "2026-01-01",
    externalDeposit: true,
    ...overrides
  };
}

function assetInput(
  accountId: string,
  overrides: Partial<Parameters<typeof db.createAsset>[0]> = {}
): Parameters<typeof db.createAsset>[0] {
  return {
    accountId,
    type: "cash",
    name: "Cash",
    market: "domestic",
    ticker: null,
    currency: "KRW",
    quantity: null,
    averageCost: null,
    currentValue: 1000,
    valuationDate: "2026-01-01",
    purchaseFxRateToKrw: 1,
    fxRateToKrw: 1,
    liquidFrom: "2026-01-01",
    ...overrides
  };
}

async function cashRows() {
  return (
    await db.pool.query<{ id: string; accountId: string; name: string; market: string; currency: string; currentValue: number | null }>(
      `SELECT
         id,
         account_id AS "accountId",
         name,
         market,
         currency,
         current_value::float AS "currentValue"
       FROM asset_items
       WHERE type = 'cash'
       ORDER BY created_at ASC`
    )
  ).rows;
}

async function cashValue(assetId: string) {
  const result = await db.pool.query<{ currentValue: number | null }>(
    `SELECT current_value::float AS "currentValue"
     FROM asset_items
     WHERE id = $1`,
    [assetId]
  );
  return result.rows[0]?.currentValue ?? null;
}

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  const envPath = resolve(process.cwd(), "../.env");
  const env = readFileSync(envPath, "utf8");
  const line = env.split(/\r?\n/).find((item) => item.trim().startsWith("DATABASE_URL="));
  if (!line) throw new Error("DATABASE_URL is not set.");

  return line.slice("DATABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
}

function readSchemaSql() {
  return readFileSync(resolve(process.cwd(), "../db/schema.sql"), "utf8");
}

function withSearchPath(url: string, schema: string) {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}options=${encodeURIComponent(`-c search_path=${schema}`)}`;
}
