import { describe, expect, it } from "vitest";
import { companyRows } from "./assetRows";
import { mergedMovers } from "./insights";
import { averageCostSteps, soldRows, tradeMarkers } from "./stockTrades";
import type { AssetTransaction, AssetValuation } from "./types";

const lot = (input: Partial<AssetValuation>) =>
  ({
    id: Math.random().toString(), type: "stock", market: "us", currency: "USD", accountId: "a", accountName: "Account A", ticker: null, quantity: 1,
    averageCost: 100, currentValue: 80, purchaseFxRateToKrw: 1000, fxRateToKrw: 1000, valuationDate: "2026-01-01", createdAt: "2026-01-01",
    lastPriceError: null, lastPriceAt: null, maturityDate: null, maturityAmount: null, maturedAt: null, effectiveLiquidFrom: "2026-01-01",
    liquidFrom: "2026-01-01", valueKrw: 80_000, costKrw: 100_000, gainKrw: -20_000, gainRate: -20, ...input
  }) as AssetValuation;

const classA = lot({ name: "알파벳 A", ticker: "GOOGL" });
const classC = lot({ name: "알파벳 A", ticker: "GOOG", valueKrw: 90_000, currentValue: 90, gainKrw: -10_000, gainRate: -10 });
const elsewhere = lot({ name: "구글", ticker: "GOOGL", accountId: "b", accountName: "Account B" });

describe("companyRows", () => {
  it("puts share classes and accounts of one company in one row, and keeps the positions inside", () => {
    const rows = companyRows([classA, classC, elsewhere]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "알파벳", valueKrw: 250_000, costKrw: 300_000, gainRate: -16.7 });
    expect(rows[0].positions).toEqual([classA, classC, elsewhere]);
  });

  it("still merges when the share classes carry their own names, and keeps the name of a single class", () => {
    expect(companyRows([classA, { ...classC, name: "알파벳 C" }])).toHaveLength(1);
    expect(companyRows([classA])[0].name).toBe("알파벳 A");
  });

  it("keeps different companies, currencies, types and maturities apart", () => {
    const bond = lot({ name: "국채", type: "bond", maturityDate: "2027-01-01" });
    expect(companyRows([bond, { ...bond, maturityDate: "2028-01-01" }])).toHaveLength(2);
    const cash = lot({ name: "현금", type: "cash" });
    expect(companyRows([cash, { ...cash, currency: "KRW", market: "domestic" }, lot({ name: "현금" })])).toHaveLength(3);
    const domestic = { market: "domestic", currency: "KRW" } as const;
    expect(companyRows([lot({ ...domestic, name: "펀드 A", ticker: "1.KS" }), lot({ ...domestic, name: "펀드 C", ticker: "2.KS" })])).toHaveLength(2);
  });
});

describe("mergedMovers", () => {
  it("adds up the share classes and rates the sum against the day before", () => {
    const movers = [
      { key: "us:GOOGL", name: "알파벳 A", changeKrw: -10_000, rate: -5.9 },
      { key: "us:GOOG", name: "알파벳 A", changeKrw: 5_000, rate: 5.9 }
    ];
    expect(mergedMovers(movers, [classA, classC, elsewhere])).toEqual([
      { key: "us:GOOGL", name: "알파벳", changeKrw: -5_000, rate: -2, changeUsd: -5, tickers: ["GOOGL", "GOOG"] }
    ]);
  });
});

describe("tradeMarkers", () => {
  const trade = (input: Partial<AssetTransaction>) =>
    ({ id: Math.random().toString(), transactionType: "buy", transactionDate: "2026-01-05", quantity: 1, price: 10, ...input }) as AssetTransaction;
  const dates = ["2026-01-02", "2026-01-05", "2026-01-06"];

  it("marks each day once per side, at the average price paid", () => {
    const markers = tradeMarkers([trade({ quantity: 1, price: 10 }), trade({ quantity: 3, price: 20 }), trade({ transactionType: "sell", price: 30 })], dates);
    expect(markers.map(({ index, side, price, trades }) => [index, side, price, trades.length])).toEqual([
      [1, "buy", 17.5, 2],
      [1, "sell", 30, 1]
    ]);
  });

  it("puts a trade dated on a closed day on the last open day before it, and leaves out the ones before the chart", () => {
    expect(tradeMarkers([trade({ transactionDate: "2026-01-04" })], dates)[0].index).toBe(0);
    expect(tradeMarkers([trade({ transactionDate: "2026-01-09" })], dates)[0].index).toBe(2);
    expect(tradeMarkers([trade({ transactionDate: "2025-12-30" })], dates)).toEqual([]);
  });
});

describe("averageCostSteps", () => {
  const trade = (input: Partial<AssetTransaction>) => ({ transactionType: "buy", quantity: 1, price: 10, ...input }) as AssetTransaction;

  it("follows the average through buys and first-in-first-out sales, and has none while nothing is held", () => {
    const trades = [
      trade({ transactionDate: "2026-01-02", quantity: 2, price: 10 }),
      trade({ transactionDate: "2026-01-04", quantity: 2, price: 20 }),
      trade({ transactionDate: "2026-01-05", transactionType: "sell", quantity: 3, price: 30 }),
      trade({ transactionDate: "2026-01-06", transactionType: "sell", quantity: 1, price: 30 })
    ];
    expect(averageCostSteps(trades, ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-05", "2026-01-06"]).map((step) => step && [step.quantity, step.averageCost])).toEqual([
      null,
      [2, 10],
      [2, 10],
      [1, 20],
      null
    ]);
  });
});

describe("soldRows", () => {
  const sale = (input: Partial<AssetTransaction>) =>
    ({
      id: Math.random().toString(), transactionType: "sell", transactionDate: "2026-02-01", accountId: "a", accountName: "Account A", assetName: "엔비디아", ticker: "NVDA",
      assetType: "stock", currency: "USD", fxRateToKrw: 1200, quantity: 2, price: 150, amount: null, fee: 10, realizedGainKrw: 148_000,
      lots: [{ quantity: 2, averageCost: 100, purchaseFxRateToKrw: 1000, realizedGainKrw: 148_000, valuationDate: "2026-01-01" }], ...input
    }) as AssetTransaction;

  it("adds up an asset's sales across accounts, after fees, with price and exchange gain apart", () => {
    const rows = soldRows([sale({}), sale({ accountId: "b", transactionDate: "2026-03-01" }), sale({ transactionType: "buy" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 4, gainNative: 180, gainRateNative: 45, gainKrw: 296_000, gainRateKrw: 74, exchangeGainKrw: 80_000 });
    expect(rows[0].sales[0].transactionDate).toBe("2026-03-01");
  });

  it("keeps break-even sales and matured assets without a ticker, the latest first", () => {
    const won = { currency: "KRW", fxRateToKrw: 1, fee: 0, realizedGainKrw: 0, lots: [] };
    const bond = sale({ ...won, transactionType: "maturity", transactionDate: "2026-04-01", assetName: "국채", ticker: null, assetType: "bond", price: null, amount: 1000 });
    const rows = soldRows([sale({ ...won, ticker: "005930.KS" }), bond]);
    expect(rows.map((row) => [row.ticker, row.gainKrw])).toEqual([[null, 0], ["005930.KS", 0]]);
  });
});
