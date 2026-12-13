import { describe, expect, it } from "vitest";
import type { AssetPriceHistory, AssetTransaction, AssetValuation, FxRateHistory, HistoryPoint, HoldingHistories } from "../src/types.js";
import { buildYearReview } from "../src/yearReview.js";

const point = (date: string, totalValueKrw: number, gainKrw: number, fxGainKrw = 0) =>
  ({ date, totalValueKrw, gainKrw, fxGainKrw, dividendIncomeKrw: 0 }) as HistoryPoint;

const trade = (transactionType: string, transactionDate: string, quantity: number, price: number, realizedGainKrw = 0) =>
  ({ transactionType, transactionDate, quantity, price, realizedGainKrw, dividendIncomeKrw: 0, fee: 0, fxRateToKrw: 1, currency: "KRW", ticker: "A", assetName: "가", assetType: "stock", createdAt: transactionDate }) as AssetTransaction;

const holding = (value: number, cost: number) =>
  ({ dates: [""], holdings: [{ ticker: "A", name: "가", valuesKrw: [value], costsKrw: [cost] }] }) as unknown as HoldingHistories;

// 100 gains 10%, then 110 is put in and the 220 loses 10%.
const points = [point("2025-12-31", 100, 0), point("2026-01-02", 110, 10), point("2026-01-03", 220, 10), point("2026-02-02", 198, -12, -5)];

function review() {
  return buildYearReview({
    year: 2026,
    points,
    stockPoints: points,
    startHoldings: holding(100, 100),
    endHoldings: holding(198, 200),
    // Newest first, as the database lists them.
    transactions: [trade("sell", "2026-02-02", 1, 90, -10), trade("buy", "2026-01-03", 1, 80), trade("buy", "2026-01-02", 1, 120), trade("buy", "2025-12-01", 1, 100)],
    assets: [
      { type: "stock", name: "미국 ETF", ticker: "B", currency: "KRW", accountName: "영문 KB", valueKrw: 60, maturityDate: null },
      { type: "cash", name: "현금", ticker: null, currency: "USD", accountName: "채영 토스", valueKrw: 40, maturityDate: null },
      { type: "real_estate", name: "집", ticker: null, currency: "KRW", accountName: "집", valueKrw: 300, maturityDate: null }
    ] as unknown as AssetValuation[],
    prices: [{ ticker: "A", priceDate: "2026-02-01", closePrice: 70 }] as AssetPriceHistory[],
    fxRates: [{ rateDate: "2025-12-31", rate: 1000 }, { rateDate: "2026-02-02", rate: 900 }] as FxRateHistory[],
    benchmarks: [{ key: "us", name: "US", currency: "USD", closes: [{ date: "2025-12-30", price: 10 }, { date: "2026-01-03", price: 20 }, { date: "2026-02-01", price: 20 }] }]
  });
}

describe("year review", () => {
  it("keeps money put in out of the rate but not out of the gain", () => {
    const result = review();
    expect(result.rate).toBeCloseTo(1.1 * 0.9 - 1);
    expect(result).toMatchObject({ gainKrw: -12, flowKrw: 110, fxKrw: -5, priceKrw: -7, best: { date: "2026-01-02", gainKrw: 10 } });
    expect(result.drawdown.rate).toBeCloseTo(-0.1);
    expect(result.months.map((item) => [item.month, item.gainKrw, item.flowKrw])).toEqual([["2026-01", 10, 110], ["2026-02", -22, 0]]);
  });

  it("puts the same money into an index on the same days, in won", () => {
    const [index] = review().benchmarks;
    expect(index.rate).toBeCloseTo(1);
    expect(index.krwRate).toBeCloseTo(0.8);
    // 100 won at 10,000 and 110 won at 20,000 end at 18,000 each: 180 + 99 - 210.
    expect(index.sameMoneyGainKrw).toBe(69);
  });

  it("adds up a stock's gain, its buys below the average cost and what was sold", () => {
    const result = review();
    expect(result.holdings).toEqual([{ key: "A", name: "가", gainKrw: -12, buyCount: 2, lowerBuyCount: 1, lowerBuyKrw: 80 }]);
    expect(result.sales).toEqual([{ key: "A", name: "가", soldKrw: 90, nowKrw: 70 }]);
    expect(result.holds).toMatchObject({ totalKrw: 400, realEstateKrw: 300, dollarKrw: 40, usFundKrw: 60, cashKrw: 40, people: 2 });
  });
});
