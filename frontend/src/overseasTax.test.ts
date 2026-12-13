import { describe, expect, it } from "vitest";
import { gainIfSold, lossPositions, planLosses, taxOn } from "./overseasTax";
import type { OverseasTaxPosition } from "./types";

const position = (key: string, priceKrw: number, lots: OverseasTaxPosition["lots"]): OverseasTaxPosition => ({
  key,
  accountName: "영문 KB",
  name: key,
  ticker: key,
  isAverageCost: false,
  priceKrw,
  lots
});

describe("overseas stock tax", () => {
  it.each([
    [3_000_000, 500_000, 110_000],
    [4_500_000, 2_000_000, 440_000],
    [2_250_000, 0, 0],
    [-1_000_000, 0, 0]
  ])("taxes what a gain of %d leaves above the deduction", (gain, taxableKrw, taxKrw) => {
    expect(taxOn(gain)).toEqual({ taxableKrw, taxKrw });
  });

  it("uses up the oldest lot first", () => {
    const mixed = position("mixed", 100, [{ quantity: 2, costKrw: 100 }, { quantity: 1.5, costKrw: 600 }]);
    expect(gainIfSold(mixed, 2)).toBe(100);
    expect(gainIfSold(mixed, 3.5)).toBe(-350);
  });

  it("sells the deepest losses first and only as many shares as needed", () => {
    const small = position("small", 90, [{ quantity: 10, costKrw: 1000 }]);
    const deep = position("deep", 50, [{ quantity: 2, costKrw: 200 }]);
    const gain = position("gain", 200, [{ quantity: 10, costKrw: 1000 }]);
    const held = [small, gain, deep];
    expect(lossPositions(held).map((item) => item.key)).toEqual(["deep", "small"]);
    expect(planLosses(held, 125)).toEqual({ deep: 2, small: 3 });
    expect(planLosses(held, 1000)).toEqual({ deep: 2, small: 10 });
    expect(planLosses(held, 0)).toEqual({});
  });
});
