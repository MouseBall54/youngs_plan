import { describe, expect, it } from "vitest";
import { buildIssues, firstIssueMonth, lastIssueMonth, monthDays, publicIssues, shiftMonth } from "./marketCalendar";
import type { AssetValuation, AssetTransaction } from "./types";

describe("issue calendar", () => {
  it("has only real dates inside the range, and market events on weekdays", () => {
    for (const { date, kind, title } of publicIssues) {
      const day = new Date(`${date}T00:00:00.000Z`);
      expect(day.toISOString().slice(0, 10), title).toBe(date);
      expect(date >= firstIssueMonth && date.slice(0, 7) <= lastIssueMonth, date).toBe(true);
      if (kind !== "market" && kind !== "mine") expect([0, 6], `${date} ${title}`).not.toContain(day.getUTCDay());
    }
    const closedInKorea = publicIssues.filter((item) => item.title === "한국 증시 휴장").map((item) => item.date);
    expect(publicIssues.filter((item) => /^(코스피 [-+]|한국 기준금리)/.test(item.title) && closedInKorea.includes(item.date))).toEqual([]);
  });

  it("joins a day's trades, puts them first, skips transfers and adds lots that mature together", () => {
    const trade = (id: string, assetName: string) => ({ id, assetName, transactionType: "buy", transactionDate: "2026-07-01", quantity: 2 }) as AssetTransaction;
    const bond = { name: "채권", maturityDate: "2027-03-31", valueKrw: 10_000_000 } as AssetValuation;
    const mine = buildIssues([trade("1", "가"), trade("2", "나"), trade("transfer-3", "현금")], [bond, bond]).filter((item) => item.kind === "mine" || item.kind === "trade");
    expect(mine.find((item) => item.kind === "trade")).toMatchObject({ date: "2026-07-01", title: "매수 2건", trades: [{ assetName: "가" }, { assetName: "나" }] });
    expect(buildIssues([{ ...trade("1", "가"), transactionDate: "2026-07-02" }, { ...trade("2", "가"), transactionDate: "2026-07-02", transactionType: "sell" }], []).find((item) => item.date === "2026-07-02")?.title).toBe("거래 2건");
    expect(mine.filter((item) => item.title === "채권 만기")).toHaveLength(1);
    expect(mine.find((item) => item.title === "채권 만기")?.detail).toContain("2,000만");
  });

  it("lays out months from Sunday", () => {
    expect(monthDays("2026-12").slice(0, 3)).toEqual(["", "", "2026-12-01"]);
    expect(monthDays("2027-02").at(-1)).toBe("2027-02-28");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});
