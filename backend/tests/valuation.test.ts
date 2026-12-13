import { describe, expect, it } from "vitest";
import { buildHoldingHistories, buildProjectionHistory, dayChange, estimateAssetValueKrw, summarizeByDate } from "../src/valuation.js";
import type { AssetWithAccount } from "../src/types.js";

const baseAsset: AssetWithAccount = {
  id: "asset-1",
  accountId: "account-1",
  accountName: "Brokerage",
  institution: "Sample",
  accountLiquidityRestricted: false,
  accountLiquidityUnlockDate: null,
  accountLiquidityRestrictionReason: null,
  type: "stock",
  name: "AAPL",
  market: "us",
  ticker: "AAPL",
  currency: "USD",
  quantity: 10,
  averageCost: 100,
  currentValue: null,
  valuationDate: "2026-05-29",
  purchaseFxRateToKrw: 1350,
  fxRateToKrw: 1350,
  liquidFrom: "2026-06-01",
  maturityDate: null,
  maturityAmount: null,
  maturityCurrency: null,
  maturityFxRateToKrw: null,
  autoConvertOnMaturity: true,
  maturedAt: null,
  notes: null,
  createdAt: "2026-05-29T00:00:00.000Z"
};

describe("valuation", () => {
  it("uses quantity, average cost, and exchange rate for stock value", () => {
    expect(estimateAssetValueKrw(baseAsset)).toBe(1_350_000);
  });

  it("uses current stock price before average cost when present", () => {
    expect(estimateAssetValueKrw({ ...baseAsset, currentValue: 120 })).toBe(1_620_000);
  });

  it("uses stored historical USD price and FX rate for past valuation", () => {
    const summary = summarizeByDate([baseAsset], "2026-05-30", {}, {
      prices: [
        {
          market: "us",
          ticker: "AAPL",
          priceDate: "2026-05-29",
          closePrice: 120,
          currency: "USD",
          source: "yahoo",
          createdAt: "",
          updatedAt: ""
        }
      ],
      fxRates: [
        {
          baseCurrency: "USD",
          quoteCurrency: "KRW",
          rateDate: "2026-05-29",
          rate: 1400,
          source: "yahoo",
          createdAt: "",
          updatedAt: ""
        }
      ]
    });

    expect(summary.totalValueKrw).toBe(1_680_000);
    expect(summary.unrealizedGainKrw).toBe(330_000);
  });

  it("falls back to asset values when historical price or FX is missing", () => {
    const summary = summarizeByDate([baseAsset], "2026-05-30");

    expect(summary.totalValueKrw).toBe(1_350_000);
  });

  it("does not value an asset before its valuation date or after quantity reaches zero", () => {
    expect(summarizeByDate([baseAsset], "2026-05-28").totalValueKrw).toBe(0);
    expect(
      summarizeByDate([{ ...baseAsset, quantity: 10 }], "2026-05-30", {}, {
        quantities: [
          { assetId: "asset-1", date: "2026-05-29", quantity: 10 },
          { assetId: "asset-1", date: "2026-05-30", quantity: 0 }
        ]
      }).totalValueKrw
    ).toBe(0);
  });

  it("uses quantity pricing for ticker-like assets outside the stock category", () => {
    expect(estimateAssetValueKrw({ ...baseAsset, type: "bond", currentValue: 105 })).toBe(1_417_500);
  });

  it("summarizes liquid and locked values by target date", () => {
    const summary = summarizeByDate(
      [
        baseAsset,
        {
          ...baseAsset,
          id: "cash-1",
          type: "cash",
          name: "Deposit",
          currency: "KRW",
          quantity: null,
          averageCost: null,
          currentValue: 500_000,
          purchaseFxRateToKrw: 1,
          fxRateToKrw: 1,
          liquidFrom: "2026-05-01"
        }
      ],
      "2026-05-29"
    );

    expect(summary.totalValueKrw).toBe(1_850_000);
    expect(summary.liquidValueKrw).toBe(500_000);
    expect(summary.lockedValueKrw).toBe(1_350_000);
    expect(summary.byType.stock).toBe(1_350_000);
    expect(summary.byType.cash).toBe(500_000);
    expect(summary.byAccount.Brokerage).toBe(1_850_000);
    expect(summary.liquidByType.cash).toBe(500_000);
  });

  it("uses the later date when an account also restricts liquidity", () => {
    const summary = summarizeByDate(
      [
        {
          ...baseAsset,
          liquidFrom: "2026-05-01",
          accountLiquidityRestricted: true,
          accountLiquidityUnlockDate: "2026-06-30",
          accountLiquidityRestrictionReason: "ISA"
        }
      ],
      "2026-05-30"
    );

    expect(summary.liquidValueKrw).toBe(0);
    expect(summary.accountLockedValueKrw).toBe(1_350_000);
    expect(summary.assetLockedValueKrw).toBe(0);
    expect(summary.assets[0].effectiveLiquidFrom).toBe("2026-06-30");
    expect(summary.assets[0].liquidityBlockReason).toBe("account");
  });

  it("treats restricted account assets as liquid after the account unlock date", () => {
    const summary = summarizeByDate(
      [
        {
          ...baseAsset,
          liquidFrom: "2026-05-01",
          accountLiquidityRestricted: true,
          accountLiquidityUnlockDate: "2026-06-30",
          accountLiquidityRestrictionReason: "ISA"
        }
      ],
      "2026-07-01"
    );

    expect(summary.liquidValueKrw).toBe(1_350_000);
    expect(summary.lockedValueKrw).toBe(0);
    expect(summary.accountLockedValueKrw).toBe(0);
    expect(summary.assets[0].liquidityBlockReason).toBe("liquid");
  });

  it("ignores account unlock dates when the account is not restricted", () => {
    const summary = summarizeByDate(
      [
        {
          ...baseAsset,
          liquidFrom: "2026-05-01",
          accountLiquidityRestricted: false,
          accountLiquidityUnlockDate: "2028-12-31",
          accountLiquidityRestrictionReason: "ISA"
        }
      ],
      "2026-05-30"
    );

    expect(summary.liquidValueKrw).toBe(1_350_000);
    expect(summary.lockedValueKrw).toBe(0);
    expect(summary.assets[0].effectiveLiquidFrom).toBe("2026-05-01");
  });

  it("keeps asset restriction as the reason when it unlocks later than the account", () => {
    const summary = summarizeByDate(
      [
        {
          ...baseAsset,
          liquidFrom: "2026-08-01",
          accountLiquidityRestricted: true,
          accountLiquidityUnlockDate: "2026-06-30",
          accountLiquidityRestrictionReason: "ISA"
        }
      ],
      "2026-05-30"
    );

    expect(summary.accountLockedValueKrw).toBe(0);
    expect(summary.assetLockedValueKrw).toBe(1_350_000);
    expect(summary.assets[0].effectiveLiquidFrom).toBe("2026-08-01");
    expect(summary.assets[0].liquidityBlockReason).toBe("asset");
  });

  it("uses past prices before today and the asset's own values from today on", () => {
    const price = (priceDate: string, closePrice: number) => ({
      market: baseAsset.market, ticker: baseAsset.ticker!, priceDate, closePrice, currency: "USD", source: "yahoo" as const, createdAt: "", updatedAt: ""
    });
    const data = {
      prices: [price("2026-06-01", 50), price("2026-06-03", 70)],
      quantities: [{ assetId: baseAsset.id, date: "2026-05-29", quantity: 20 }],
      currentFrom: "2026-06-04"
    };
    const native = (date: string) => {
      const [asset] = summarizeByDate([{ ...baseAsset, currentValue: 90 }], date, {}, data).assets;
      return (asset.currentValue ?? 0) * (asset.quantity ?? 0);
    };
    expect(native("2026-06-02")).toBe(50 * 20);
    expect(native("2026-06-03")).toBe(70 * 20);
    expect(native("2026-06-04")).toBe(90 * 10);
  });

  it("adds up exchange-rate gains on dollars held, also for a day they were sold", () => {
    const cash: AssetWithAccount = { ...baseAsset, type: "cash", ticker: null, quantity: null, averageCost: null, currentValue: 0, valuationDate: "2026-06-01" };
    const points = buildProjectionHistory([cash], "2026-06-04", 4, {}, {}, {
      fxRates: [["2026-06-01", 1000], ["2026-06-02", 1010], ["2026-06-03", 1030], ["2026-06-04", 1100]].map(([rateDate, rate]) => ({
        baseCurrency: "USD", quoteCurrency: "KRW", rateDate: String(rateDate), rate: Number(rate), source: "yahoo" as const, createdAt: "", updatedAt: ""
      })),
      cashValues: [{ assetId: cash.id, date: "2026-06-01", value: 100 }, { assetId: cash.id, date: "2026-06-03", value: 0 }]
    });
    expect(points.map((point) => point.fxGainKrw)).toEqual([0, 1000, 3000, 3000]);
    expect(points.map((point) => point.byType)).toEqual([{ cash: 100_000 }, { cash: 101_000 }, {}, {}]);
  });

  it("splits the totals of a day by stock and account, also after a sale", () => {
    const lots: AssetWithAccount[] = [
      { ...baseAsset, currentValue: 90, quantity: 4, valuationDate: "2026-06-01" },
      { ...baseAsset, id: "asset-2", averageCost: 70, currentValue: 90, valuationDate: "2026-06-02" },
      { ...baseAsset, id: "asset-3", accountId: "account-2", currentValue: 90, valuationDate: "2026-06-02" },
      { ...baseAsset, id: "cash", type: "cash", ticker: null, quantity: null, averageCost: null, currentValue: 50, valuationDate: "2026-06-01" }
    ];
    const data = { quantities: [{ assetId: "asset-1", date: "2026-06-01", quantity: 10 }, { assetId: "asset-1", date: "2026-06-03", quantity: 4 }] };
    const { dates, holdings } = buildHoldingHistories(lots, "2026-06-03", 3, data);
    expect(holdings.map((holding) => [holding.accountId, holding.values, holding.costs])).toEqual([
      ["account-1", [900, 1800, 1260], [1000, 1700, 1100]],
      ["account-2", [0, 900, 900], [0, 1000, 1000]]
    ]);
    dates.forEach((date, index) => {
      const total = summarizeByDate(lots.slice(0, 3), date, {}, data);
      expect(holdings.reduce((sum, holding) => sum + holding.valuesKrw[index], 0)).toBe(total.totalValueKrw);
      expect(holdings.reduce((sum, holding) => sum + holding.costsKrw[index], 0)).toBe(total.totalCostKrw);
    });
  });

  describe("dayChange", () => {
    const stock: AssetWithAccount = { ...baseAsset, valuationDate: "2026-01-02", currentValue: 110, fxRateToKrw: 1300 };
    const price = (ticker: string, market: "us" | "domestic", priceDate: string, closePrice: number) => ({
      market, ticker, priceDate, closePrice, currency: "USD", source: "yahoo" as const, createdAt: "", updatedAt: ""
    });
    const rate = (rateDate: string, value: number) => ({
      baseCurrency: "USD", quoteCurrency: "KRW", rateDate, rate: value, source: "yahoo" as const, createdAt: "", updatedAt: ""
    });
    // Thursday and Friday, looked at on Sunday.
    const data = {
      prices: [price("AAPL", "us", "2026-12-10", 100), price("AAPL", "us", "2026-12-11", 110)],
      fxRates: [rate("2026-12-10", 1200), rate("2026-12-12", 1300)],
      currentFrom: "2026-12-13"
    };
    const on = (assets: AssetWithAccount[], date = "2026-12-13", history: Parameters<typeof dayChange>[2] = data) =>
      dayChange(summarizeByDate(assets, date, {}, history).assets, date, history);

    it("compares the last two trading days even at the weekend, and splits price from exchange rate", () => {
      expect(on([stock])).toEqual({
        since: "2026-12-10",
        priceKrw: 10 * 10 * 1300,
        fxKrw: 10 * 100 * 100,
        movers: [{ key: "us:AAPL", name: "AAPL", changeKrw: 130_000, rate: 10 }]
      });
    });

    it("adds up to the change in total value", () => {
      const cash = { ...stock, id: "cash", type: "cash" as const, ticker: null, quantity: null, averageCost: null, currentValue: 500 };
      const change = on([stock, cash])!;
      expect(change.priceKrw + change.fxKrw).toBe((10 * 110 + 500) * 1300 - (10 * 100 + 500) * 1200);
    });

    it("starts from the purchase price for something bought since", () => {
      const bought = { ...stock, valuationDate: "2026-12-11", averageCost: 108, purchaseFxRateToKrw: 1290 };
      expect(on([bought])).toMatchObject({ priceKrw: 10 * 2 * 1300, fxKrw: 10 * 108 * 10 });
    });

    it("ignores a ticker that has not traded for days", () => {
      const halted = { ...stock, id: "halted", name: "Halted", ticker: "HALT" };
      const prices = [...data.prices, price("HALT", "us", "2026-11-30", 50), price("HALT", "us", "2026-12-01", 110)];
      expect(on([stock, halted], "2026-12-13", { ...data, prices })?.movers.map((mover) => mover.name)).toEqual(["AAPL"]);
    });

    it("has nothing to compare without two prices", () => {
      expect(on([stock], "2026-12-10")).toBeNull();
      expect(on([{ ...stock, ticker: null }])).toBeNull();
    });
  });
});
