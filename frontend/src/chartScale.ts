/** Round ticks that frame the data closely, so a small move is still visible. Starts at 0 only when the data comes near it. */
export function timelineChartYAxisTicks(values: number[], intervals = 4): number[] {
  const finite = values.filter(Number.isFinite);
  const max = Math.max(1, ...finite);
  const min = Math.max(0, Math.min(max, ...finite));
  // A nearly flat line must not be blown up into a mountain range.
  const span = Math.max(max - min, max * 0.02);
  const rough = span / intervals;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((multiplier) => multiplier * magnitude >= rough)! * magnitude;
  const first = Math.floor(min / step);
  const last = Math.max(first + 1, Math.ceil(max / step));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

/** Round ticks around 0 for bars that go both ways. */
export function signedChartTicks(values: number[], intervals = 4): number[] {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const rough = Math.max(1, max - min) / intervals;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((multiplier) => multiplier * magnitude >= rough)! * magnitude;
  const first = Math.floor(min / step);
  const last = Math.max(first + 1, Math.ceil(max / step));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}
