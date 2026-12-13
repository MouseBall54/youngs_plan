import { memo, type PointerEvent, type ReactNode, useMemo, useRef } from "react";
import { signedChartTicks, timelineChartYAxisTicks } from "./chartScale";
import type { HistoryChange } from "./insights";
import type { AssetType, HistoryPoint } from "./types";
import { assetLabels, formatAxisKrw, formatDisplayDate, formatKrw, formatSignedKrw, gainClass, historyRangeDays, shiftDate, typeColors } from "./format";

export function historyPointsForRange<T extends { date: string }>(points: T[], targetDate: string, range: string) {
  if (range === "all") return points;

  const days = historyRangeDays(range);
  const startDate = shiftDate(targetDate, -(days - 1));
  return points.filter((point) => point.date >= startDate && point.date <= targetDate);
}

export const width = 340;
export const height = 200;
export const left = 46;
export const right = 8;
export const top = 10;
export const bottom = 8;
export const plotWidth = width - left - right;

/** The frame these charts share: y-axis lines, and picking a column by finger, mouse or arrow keys. */
export function ChartFrame({
  label,
  ticks,
  formatTick = formatAxisKrw,
  toY,
  dates,
  activeIndex,
  indexAt,
  followsPointer = false,
  isUpdating,
  onPick,
  children
}: {
  label: string;
  ticks: number[];
  formatTick?: (value: number) => string;
  toY: (value: number) => number;
  dates: Array<{ date: string }>;
  activeIndex: number;
  indexAt: (x: number) => number;
  followsPointer?: boolean;
  isUpdating: boolean;
  /** Null once the chart is left. */
  onPick: (index: number | null) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const pick = (index: number) => onPick(Math.max(0, Math.min(dates.length - 1, index)));

  function pickAt(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    pick(indexAt(((event.clientX - rect.left) / rect.width) * width));
  }

  return (
    <div
      ref={ref}
      className={`chartWrap${isUpdating ? " isUpdating" : ""}`}
      aria-busy={isUpdating}
      aria-label={`${label}. 좌우 화살표로 시점을 옮길 수 있습니다.`}
      role="group"
      tabIndex={0}
      onBlur={() => onPick(null)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        pick(activeIndex + (event.key === "ArrowRight" ? 1 : -1));
      }}
    >
      {isUpdating && <span className="chartUpdateBadge">업데이트 중</span>}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label}
        onPointerDown={(event) => {
          ref.current?.focus({ preventScroll: true });
          pickAt(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons > 0 || (followsPointer && event.pointerType === "mouse")) pickAt(event);
        }}
        onPointerLeave={() => {
          if (document.activeElement !== ref.current) onPick(null);
        }}
      >
        <g className="chartGrid">
          {ticks.map((tick) => (
            <g className="chartYAxisTick" key={tick}>
              <line className={tick === 0 ? "zero" : undefined} x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} />
              <text x="2" y={toY(tick)} dominantBaseline="middle">
                {formatTick(tick)}
              </text>
            </g>
          ))}
        </g>
        {children}
      </svg>
      <div className="chartAxis trendAxis">
        {chartAxisPoints(dates).map((point) => (
          <span key={point.date}>{point.date.replaceAll("-", ".")}</span>
        ))}
      </div>
    </div>
  );
}

export const yScale = (ticks: number[]) => {
  const min = ticks[0];
  const span = ticks[ticks.length - 1] - min;
  return (value: number) => height - bottom - ((value - min) / span) * (height - top - bottom);
};

/** Value by day. For one asset type its cost is drawn too, so money put in can be told from gains. Picking a day shows its amounts below. */
export const TrendChart = memo(function TrendChart({
  points,
  type,
  pickedDate,
  isUpdating,
  onPickDate
}: {
  points: HistoryPoint[];
  /** Null for a total of several types. */
  type: AssetType | null;
  pickedDate: string | null;
  isUpdating: boolean;
  onPickDate: (date: string | null) => void;
}) {
  const drawing = useMemo(() => {
    const values = points.map((point) => point.totalValueKrw);
    const costs = type ? points.map((point) => point.totalCostKrw) : [];
    const ticks = timelineChartYAxisTicks([...values, ...costs]);
    const toY = yScale(ticks);
    const toX = (index: number) => left + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
    const line = (amounts: number[]) => amounts.map((amount, index) => `${toX(index).toFixed(1)},${toY(amount).toFixed(1)}`).join(" ");
    return { ticks, toX, toY, valueLine: line(values), costLine: line(costs) };
  }, [points, type]);

  if (points.length === 0) return <ChartEmpty isUpdating={isUpdating} />;

  const { ticks, toX, toY, valueLine, costLine } = drawing;
  const pickedIndex = points.findIndex((point) => point.date === pickedDate);
  const activeIndex = pickedIndex < 0 ? points.length - 1 : pickedIndex;
  const active = points[activeIndex];
  // Not gainKrw, which also counts what was already sold and paid out.
  const unrealizedKrw = active.totalValueKrw - active.totalCostKrw;
  const stroke = type ? { stroke: typeColors[type] } : undefined;

  return (
    <>
      <ChartFrame
        label={`${type ? assetLabels[type] : "총액"} 추이 그래프`}
        ticks={ticks}
        toY={toY}
        dates={points}
        activeIndex={activeIndex}
        indexAt={(x) => Math.round(((x - left) / plotWidth) * (points.length - 1))}
        followsPointer
        isUpdating={isUpdating}
        onPick={(index) => onPickDate(index === null ? null : points[index].date)}
      >
        {type && <polyline className="costLine" points={costLine} />}
        <polyline className="totalLine" points={valueLine} style={stroke} />
        {pickedIndex >= 0 && <line className="trendCursor" x1={toX(activeIndex)} x2={toX(activeIndex)} y1={top} y2={height - bottom} />}
        <circle className="activeTotalPoint" cx={toX(activeIndex)} cy={toY(active.totalValueKrw)} r="3.5" style={stroke} />
      </ChartFrame>
      <dl className="trendFigures">
        <div className="trendTotal">
          <dt>{formatDisplayDate(active.date)}</dt>
          <dd>{formatKrw(active.totalValueKrw)}</dd>
        </div>
        {type ? (
          <>
            <div>
              <dt>
                <i className="costDash" />
                원금
              </dt>
              <dd>{formatKrw(active.totalCostKrw)}</dd>
            </div>
            <div>
              <dt>평가 손익</dt>
              <dd className={gainClass(unrealizedKrw)}>{formatSignedKrw(unrealizedKrw)}</dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>누적 손익</dt>
              <dd className={gainClass(active.totalIncomeKrw)}>{formatSignedKrw(active.totalIncomeKrw)}</dd>
            </div>
            <div>
              <dt>현금화 가능</dt>
              <dd>{formatKrw(active.liquidValueKrw)}</dd>
            </div>
          </>
        )}
      </dl>
    </>
  );
});

