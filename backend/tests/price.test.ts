import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { validationMessage } from "../src/validation.js";
import { koreanDateString } from "../src/date.js";
import { fetchLatestQuote, fetchUsdKrwRate, historyFetchStart, searchTickers, parseNaverTickers } from "../src/price.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("price quotes", () => {
  it("marks Yahoo quotes with the yahoo source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  timestamp: [1_780_000_000],
                  indicators: { quote: [{ close: [123.45] }] }
                }
              ]
            }
          }),
          { status: 200 }
        )
      )
    );

    await expect(fetchLatestQuote({ ticker: "AAPL", market: "us" })).resolves.toMatchObject({
      price: 123.45,
      source: "yahoo"
    });
  });

  it("falls back to Stooq and records the stooq source", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("", { status: 503 }))
        .mockResolvedValueOnce(new Response("Symbol,Date,Close\naapl.us,2026-05-29,125.5\n", { status: 200 }))
    );

    await expect(fetchLatestQuote({ ticker: "AAPL", market: "us" })).resolves.toMatchObject({
      price: 125.5,
      date: "2026-05-29",
      symbol: "aapl.us",
      source: "stooq"
    });
  });

  it("fails when neither provider returns a usable quote", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(new Response("bad", { status: 200 }))
    );

    await expect(fetchLatestQuote({ ticker: "AAPL", market: "us" })).rejects.toThrow("가격 데이터를 찾지 못했습니다.");
  });

  it("dates London-stamped FX bars by their trading day", async () => {
    const bar = (iso: string) => Date.parse(iso) / 1000;
    const body = {
      chart: {
        result: [
          {
            meta: { exchangeTimezoneName: "Europe/London" },
            timestamp: [bar("2026-06-07T23:00:00Z"), bar("2026-06-08T23:00:00Z")],
            indicators: { quote: [{ close: [1500, 1510] }] }
          }
        ]
      }
    };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 })));

    expect(await fetchUsdKrwRate("2026-06-08")).toEqual({ rate: 1500, date: "2026-06-08" });
    expect(await fetchUsdKrwRate("2026-06-09")).toEqual({ rate: 1510, date: "2026-06-09" });
  });

  it("uses the listing currency and finds share classes with a hyphen", async () => {
    const quotes = ["BRK-B", "7203.T", "0700.HK", "SHEL.L", "XX.UNKNOWN"].map((symbol) => ({ symbol, quoteType: "EQUITY" }));
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify({ quotes }), { status: 200 })));

    expect((await searchTickers("berkshire", "us")).map((item) => [item.symbol, item.currency])).toEqual([["BRK-B", "USD"]]);
    expect((await searchTickers("toyota", "other")).map((item) => item.currency)).toEqual(["JPY", "HKD", "GBP"]);
  });

  it("uses the Korean calendar day", () => {
    expect(koreanDateString(new Date("2026-12-12T14:59:00Z"))).toBe("2026-12-12");
    expect(koreanDateString(new Date("2026-12-12T15:01:00Z"))).toBe("2026-12-13");
  });

  it("fetches history from the first long gap, or from the last stored day", () => {
    expect(historyFetchStart("2026-01-01", [], "2026-03-01")).toBe("2026-01-01");
    expect(historyFetchStart("2026-01-01", ["2026-01-05", "2026-02-20", "2026-02-27"], "2026-03-01")).toBe("2026-01-05");
    expect(historyFetchStart("2026-02-20", ["2026-02-20", "2026-02-27"], "2026-03-01")).toBe("2026-02-27");
    expect(historyFetchStart("2026-02-20", ["2026-02-27", "2026-03-01"], "2026-03-01")).toBe("2026-02-27");
  });

  it("names the field that failed validation in Korean", () => {
    const result = z.object({ quantity: z.number(), price: z.number() }).safeParse({ quantity: "x", price: "y" });
    expect(validationMessage(result.error!)).toBe("수량: 값을 확인해 주세요. 단가: 값을 확인해 주세요.");
  });
});

describe("parseNaverTickers", () => {
  it("turns Korean names into symbols the price feeds know", () => {
    const item = (code: string, typeCode: string, nationCode: string) => ({ code, name: code, typeCode, nationCode });
    const results = parseNaverTickers({ items: [item("AAPL", "NASDAQ", "USA"), item("BRK B", "NYSE", "USA"), item("005930", "KOSPI", "KOR"), item("035900", "KOSDAQ", "KOR"), item("2788", "TOKYO", "JPN")] });
    expect(results.map((result) => result.symbol)).toEqual(["AAPL", "BRK-B", "005930.KS", "035900.KQ"]);
  });
});
