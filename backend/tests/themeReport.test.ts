import { describe, expect, it } from "vitest";
import { buildPrompt, themeAnswer, weekStart } from "../src/themeReport.js";

const pick = { name: "삼성전자", ticker: "005930.KS", market: "domestic", theme: "반도체", reason: "이유", evidence: "근거", risk: "위험", exitSign: "신호" };
const source = { name: "자료", url: "https://example.com" };
const answer = { title: "제목", headline: "요약", themes: [{ title: "반도체", why: "이유", risk: "위험" }], picks: Array(5).fill(pick), sources: Array(3).fill(source) };

describe("weekly theme report", () => {
  it("files a report under the Monday of its week", () => {
    expect(["2026-12-14", "2026-12-16", "2026-12-20", "2026-12-21", "2027-01-01"].map(weekStart)).toEqual(["2026-12-14", "2026-12-14", "2026-12-14", "2026-12-21", "2026-12-28"]);
  });

  it("takes only five picks and web links", () => {
    expect(themeAnswer.safeParse(answer).success).toBe(true);
    expect(themeAnswer.safeParse({ ...answer, picks: answer.picks.slice(1) }).success).toBe(false);
    expect(themeAnswer.safeParse({ ...answer, sources: [source, source, { name: "x", url: "javascript:alert(1)" }] }).success).toBe(false);
  });

  it("tells the model what was picked before", () => {
    const payload = { ...answer, picks: [{ ...pick, price: 1, currency: "KRW" }] } as never;
    expect(buildPrompt("2026-12-21", [{ week: "2026-12-14", createdAt: "", payload }])).toContain("2026-12-14: 반도체 / 삼성전자(005930.KS)");
  });
});
