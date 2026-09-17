export type ChartYAxisTick = {
  value: number;
};

export function timelineChartYAxisTicks(maxValue: number, count = 5, paddingRatio = 0.15): ChartYAxisTick[] {
  const tickCount = Math.max(2, count);
  const safeMax = Number.isFinite(maxValue) ? Math.max(0, maxValue) : 0;
  const paddedMax = Math.max(1, safeMax * (1 + paddingRatio));
  const step = paddedMax / (tickCount - 1);

  return Array.from({ length: tickCount }, (_, index) => ({
    value: step * index
  }));
}
