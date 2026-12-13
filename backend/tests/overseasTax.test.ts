import { describe, expect, it } from "vitest";
import { buildOverseasTax, lastTradeDate, settlementDate } from "../src/overseasTax.js";
import { parseUsdBaseRates } from "../src/price.js";
import type { AssetTransaction, AssetWithAccount } from "../src/types.js";

// June 3 is a Korean holiday: no rate is published.
const rates = [
  { date: "2026-01-05", rate: 1200 },
  { date: "2026-01-06", rate: 1200 },
  { date: "2026-01-07", rate: 1200 },
  { date: "2026-06-01", rate: 1400 },
  { date: "2026-06-02", rate: 1450 },
  { date: "2026-06-04", rate: 1500 }
];

function trade(input: Partial<AssetTransaction>) {
  return {
    id: `${input.transactionType}-${input.transactionDate}`,
    accountId: "a",
    accountName: "영문 KB",
    institution: "KB증권",
    fee: 0,
    createdAt: "2026-01-01T00:00:00Z",
    assetName: "Apple",
    ticker: "AAPL",
    assetMarket: "us",
    ...input
  } as AssetTransaction;
}

const gains = (trades: AssetTransaction[], year = 2026) =>
  buildOverseasTax(year, "2026-06-04", trades, [], rates).people.flatMap((person) => person.sales.map((sale) => sale.gainKrw));

describe("overseas stock tax", () => {
  it("settles two Korean business days after the trade", () => {
    expect(settlementDate("2026-06-01", rates)).toBe("2026-06-04");
    expect(settlementDate("2026-06-04", rates)).toBe("2026-06-08");
    expect(lastTradeDate(2026, rates)).toBe("2026-12-29");
  });

  it.each([
    [100, 3_000_000],
    [110, 4_500_000],
    [95, 2_250_000]
  ])("uses the rate of each settlement date when sold at %d", (price, gain) => {
    expect(
      gains([
        trade({ transactionType: "sell", transactionDate: "2026-06-01", quantity: 100, price }),
        trade({ transactionType: "buy", transactionDate: "2026-01-05", quantity: 100, price: 100 })
      ])
    ).toEqual([gain]);
  });

  it("sells the oldest shares first or averages the cost, by broker, and takes fees off", () => {
    const trades = (institution: string) => [
      trade({ institution, transactionType: "buy", transactionDate: "2026-01-02", quantity: 1, price: 100, fee: 1 }),
      trade({ institution, transactionType: "buy", transactionDate: "2026-01-05", quantity: 1, price: 200 }),
      trade({ institution, transactionType: "sell", transactionDate: "2026-06-01", quantity: 1, price: 200, fee: 2 })
    ];
    expect(gains(trades("KB증권"))).toEqual([198 * 1500 - 101 * 1200]);
    expect(gains(trades("토스증권"))).toEqual([198 * 1500 - 150.5 * 1200]);
  });

  it("puts a sale in the year it settles, and keeps people and untaxed bonds apart", () => {
    const buy = { transactionType: "buy" as const, transactionDate: "2026-01-05", quantity: 2, price: 100 };
    const trades = [
      trade(buy),
      trade({ transactionType: "sell", transactionDate: "2026-12-30", quantity: 1, price: 100 }),
      trade({ ...buy, accountId: "b", accountName: "채영 토스" }),
      trade({ ...buy, ticker: null })
    ];
    expect(gains(trades)).toEqual([]);
    expect(gains(trades, 2027)).toHaveLength(1);
    const assets = ["a", "b"].map((accountId) => ({ accountId, ticker: "AAPL", currentValue: 90 }) as AssetWithAccount);
    const { people } = buildOverseasTax(2026, "2026-06-04", trades, assets, rates);
    expect(people.map((person) => [person.name, person.positions.map((item) => item.lots[0].quantity)])).toEqual([["영문", [1]], ["채영", [2]]]);
  });

  it("reads the published rates", () => {
    expect(parseUsdBaseRates("<set color='c' label='26.06.01' value='1503.2' />")).toEqual([{ date: "2026-06-01", rate: 1503.2 }]);
  });
});
