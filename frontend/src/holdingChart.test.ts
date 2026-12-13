import { describe, expect, it } from "vitest";
import { dayMarkers, holdingKey, holdingOptions, holdingPoints, tradeKey } from "./holdingChart";
import type { AssetTransaction, HoldingHistory } from "./types";

const dates = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"];
const holding = (input: Partial<HoldingHistory>) =>
  ({ accountId: "a", type: "stock", name: "Apple", ticker: "AAPL", currency: "USD", valuesKrw: [0, 100, 120, 0, 0], costsKrw: [0, 90, 90, 0, 0], values: [0, 10, 12, 0, 0], costs: [0, 9, 9, 0, 0], ...input }) as HoldingHistory;
const trade = (input: Partial<AssetTransaction>) => ({ transactionType: "buy", transactionDate: "2026-01-02", assetType: "stock", assetName: "Apple", ticker: "AAPL", quantity: 1, ...input }) as AssetTransaction;

describe("holding chart", () => {
  it("adds up accounts by day and leaves out the days before and after anything was held", () => {
    expect(holdingPoints(dates, [holding({})], true)).toEqual([
      { date: "2026-01-02", value: 10, cost: 9 },
      { date: "2026-01-03", value: 12, cost: 9 },
      { date: "2026-01-04", value: 0, cost: 0 }
    ]);
    expect(holdingPoints(dates, [holding({}), holding({ accountId: "b" })], false)[0]).toEqual({ date: "2026-01-02", value: 200, cost: 180 });
    expect(holdingPoints(dates, [], false)).toEqual([]);
  });

  it("lists one stock once, with what is still held first", () => {
    const options = holdingOptions([holding({}), holding({ accountId: "b" }), holding({ name: "Bond", ticker: null, type: "bond", valuesKrw: [0, 0, 0, 0, 5] })]);
    expect(options.map((option) => [option.key, option.valueKrw])).toEqual([["bond:bond", 5], ["AAPL", 0]]);
  });

  it("finds the trades of a holding with and without a ticker", () => {
    expect(tradeKey(trade({ ticker: "aapl" }))).toBe(holdingKey(holding({})));
    expect(tradeKey(trade({ ticker: null, assetType: "bond", assetName: " Bond " }))).toBe(holdingKey(holding({ name: "Bond", ticker: null, type: "bond" })));
  });

  it("puts trades of one day and kind on one mark, a maturity with the sales", () => {
    const markers = dayMarkers(
      [trade({}), trade({ ticker: "MSFT" }), trade({ transactionType: "maturity" }), trade({ transactionType: "dividend", quantity: null }), trade({ transactionType: "deposit" }), trade({ quantity: 0 }), trade({ transactionDate: "2025-12-31" })],
      dates
    );
    expect(markers.map((marker) => [marker.index, marker.kind, marker.trades.length])).toEqual([[1, "buy", 2], [1, "sell", 1], [1, "dividend", 1]]);
  });
});
