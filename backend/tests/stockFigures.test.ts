import { describe, expect, it } from "vitest";
import { parseKoreanFigures, parseUsFigures } from "../src/price.js";

describe("stock figures", () => {
  it("reads a Korean company and the year of its expected earnings", () => {
    const items = [{ code: "marketValue", value: "51조 8,908억" }, { code: "per", value: "8.48배" }, { code: "cnsPer", value: "7.90배" }];
    const annual = { financeInfo: { trTitleList: [{ title: "2025.12.", isConsensus: "N" }, { title: "2026.12.", isConsensus: "Y" }] } };
    expect(parseKoreanFigures(items, annual)).toEqual({ marketCap: "51조 8,908억원", per: "8.48배", forwardPer: "7.90배", forwardYear: "2026년 12월 결산" });
  });

  it("works out the expected ratio of a US company and leaves it out at a loss", () => {
    const items = [{ code: "marketValue", value: "1조 6,746억 USD" }, { code: "per", value: "N/A" }];
    const forecast = (eps: number) => ({ data: { yearlyForecast: { rows: [{ fiscalEnd: "Oct 2027", consensusEPSForecast: eps }] } } });
    expect(parseUsFigures(items, "1,000.00", forecast(50))).toEqual({ marketCap: "1조 6,746억 달러", per: null, forwardPer: "20.00배", forwardYear: "2027년 10월 결산" });
    expect(parseUsFigures(items, "1,000.00", forecast(-1))).toMatchObject({ forwardPer: null, forwardYear: null });
    expect(parseUsFigures([], "", null)).toEqual({ marketCap: null, per: null, forwardPer: null, forwardYear: null });
  });
});
