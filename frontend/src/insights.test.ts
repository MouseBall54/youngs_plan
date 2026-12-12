import { describe, expect, it } from "vitest";
import { dashboardIncomePeriodRows } from "./insights";
import type { HistoryPoint, Summary } from "./types";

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
