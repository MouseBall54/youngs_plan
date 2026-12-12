import { describe, expect, it } from "vitest";
import { dashboardIncomePeriodRows, investmentReturnRate, overviewTodos } from "./insights";
import type { AssetValuation, HistoryPoint, Summary } from "./types";

const rowsFor = (base: Partial<HistoryPoint>, now: Partial<Summary>) =>
  dashboardIncomePeriodRows(now as Summary, [{ date: "2026-01-01", ...base } as HistoryPoint], "2026-01-02");

describe("dashboardIncomePeriodRows", () => {
  it("rates the change against the assets held, not against the earlier profit", () => {
    const row = rowsFor({ totalValueKrw: 1000, totalIncomeKrw: 50 }, { totalValueKrw: 955, totalIncomeKrw: 5 }).at(-1);
    expect(row).toMatchObject({ deltaKrw: -45, rate: -4.5 });
  });

  it("counts half of the money added during the period", () => {
    // 1,000 grew to 3,100: 2,000 was deposited and 100 was earned.
    const row = rowsFor({ totalValueKrw: 1000, totalIncomeKrw: -20 }, { totalValueKrw: 3100, totalIncomeKrw: 80 }).at(-1);
    expect(row).toMatchObject({ deltaKrw: 100, rate: 5 });
  });

  it("has no rate without assets", () => {
    expect(rowsFor({ totalValueKrw: 0, totalIncomeKrw: 0 }, { totalValueKrw: 0, totalIncomeKrw: 0 }).at(-1)?.rate).toBeNull();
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

describe("overviewTodos", () => {
  const todos = (...assets: AssetValuation[]) => overviewTodos(assets, "2026-12-13").map((todo) => `${todo.title} | ${todo.detail}`);

  it("lists failed prices, big losses, then dates by how soon they come", () => {
    expect(
      todos(
        asset({ name: "Bond", type: "bond", maturityDate: "2027-03-31", effectiveLiquidFrom: "2027-03-31" }),
        asset({ name: "Locked", effectiveLiquidFrom: "2027-03-20" }),
        asset({ name: "Down", valueKrw: 70, gainKrw: -30, gainRate: -30 }),
        asset({ name: "Broken", lastPriceError: "timeout" })
      )
    ).toEqual(["시세를 갱신하지 못함 | Broken", "손실이 큰 종목 | Down", "매도 제한 해제 D-97 | Locked · 2027.03.20", "만기 D-108 | Bond · 2027.03.31"]);
  });

  it("skips small losses, past dates and dates more than half a year away", () => {
    expect(
      todos(
        asset({ name: "Small", valueKrw: 90, gainKrw: -10, gainRate: -10 }),
        asset({ name: "Open", effectiveLiquidFrom: "2026-12-13" }),
        asset({ name: "Far", effectiveLiquidFrom: "2028-06-01" })
      )
    ).toEqual([]);
  });

  it("counts several purchases of one asset once", () => {
    const lot = { name: "Twice", effectiveLiquidFrom: "2027-01-01" };
    expect(todos(asset(lot), asset({ ...lot, id: "second" }))).toEqual(["매도 제한 해제 D-19 | Twice · 2027.01.01"]);
  });
});