/** Each month's change, split into money moved and investment profit. */
export const MonthChart = memo(function MonthChart({
  months,
  activeIndex,
  isUpdating,
  onPick
}: {
  months: HistoryChange[];
  activeIndex: number;
  isUpdating: boolean;
  onPick: (index: number) => void;
}) {
  if (months.length === 0) return <ChartEmpty isUpdating={isUpdating} />;

  const ticks = signedChartTicks(
    months.flatMap((month) => [Math.max(0, month.flowKrw) + Math.max(0, month.profitKrw), Math.min(0, month.flowKrw) + Math.min(0, month.profitKrw)])
  );
  const toY = yScale(ticks);
  const slot = plotWidth / months.length;
  const barWidth = Math.min(22, slot * 0.7);
  const bar = (from: number, to: number, className: string) => (
    <rect className={className} width={barWidth} y={toY(Math.max(from, to))} height={Math.abs(toY(from) - toY(to))} />
  );

  return (
    <>
      <ChartFrame
        label="월별 자산 변화 그래프"
        ticks={ticks}
        toY={toY}
        dates={months.map((month) => ({ date: month.now.date.slice(0, 7) }))}
        activeIndex={activeIndex}
        indexAt={(x) => Math.floor((x - left) / slot)}
        isUpdating={isUpdating}
        onPick={(index) => index !== null && onPick(index)}
      >
        <rect className="monthCursor" x={left + activeIndex * slot} y={top} width={slot} height={height - top - bottom} />
        {months.map((month, index) => {
          // Same direction: the profit sits on top of the money moved.
          const start = month.flowKrw * month.profitKrw > 0 ? month.flowKrw : 0;
          return (
            <g key={month.now.date} transform={`translate(${left + index * slot + (slot - barWidth) / 2} 0)`}>
              {bar(0, month.flowKrw, "flowBar")}
              {bar(start, start + month.profitKrw, month.profitKrw < 0 ? "lossBar" : "gainBar")}
            </g>
          );
        })}
      </ChartFrame>
      <div className="chartLegend">
        <span>
          <i className="flowDot" />
          넣고 뺀 돈
        </span>
        <span>
          <i className="gainDot" />
          투자 이익
        </span>
        <span>
          <i className="lossDot" />
          투자 손실
        </span>
      </div>
    </>
  );
});

export function ChartEmpty({ isUpdating }: { isUpdating: boolean }) {
  return (
    <div className="chartWrap" aria-busy={isUpdating}>
      <span className="emptyText">{isUpdating ? "추이 데이터를 불러오는 중입니다." : "표시할 추이 데이터가 없습니다."}</span>
    </div>
  );
}

export function chartAxisPoints(points: Array<{ date: string }>) {
  if (points.length === 0) {
    return [];
  }

  const middleIndex = Math.floor((points.length - 1) / 2);
  return [
    { date: points[0].date, align: "start" },
    { date: points[middleIndex].date, align: "middle" },
    { date: points[points.length - 1].date, align: "end" }
  ].filter((point, index, all) => all.findIndex((item) => item.date === point.date) === index);
}

export function chartYAxisTicks(maxValue: number, count = 5) {
  const tickCount = Math.max(2, count);
  const safeMax = Math.max(1, maxValue);
  const roughStep = safeMax / (tickCount - 1);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  const multiplier = normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 2.5 ? 2.5 : normalizedStep <= 5 ? 5 : 10;
  const step = multiplier * magnitude;

  return Array.from({ length: tickCount }, (_, index) => ({
    value: step * index
  }));
}

export function visibleTimelineMarkerIndexes(length: number, activeIndex: number | null) {
  if (length <= 30) {
    return Array.from({ length }, (_, index) => index);
  }

  const indexes = new Set<number>();
  if (length <= 120) {
    const step = Math.ceil(length / 30);
    for (let index = 0; index < length; index += step) {
      indexes.add(index);
    }
  }

  indexes.add(0);
  indexes.add(length - 1);
  if (activeIndex !== null) indexes.add(activeIndex);

  return [...indexes].sort((a, b) => a - b);
}
