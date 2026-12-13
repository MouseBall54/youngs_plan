import { describe, expect, it } from "vitest";
import {
  assetSaleRestrictionFormState,
  estimateFifoSale,
  hasSaleRestrictionFormChanged,
  holdingAfterTrade,
  liquidFromForSaleRestrictionForm,
  liquidFromForSaleRestrictionLot,
  lotsBeforeSale,
  normalizeNumberFields,
  originalFxRate,
  purchaseFxRateForLot
} from "./assetFormState";

describe("asset sale restriction form state", () => {
  it("checks sale restriction for a bond when liquidFrom is later than valuationDate", () => {
    expect(
      assetSaleRestrictionFormState([
        {
          valuationDate: "2026-05-26",
          liquidFrom: "2027-03-31"
        }
      ])
    ).toEqual({
      isSaleRestricted: true,
      liquidFrom: "2027-03-31"
    });
  });

  it("does not check sale restriction for a bond only because it has a future maturity date", () => {
    expect(
      assetSaleRestrictionFormState([
        {
          valuationDate: "2026-05-26",
          liquidFrom: "2026-05-26"
        }
      ])
    ).toEqual({
      isSaleRestricted: false,
      liquidFrom: "2026-05-26"
    });
  });

  it("does not check sale restriction for account-only liquidity restrictions", () => {
    expect(
      assetSaleRestrictionFormState([
        {
          valuationDate: "2026-05-26",
          liquidFrom: "2026-05-26"
        }
      ]).isSaleRestricted
    ).toBe(false);
  });

  it("uses the latest restricted liquidFrom when a grouped asset has multiple lots", () => {
    expect(
      assetSaleRestrictionFormState([
        {
          valuationDate: "2026-02-20",
          liquidFrom: "2026-08-31"
        },
        {
          valuationDate: "2026-06-02",
          liquidFrom: "2026-06-02"
        }
      ])
    ).toEqual({
      isSaleRestricted: true,
      liquidFrom: "2026-08-31"
    });
  });

  it("resets a single edited asset to its valuation date when sale restriction is unchecked", () => {
    expect(
      liquidFromForSaleRestrictionForm({
        valuationDate: "2026-05-26",
        liquidFrom: "2027-03-31",
        isSaleRestricted: false
      })
    ).toBe("2026-05-26");
  });

  it("applies the entered unlock date when sale restriction is checked", () => {
    expect(
      liquidFromForSaleRestrictionForm({
        valuationDate: "2026-05-26",
        liquidFrom: "2027-03-31",
        isSaleRestricted: true
      })
    ).toBe("2027-03-31");
  });

  it("resets each aggregate lot to its own valuation date when sale restriction is unchecked", () => {
    expect(
      liquidFromForSaleRestrictionLot(
        {
          valuationDate: "2026-02-20",
          liquidFrom: "2026-08-31"
        },
        {
          valuationDate: "2026-02-20",
          liquidFrom: "2026-08-31",
          isSaleRestricted: false
        }
      )
    ).toBe("2026-02-20");
  });

  it("detects when a grouped sale restriction has actually changed", () => {
    const lots = [
      {
        valuationDate: "2026-02-20",
        liquidFrom: "2026-08-31"
      }
    ];

    expect(
      hasSaleRestrictionFormChanged(lots, {
        valuationDate: "2026-02-20",
        liquidFrom: "2026-08-31",
        isSaleRestricted: true
      })
    ).toBe(false);
    expect(
      hasSaleRestrictionFormChanged(lots, {
        valuationDate: "2026-02-20",
        liquidFrom: "2026-02-20",
        isSaleRestricted: false
      })
    ).toBe(true);
  });
});

