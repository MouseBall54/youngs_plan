import { describe, expect, it } from "vitest";
import {
  groupedDividendIncomeRows,
  groupedUnrealizedGainRows,
  realizedGainDetailRows,
  type DividendTransactionInput,
  type RealizedGainTransactionInput,
  type UnrealizedGainAssetInput
} from "./metricDetailGroups";

const baseAsset = {
  type: "stock" as const,
  name: "AAPL",
  market: "us" as const,
  ticker: "AAPL",
  currency: "USD",
  maturityDate: null
};

function asset(input: Partial<UnrealizedGainAssetInput> & Pick<UnrealizedGainAssetInput, "id" | "accountId" | "accountName" | "costKrw" | "gainKrw">): UnrealizedGainAssetInput {
  return {
    ...baseAsset,
    ...input
  };
}

function dividend(input: Partial<DividendTransactionInput> & Pick<DividendTransactionInput, "id" | "accountId" | "accountName" | "transactionDate" | "dividendIncomeKrw">): DividendTransactionInput {
  return {
    assetId: null,
    positionKey: null,
    currency: "KRW",
    fxRateToKrw: 1,
    assetName: "AAPL",
    ticker: "AAPL",
    ...input
  };
}

function realized(input: Partial<RealizedGainTransactionInput> & Pick<RealizedGainTransactionInput, "id" | "accountName" | "transactionDate" | "realizedGainKrw">): RealizedGainTransactionInput {
  return {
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

describe("grouped unrealized gain rows", () => {
  it("combines multiple lots for the same account and asset identity", () => {
    const rows = groupedUnrealizedGainRows([
      asset({ id: "a1", accountId: "acc-1", accountName: "Account 1", costKrw: 1000, gainKrw: 100 }),
      asset({ id: "a2", accountId: "acc-1", accountName: "Account 1", costKrw: 2000, gainKrw: -50 })
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      label: "AAPL",
      accountName: "Account 1",
      amountKrw: 50,
      costKrw: 3000,
      gainRate: 1.7,
      count: 2
    });
  });

  it("keeps the same asset in different accounts separated", () => {
    const rows = groupedUnrealizedGainRows([
      asset({ id: "a1", accountId: "acc-1", accountName: "Account 1", costKrw: 1000, gainKrw: 100 }),
      asset({ id: "a2", accountId: "acc-2", accountName: "Account 2", costKrw: 1000, gainKrw: 90 })
    ]);

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.accountName)).toEqual(["Account 1", "Account 2"]);
    expect(rows.reduce((sum, row) => sum + row.amountKrw, 0)).toBe(190);
  });

  it("keeps bonds with different maturity dates separated", () => {
    const rows = groupedUnrealizedGainRows([
      asset({ id: "b1", accountId: "acc-1", accountName: "Account 1", type: "bond", name: "Treasury", ticker: null, maturityDate: "2027-03-31", costKrw: 1000, gainKrw: 10 }),
      asset({ id: "b2", accountId: "acc-1", accountName: "Account 1", type: "bond", name: "Treasury", ticker: null, maturityDate: "2028-03-31", costKrw: 1000, gainKrw: 20 })
    ]);

    expect(rows).toHaveLength(2);
    expect(rows.reduce((sum, row) => sum + row.amountKrw, 0)).toBe(30);
  });
});

describe("grouped dividend income rows", () => {
  it("combines dividend transactions for the same account and asset identity", () => {
    const assets = [
      asset({ id: "a1", accountId: "acc-1", accountName: "Account 1", costKrw: 1000, gainKrw: 100 }),
      asset({ id: "a2", accountId: "acc-1", accountName: "Account 1", costKrw: 2000, gainKrw: 50 })
    ];
    const rows = groupedDividendIncomeRows(
      [
        dividend({ id: "d1", assetId: "a1", accountId: "acc-1", accountName: "Account 1", transactionDate: "2026-03-01", dividendIncomeKrw: 120 }),
        dividend({ id: "d2", assetId: "a2", accountId: "acc-1", accountName: "Account 1", transactionDate: "2026-06-01", dividendIncomeKrw: 80 })
      ],
      assets
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      label: "AAPL",
      accountName: "Account 1",
      amountKrw: 200,
      count: 2,
      firstDate: "2026-03-01",
      lastDate: "2026-06-01"
    });
  });

  it("keeps dividend transactions in different accounts separated", () => {
    const rows = groupedDividendIncomeRows(
      [
        dividend({ id: "d1", accountId: "acc-1", accountName: "Account 1", transactionDate: "2026-03-01", dividendIncomeKrw: 120 }),
        dividend({ id: "d2", accountId: "acc-2", accountName: "Account 2", transactionDate: "2026-03-01", dividendIncomeKrw: 80 })
      ],
      []
    );

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.accountName)).toEqual(["Account 1", "Account 2"]);
    expect(rows.reduce((sum, row) => sum + row.amountKrw, 0)).toBe(200);
  });

  it("falls back to account, name, and ticker when linked asset data is unavailable", () => {
    const rows = groupedDividendIncomeRows(
      [
        dividend({ id: "d1", accountId: "acc-1", accountName: "Account 1", transactionDate: "2026-03-01", dividendIncomeKrw: 120 }),
        dividend({ id: "d2", accountId: "acc-1", accountName: "Account 1", transactionDate: "2026-04-01", dividendIncomeKrw: 80 })
      ],
      []
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amountKrw: 200,
      count: 2,
      firstDate: "2026-03-01",
      lastDate: "2026-04-01"
    });
  });
});

