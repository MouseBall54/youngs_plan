import { describe, expect, it } from "vitest";
import { signedChartTicks, timelineChartYAxisTicks } from "./chartScale";

describe("timeline chart y-axis ticks", () => {
  it("frames the data with round numbers instead of starting at zero", () => {
    expect(timelineChartYAxisTicks([396_000_000, 415_000_000])).toEqual([395_000_000, 400_000_000, 405_000_000, 410_000_000, 415_000_000]);
  });

  it("starts at zero when the data does", () => {
    expect(timelineChartYAxisTicks([0, 400])).toEqual([0, 100, 200, 300, 400]);
  });

  it("keeps a flat line from looking dramatic", () => {
    const ticks = timelineChartYAxisTicks([100_000_000, 100_000_001]);
    expect(ticks.at(-1)! - ticks[0]).toBeGreaterThanOrEqual(1_000_000);
  });

  it("stays safe without usable data", () => {
    for (const values of [[], [0], [Number.NaN]]) {
      const ticks = timelineChartYAxisTicks(values);
      expect(ticks.length).toBeGreaterThan(1);
      expect(ticks.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("signed chart ticks", () => {
  it("covers bars on both sides of zero, and stays safe without any", () => {
    expect(signedChartTicks([-120, 300]).map((tick) => tick + 0)).toEqual([-200, 0, 200, 400]);
    expect(signedChartTicks([]).length).toBeGreaterThan(1);
  });
});