describe("number fields", () => {
  const form = { quantity: "", averageCost: "", currentValue: "", fxRateToKrw: "1" };
  const labels = { quantity: "수량", averageCost: "평균단가", fxRateToKrw: "환율" };

  it("accepts thousands separators and keeps blanks blank", () => {
    expect(normalizeNumberFields({ ...form, quantity: " 1,000 ", averageCost: "1,234,567.5", fxRateToKrw: "1380.25" }, labels)).toEqual({
      form: { quantity: "1000", averageCost: "1234567.5", currentValue: "", fxRateToKrw: "1380.25" },
      errors: {}
    });
  });

  it.each(["abc", "1,5", "10,00", "-1", "1.2.3", "Infinity", "0x10"])("reports %s instead of sending an empty value", (quantity) => {
    const result = normalizeNumberFields({ ...form, quantity }, labels);
    expect(result.form.quantity).toBe("");
    expect(result.errors.quantity).toContain("수량");
  });
});

describe("stored fx rates", () => {
  it("keeps the stored rate while the trade date is unchanged", () => {
    const original = { date: "2025-03-04", rate: "1290.1234" };
    expect(originalFxRate(original, "2025-03-04")).toBe("1290.1234");
    expect(originalFxRate(original, "2025-03-05")).toBeNull();
    expect(originalFxRate(null, "2025-03-04")).toBeNull();
  });

  it("keeps every lot's own purchase rate in a merged edit", () => {
    const lots = [1290.12, 1350.5, 1443.3].map((purchaseFxRateToKrw) => ({ currency: "USD", purchaseFxRateToKrw }));
    expect(lots.map((lot) => purchaseFxRateForLot(lot, { currency: "USD", purchaseFxRateToKrw: "1323.7" }))).toEqual([1290.12, 1350.5, 1443.3]);
    expect(purchaseFxRateForLot({ currency: "KRW", purchaseFxRateToKrw: 1 }, { currency: "USD", purchaseFxRateToKrw: "1323.7" })).toBe(1323.7);
    expect(purchaseFxRateForLot(lots[0], { currency: "KRW", purchaseFxRateToKrw: "1" })).toBe(1);
  });
});

describe("sale preview", () => {
  const lot = (valuationDate: string, quantity: number, averageCost: number) => ({
    valuationDate, createdAt: valuationDate, quantity, averageCost, purchaseFxRateToKrw: 1
  });
  const lots = [lot("2026-03-01", 10, 300), lot("2026-01-01", 10, 100)];

  it("uses the oldest lots first instead of the average cost", () => {
    expect(estimateFifoSale(lots, { date: "2026-04-01", quantity: 10, price: 200, fxRateToKrw: 1 })).toEqual({ gainKrw: 1000, rate: 100 });
    expect(estimateFifoSale(lots, { date: "2026-04-01", quantity: 15, price: 200, fxRateToKrw: 1 })?.gainKrw).toBe(500);
  });

  it("ignores lots bought after the sale date", () => {
    expect(estimateFifoSale(lots, { date: "2026-02-01", quantity: 15, price: 200, fxRateToKrw: 1 })).toBeNull();
  });
});

describe("trade preview", () => {
  it("shows shares, average price and cash after saving", () => {
    const held = { quantity: 10, averageCost: 100 };
    expect(holdingAfterTrade("buy", held, { quantity: 10, price: 200, amount: 2000, fee: 5 }, 3000)).toEqual({ quantity: 20, averageCost: 150, cash: 995 });
    expect(holdingAfterTrade("sell", held, { quantity: 4, price: 200, amount: 800, fee: 5 }, 0)).toEqual({ quantity: 6, averageCost: 100, cash: 795 });
    expect(holdingAfterTrade("buy", null, { quantity: 1, price: 50, amount: 50, fee: 0 }, null)).toEqual({ quantity: 1, averageCost: 50, cash: null });
  });

  it("gives the shares of an edited sale back, also when nothing is left", () => {
    const lot = { valuationDate: "2026-01-01", createdAt: "2026-01-01", averageCost: 100, purchaseFxRateToKrw: 1 };
    const lots = lotsBeforeSale([{ ...lot, id: "a", quantity: 2 }], [{ ...lot, assetId: "a", quantity: 3 }, { ...lot, assetId: "gone", quantity: 5 }]);
    expect(lots.map((item) => item.quantity)).toEqual([5, 5]);
    expect(estimateFifoSale(lots, { date: "2026-02-01", quantity: 10, price: 150, fee: 20, fxRateToKrw: 1 })?.gainKrw).toBe(480);
  });
});