describe("realized gain detail rows", () => {
  it("derives buy and sell totals from the existing sell transaction gain", () => {
    const rows = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "Brokerage",
        transactionDate: "2026-01-10",
        quantity: 15,
        price: 300,
        realizedGainKrw: 2500
      })
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      label: "AAPL",
      accountName: "Brokerage",
      quantity: 15,
      sellUnitPriceKrw: 300,
      buyTotalKrw: 2000,
      sellTotalKrw: 4500,
      gainKrw: 2500,
      gainRate: 125
    });
    expect(rows[0].buyUnitCostKrw).toBeCloseTo(133.333333, 5);
  });

  it("uses fx-adjusted KRW amounts for foreign currency sells", () => {
    const [row] = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "US",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 50,
        currency: "USD",
        fxRateToKrw: 1300,
        realizedGainKrw: 30_000
      })
    ]);

    expect(row.sellUnitPriceKrw).toBe(65_000);
    expect(row.buyUnitCostKrw).toBe(50_000);
    expect(row.sellTotalKrw).toBe(130_000);
    expect(row.buyTotalKrw).toBe(100_000);
    expect(row.gainRate).toBe(30);
  });

  it("keeps loss rows and preserves the realized total sum", () => {
    const rows = realizedGainDetailRows([
      realized({ id: "s1", accountName: "Brokerage", transactionDate: "2026-01-10", quantity: 4, price: 80, realizedGainKrw: -80 }),
      realized({ id: "s2", accountName: "Brokerage", transactionDate: "2026-01-11", quantity: 1, price: 120, realizedGainKrw: 20 })
    ]);

    expect(rows.map((row) => row.id)).toEqual(["s2", "s1"]);
    expect(rows[1]).toMatchObject({
      sellTotalKrw: 320,
      buyTotalKrw: 400,
      gainKrw: -80,
      gainRate: -20
    });
    expect(rows.reduce((sum, row) => sum + row.gainKrw, 0)).toBe(-60);
  });

  it("calculates USD-native realized gain and rate from sell lots", () => {
    const [row] = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "US",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 50,
        currency: "USD",
        fxRateToKrw: 1300,
        realizedGainKrw: 34_000,
        lots: [{ quantity: 2, averageCost: 40, purchaseFxRateToKrw: 1200, realizedGainKrw: 34_000 }]
      })
    ]);

    expect(row.currency).toBe("USD");
    expect(row.sellTotalNative).toBe(100);
    expect(row.buyTotalNative).toBe(80);
    expect(row.gainNative).toBe(20);
    expect(row.nativeGainRate).toBe(25);
    expect(row.sellUnitPriceNative).toBe(50);
    expect(row.buyUnitCostNative).toBe(40);
  });

  it("splits USD KRW gain into price gain and exchange gain", () => {
    const [row] = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "US",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 50,
        currency: "USD",
        fxRateToKrw: 1300,
        realizedGainKrw: 34_000,
        lots: [{ quantity: 2, averageCost: 40, purchaseFxRateToKrw: 1200, realizedGainKrw: 34_000 }]
      })
    ]);

    expect(row.sellTotalKrw).toBe(130_000);
    expect(row.buyTotalKrw).toBe(96_000);
    expect(row.priceGainKrw).toBe(26_000);
    expect(row.exchangeGainKrw).toBe(8_000);
    expect(row.gainKrw).toBe(34_000);
    expect(row.gainRate).toBe(35.4);
    expect(row.exchangeBreakdownAvailable).toBe(true);
  });

  it("uses zero exchange gain for KRW sells", () => {
    const [row] = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "Brokerage",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 60,
        realizedGainKrw: 20,
        lots: [{ quantity: 2, averageCost: 50, purchaseFxRateToKrw: 1, realizedGainKrw: 20 }]
      })
    ]);

    expect(row.currency).toBe("KRW");
    expect(row.gainNative).toBe(20);
    expect(row.nativeGainRate).toBe(20);
    expect(row.exchangeGainKrw).toBe(0);
    expect(row.exchangeBreakdownAvailable).toBe(false);
  });

  it("keeps USD loss signs in native and KRW breakdowns", () => {
    const [row] = realizedGainDetailRows([
      realized({
        id: "s1",
        accountName: "US",
        transactionDate: "2026-02-01",
        quantity: 2,
        price: 40,
        currency: "USD",
        fxRateToKrw: 1300,
        realizedGainKrw: -16_000,
        lots: [{ quantity: 2, averageCost: 50, purchaseFxRateToKrw: 1200, realizedGainKrw: -16_000 }]
      })
    ]);

    expect(row.gainNative).toBe(-20);
    expect(row.nativeGainRate).toBe(-20);
    expect(row.priceGainKrw).toBe(-26_000);
    expect(row.exchangeGainKrw).toBe(10_000);
    expect(row.gainRate).toBe(-13.3);
  });
});
