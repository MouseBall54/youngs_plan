import { describe, expect, it } from "vitest";
import { assetChange, investmentReturnRate, overviewTodos } from "./insights";
import type { AssetValuation, HistoryPoint, Summary } from "./types";

describe("assetChange", () => {
  const change = (base: Partial<HistoryPoint>, now: Partial<HistoryPoint>) =>
    assetChange(
      { date: "2026-01-08", ...now } as Summary,
      [{ date: "2026-01-01", ...base } as HistoryPoint, { date: "2026-01-08", ...now } as HistoryPoint],
      "1w"
    );

  it("splits the change into money moved, prices and exchange rate", () => {
    // 1,000 became 3,100: 2,000 was deposited and 100 earned, 30 of it from the rate.
    const row = change({ totalValueKrw: 1000, totalIncomeKrw: -20, fxGainKrw: 5 }, { totalValueKrw: 3100, totalIncomeKrw: 80, fxGainKrw: 35 })!;
    expect(row).toMatchObject({ totalKrw: 2100, flowKrw: 2000, priceKrw: 70, fxKrw: 30, profitRate: 5 });
    expect(row.flowKrw + row.priceKrw! + row.fxKrw!).toBe(row.totalKrw);
  });

  it("rates profit against the assets held, not against the earlier profit", () => {
    expect(change({ totalValueKrw: 1000, totalIncomeKrw: 50 }, { totalValueKrw: 955, totalIncomeKrw: 5 })).toMatchObject({ profitKrw: -45, profitRate: -4.5 });
  });

  it("has no rate without assets and no split on screens saved earlier", () => {
    expect(change({ totalValueKrw: 0, totalIncomeKrw: 0 }, { totalValueKrw: 0, totalIncomeKrw: 0 })).toMatchObject({ profitRate: null, fxKrw: null, priceKrw: null });
  });

  it("has nothing to compare before the first record", () => {
    expect(assetChange({ date: "2026-01-08" } as Summary, [{ date: "2026-01-05" } as HistoryPoint], "1w")).toBeNull();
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
  // Cash spread over accounts keeps single test assets from counting as concentrated.
  const rest = ["a", "b", "c", "d"].map((accountName) => asset({ name: accountName, type: "cash", accountName, valueKrw: 900 }));
  const todos = (...assets: AssetValuation[]) => overviewTodos([...assets, ...rest], "2026-12-13").map((todo) => `${todo.title} | ${todo.detail}`);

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

  it("warns when one investment or account dominates, but not about the home itself", () => {
    expect(todos(asset({ name: "Big", accountName: "a", valueKrw: 3600 }))).toEqual(["한곳에 많이 몰림 | Big, a 계좌"]);
    expect(todos(asset({ name: "House", type: "real_estate", accountName: "home", valueKrw: 2000 }))).toEqual([]);
  });

  it("counts several purchases of one asset once", () => {
    const lot = { name: "Twice", effectiveLiquidFrom: "2027-01-01" };
    expect(todos(asset(lot), asset({ ...lot, id: "second" }))).toEqual(["매도 제한 해제 D-19 | Twice · 2027.01.01"]);
  });
});
