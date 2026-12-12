import { describe, expect, it } from "vitest";
import { buildOverviewCurrencyBreakdown, buildRealizedCurrencyBreakdown, type CurrencyAssetInput } from "./currencySummary";
import type { RealizedGainTransactionInput } from "./metricDetailGroups";

function asset(input: Partial<CurrencyAssetInput> & Pick<CurrencyAssetInput, "currency" | "valueKrw" | "costKrw" | "gainKrw">): CurrencyAssetInput {
  return {
    quantity: null,
    currentValue: null,
    averageCost: null,
    fxRateToKrw: input.currency.toUpperCase() === "USD" ? 1300 : 1,
    ...input
  };
}

function realized(input: Partial<RealizedGainTransactionInput> & Pick<RealizedGainTransactionInput, "id" | "transactionDate" | "realizedGainKrw">): RealizedGainTransactionInput {
  return {
    accountName: "Brokerage",
    quantity: 1,
    price: 0,
    amount: null,
    currency: "KRW",
    fxRateToKrw: 1,
    assetName: "AAPL",
    ticker: "AAPL",
    ...input
  };
}

describe("overview currency breakdown", () => {
  it("splits KRW assets, USD native value, and total KRW value without drifting from summary totals", () => {
    const breakdown = buildOverviewCurrencyBreakdown(
      [
        asset({ currency: "KRW", valueKrw: 1_500_000, costKrw: 1_200_000, gainKrw: 300_000 }),
        asset({
          currency: "USD",
          quantity: 10,
          currentValue: 120,
          averageCost: 100,
          fxRateToKrw: 1300,
          valueKrw: 1_560_000,
          costKrw: 1_200_000,
          gainKrw: 360_000
        })
      ],
      3_060_000,
      2_400_000
    );

    expect(breakdown.krw.valueKrw).toBe(1_500_000);
    expect(breakdown.usd.valueNative).toBe(1200);
    expect(breakdown.usd.valueKrw).toBe(1_560_000);
    expect(breakdown.total.valueKrw).toBe(3_060_000);
    expect(breakdown.total.assetValueKrw).toBe(3_060_000);
    expect(breakdown.total.isValueAligned).toBe(true);
  });

  it("calculates USD native unrealized gain, native rate, and KRW price/exchange split", () => {
    const breakdown = buildOverviewCurrencyBreakdown([
      asset({
        currency: "USD",
        quantity: 10,
        currentValue: 120,
        averageCost: 100,
        fxRateToKrw: 1300,
        valueKrw: 1_560_000,
        costKrw: 1_200_000,
        gainKrw: 360_000
      })
    ]);

    expect(breakdown.usd.gainNative).toBe(200);
    expect(breakdown.usd.gainRateNative).toBe(20);
    expect(breakdown.usd.priceGainKrw).toBe(260_000);
    expect(breakdown.usd.exchangeGainKrw).toBe(100_000);
    expect(breakdown.usd.priceGainKrw + breakdown.usd.exchangeGainKrw).toBe(breakdown.usd.gainKrw);
  });

  it("keeps KRW assets in the KRW bucket instead of folding them into USD native totals", () => {
    const breakdown = buildOverviewCurrencyBreakdown([
      asset({ currency: "KRW", valueKrw: 800_000, costKrw: 1_000_000, gainKrw: -200_000 })
    ]);

    expect(breakdown.krw.gainKrw).toBe(-200_000);
    expect(breakdown.krw.gainRate).toBe(-20);
    expect(breakdown.usd.valueNative).toBe(0);
    expect(breakdown.usd.gainRateNative).toBeNull();
  });
});

describe("realized currency breakdown", () => {
  it("splits USD realized gains into native gain, price gain, and exchange gain", () => {
    const breakdown = buildRealizedCurrencyBreakdown([
      realized({
        id: "usd-sell",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 50,
        currency: "USD",
        fxRateToKrw: 1300,
        realizedGainKrw: 34_000,
        lots: [{ quantity: 2, averageCost: 40, purchaseFxRateToKrw: 1200, realizedGainKrw: 34_000 }]
      }),
      realized({
        id: "krw-sell",
        transactionDate: "2026-02-02",
        quantity: 2,
        price: 60,
        realizedGainKrw: 20,
        lots: [{ quantity: 2, averageCost: 50, purchaseFxRateToKrw: 1, realizedGainKrw: 20 }]
      })
    ]);

    expect(breakdown.totalGainKrw).toBe(34_020);
    expect(breakdown.krwGainKrw).toBe(20);
    expect(breakdown.usdGainKrw).toBe(34_000);
    expect(breakdown.usdGainNative).toBe(20);
    expect(breakdown.usdGainRateNative).toBe(25);
    expect(breakdown.usdPriceGainKrw).toBe(26_000);
    expect(breakdown.usdExchangeGainKrw).toBe(8_000);
    expect(breakdown.usdPriceGainKrw + breakdown.usdExchangeGainKrw).toBe(breakdown.usdGainKrw);
  });

  it("uses the selected basis date for realized gain totals", () => {
    const breakdown = buildRealizedCurrencyBreakdown(
      [
        realized({ id: "included", transactionDate: "2026-02-01", realizedGainKrw: 100, price: 100 }),
        realized({ id: "excluded", transactionDate: "2026-03-01", realizedGainKrw: 200, price: 200 })
      ],
      "2026-02-28"
    );

    expect(breakdown.totalGainKrw).toBe(100);
    expect(breakdown.krwGainKrw).toBe(100);
  });

  it("counts dollars spent on a buy as exchange gain only", () => {
    const breakdown = buildRealizedCurrencyBreakdown([
      realized({ id: "buy", transactionDate: "2026-02-01", transactionType: "buy", currency: "USD", fxRateToKrw: 1_400, quantity: 10, price: 100, amount: 1_000, realizedGainKrw: 100_000 })
    ]);

    expect(breakdown).toMatchObject({ usdGainKrw: 100_000, usdExchangeGainKrw: 100_000, usdPriceGainKrw: 0, usdGainNative: 0, usdCostNative: 0 });
  });
});
