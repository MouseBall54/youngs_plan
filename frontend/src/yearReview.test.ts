import { describe, expect, it } from "vitest";
import type { YearReview } from "./types";
import { nextYearRules, reviewHeadline, reviewPoints, whatIf } from "./yearReview";

const review: YearReview = {
  year: 2026, from: "2025-12-31", to: "2026-12-14", startKrw: 10_000_000, endKrw: 100_000_000,
  gainKrw: -1_000_000, fxKrw: -2_000_000, incomeKrw: 0, priceKrw: 1_000_000, flowKrw: 91_000_000,
  rate: 0.05, stockRate: 0.01,
  best: { date: "2026-06-03", gainKrw: 9_000_000 },
  drawdown: { rate: -0.2, from: "2026-06-03", to: "2026-12-12" },
  months: [{ month: "2026-01", rate: 0, gainKrw: 0, flowKrw: 81_000_000 }, { month: "2026-07", rate: 0, gainKrw: 0, flowKrw: 10_000_000 }],
  benchmarks: [
    { key: "sp500", name: "S&P 500", rate: 0.03, krwRate: -0.05, end: 1, high: { date: "", price: 1 }, sameMoneyGainKrw: -3_000_000 },
    { key: "kospi", name: "코스피", rate: 0.2, krwRate: 0.2, end: 1, high: { date: "", price: 1 }, sameMoneyGainKrw: 0 }
  ],
  holdings: [
    { key: "W", name: "번 종목", gainKrw: 2_000_000, buyCount: 1, lowerBuyCount: 0, lowerBuyKrw: 0 },
    { key: "L", name: "잃은 종목", gainKrw: -3_000_000, buyCount: 5, lowerBuyCount: 4, lowerBuyKrw: 6_000_000 }
  ],
  sales: [{ key: "W", name: "번 종목", soldKrw: 5_000_000, nowKrw: 4_000_000 }],
  holds: {
    totalKrw: 100_000_000, realEstateKrw: 0, stockKrw: 50_000_000, cashKrw: 10_000_000, dollarKrw: 40_000_000, usFundKrw: 10_000_000, people: 2, usdRate: 1300,
    topStocks: [{ name: "번 종목", valueKrw: 20_000_000 }],
    maturities: [{ name: "채권", date: "2027-03-31", valueKrw: 5_000_000 }]
  }
};

describe("year review points", () => {
  it("sorts each check by its figures", () => {
    const { good, bad } = reviewPoints(review);
    expect(good.map((item) => item.figure)).toEqual(["+200만", "+100만", "+200만"]);
    expect(bad.map((item) => item.figure)).toEqual(["-19%p", "-1,000만", "-200만", "-300만"]);
    const better = reviewPoints({ ...review, gainKrw: -4_000_000, stockRate: 0.3, fxKrw: 1, sales: [{ ...review.sales[0], nowKrw: 9_000_000 }] });
    expect(better.bad.map((item) => item.title)).toEqual(expect.arrayContaining(["S&P 500에 넣었을 때보다 못했습니다", "판 주식이 그 뒤에 올랐습니다"]));
    expect(better.good.map((item) => item.figure)).toContain("+10%p");
  });

  it("explains a gain and a rate that point different ways", () => {
    expect(reviewHeadline(review)).toContain("수익률은 플러스였지만");
  });

  it("asks only what the year's figures raise", () => {
    expect(nextYearRules(review).map((item) => item.figure)).toEqual(["600만", "89%", "-20%", "50%", "1,500만"]);
    expect(nextYearRules({ ...review, holdings: [], months: [], best: { date: "2026-12-14", gainKrw: -1_000_000 }, holds: { ...review.holds, cashKrw: 0, maturities: [] } })).toHaveLength(1);
    expect(whatIf(review).map((item) => item.valueKrw)).toEqual([5_000_000, 10_000_000, 6_000_000]);
  });
});
