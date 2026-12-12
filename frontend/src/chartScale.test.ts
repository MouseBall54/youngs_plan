import { describe, expect, it } from "vitest";
import { timelineChartYAxisTicks } from "./chartScale";

describe("timeline chart y-axis ticks", () => {
  it("caps the top tick at the visible maximum plus 15 percent", () => {
    const ticks = timelineChartYAxisTicks(470_000_000);

    expect(ticks).toHaveLength(5);
    expect(ticks.at(-1)?.value).toBeCloseTo(540_500_000, 0);
    expect(ticks.at(-1)?.value).toBeLessThan(600_000_000);
  });

  it("keeps zero or invalid data safe for rendering", () => {
    expect(timelineChartYAxisTicks(0).map((tick) => Number.isFinite(tick.value))).toEqual([true, true, true, true, true]);
    expect(timelineChartYAxisTicks(Number.NaN).at(-1)?.value).toBe(1);
  });

  it("keeps the first tick at zero for baseline alignment", () => {
    expect(timelineChartYAxisTicks(100_000_000)[0].value).toBe(0);
  });
});
