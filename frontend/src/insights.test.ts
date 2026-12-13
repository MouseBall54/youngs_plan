import { describe, expect, it } from "vitest";
import { changeByAsset, heldTypes, historyChange, investmentReturnRate, liquidityEvents, liquiditySteps, monthlyChanges } from "./insights";
import type { AssetTransaction, AssetValuation, HistoryPoint } from "./types";

const point = (input: Partial<HistoryPoint>) => ({ date: "2026-01-01", totalValueKrw: 0, totalIncomeKrw: 0, fxGainKrw: 0, byType: {}, ...input }) as HistoryPoint;

describe("historyChange", () => {
  it("splits the change into money moved, prices and exchange rate", () => {
    // 1,000 became 3,100: 2,000 was deposited and 100 earned, 30 of it from the rate.
    const row = historyChange(point({ totalValueKrw: 1000, totalIncomeKrw: -20, fxGainKrw: 5 }), point({ totalValueKrw: 3100, totalIncomeKrw: 80, fxGainKrw: 35 }));
    expect(row).toMatchObject({ totalKrw: 2100, flowKrw: 2000, priceKrw: 70, fxKrw: 30, profitRate: 5 });
    expect(row.flowKrw + row.priceKrw + row.fxKrw).toBe(row.totalKrw);
  });

  it("rates profit against the assets held, not against the earlier profit", () => {
    expect(historyChange(point({ totalValueKrw: 1000, totalIncomeKrw: 50 }), point({ totalValueKrw: 955, totalIncomeKrw: 5 }))).toMatchObject({ profitKrw: -45, profitRate: -4.5 });
  });

  it("has no rate without assets", () => {
    expect(historyChange(point({}), point({})).profitRate).toBeNull();
  });
});

describe("heldTypes", () => {
  it("keeps a type that was sold or bought within the period, so the types add up to the total", () => {
    expect(heldTypes([point({ byType: { cash: 5, bond: 3, savings: 0 } }), point({ byType: { stock: 8, cash: 5 } })])).toEqual(["stock", "bond", "cash"]);
    expect(heldTypes([])).toEqual([]);
  });
});

describe("monthlyChanges", () => {
  it("counts each month from the last day of the one before, so the months add up", () => {
    const days = [["2026-01-30", 100], ["2026-01-31", 110], ["2026-02-01", 130], ["2026-02-28", 120], ["2026-03-05", 150]] as const;
    const months = monthlyChanges(days.map(([date, totalValueKrw]) => point({ date, totalValueKrw })));
    expect(months.map((month) => [month.base.date, month.now.date, month.totalKrw])).toEqual([
      ["2026-01-30", "2026-01-31", 10],
      ["2026-01-31", "2026-02-28", 10],
      ["2026-02-28", "2026-03-05", 30]
    ]);
    expect(monthlyChanges([])).toEqual([]);
  });
});

const asset = (input: Partial<AssetValuation>) =>
  ({
    id: input.name, type: "stock", market: "domestic", currency: "KRW", ticker: null, quantity: 1, averageCost: 100, currentValue: 100,
    purchaseFxRateToKrw: 1, fxRateToKrw: 1, valuationDate: "2026-01-01", createdAt: "2026-01-01", lastPriceError: null, maturityDate: null,
    maturedAt: null, effectiveLiquidFrom: "2026-01-01", valueKrw: 100, costKrw: 100, gainKrw: 0, gainRate: 0, ...input
  }) as AssetValuation;

describe("investmentReturnRate", () => {
  it("leaves out cash and housing", () => {
    const assets = [asset({ name: "A", costKrw: 100, gainKrw: -10 }), asset({ name: "House", type: "real_estate", costKrw: 900 })];
    expect(investmentReturnRate(assets)).toBe(-10);
    expect(investmentReturnRate(assets.slice(1))).toBeNull();
  });
});

describe("changeByAsset", () => {
  const trade = (input: Partial<AssetTransaction>) => ({ transactionType: "sell", ticker: null, assetName: null, realizedGainKrw: 0, dividendIncomeKrw: 0, ...input }) as AssetTransaction;

  it("adds up to the profit of the period, also for what was sold or bought in between", () => {
    const base = [asset({ name: "Kept", ticker: "KEEP", gainKrw: 10 }), asset({ name: "Sold", ticker: "SOLD", gainKrw: 50 })];
    const now = [asset({ name: "Kept", ticker: "KEEP", gainKrw: 5 }), asset({ id: "lot2", name: "Kept", ticker: "keep", gainKrw: 3 })];
    const rows = changeByAsset(base, now, [
      trade({ ticker: "SOLD", assetName: "Sold", realizedGainKrw: 70 }),
      trade({ transactionType: "dividend", ticker: "KEEP", assetName: "Kept", dividendIncomeKrw: 6 }),
      trade({ transactionType: "buy", ticker: "KEEP", assetName: "Kept", realizedGainKrw: 2 })
    ]);
    expect(rows.map((row) => [row.name, row.gainKrw])).toEqual([["Sold", 20], ["Kept", 4], ["외화 현금 환차익", 2]]);
    // Unrealized went from 60 to 8; 78 was realized or paid out.
    expect(rows.reduce((sum, row) => sum + row.gainKrw, 0)).toBe(8 - 60 + 78);
  });
});

describe("liquidity", () => {
  const locked = (name: string, liquidFrom: string, input: Partial<AssetValuation> = {}) => asset({ name, liquidFrom, isLiquidByDate: false, ...input });
  const assets = [
    asset({ name: "Cash", type: "cash", isLiquidByDate: true, valueKrw: 100 }),
    locked("Deposit", "2027-02-10", { valueKrw: 20, maturityDate: "2027-02-10", type: "savings" }),
    locked("Pension", "2026-12-14", { valueKrw: 30, accountLiquidityRestricted: true, accountLiquidityUnlockDate: "2041-01-01" }),
    asset({ name: "Bond", type: "bond", isLiquidByDate: true, valueKrw: 10, maturityDate: "2027-06-01", autoConvertOnMaturity: true, maturityAmount: 12, maturityCurrency: "KRW" })
  ];

  it("adds what is released by each date to what is free now", () => {
    expect(liquiditySteps(assets, "2026-12-13").map((step) => [step.date, step.valueKrw])).toEqual([
      ["2026-12-13", 110],
      ["2027-03-13", 130],
      ["2027-06-13", 130],
      ["2027-12-13", 130]
    ]);
  });

  it("lists each date once, with what a bond pays out", () => {
    expect(liquidityEvents(assets, "2026-12-13").map((event) => [event.date, event.title, event.names.join(), event.valueKrw])).toEqual([
      ["2027-02-10", "만기", "Deposit", 20],
      ["2027-06-01", "만기", "Bond", 12],
      ["2041-01-01", "제한 해제", "Pension", 30]
    ]);
  });
});
