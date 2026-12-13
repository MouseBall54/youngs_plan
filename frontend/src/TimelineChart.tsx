import { memo, type PointerEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { signedChartTicks, timelineChartYAxisTicks } from "./chartScale";
import type { HistoryChange } from "./insights";
import type { AssetType, HistoryPoint } from "./types";
import { assetLabels, formatAxisKrw, formatDisplayDate, formatKrw, formatSignedKrw, gainClass, historyRangeDays, shiftDate, typeColors } from "./format";

export function historyPointsForRange(points: HistoryPoint[], targetDate: string, range: string) {
  if (range === "all") return points;

  const days = historyRangeDays(range);
  const startDate = shiftDate(targetDate, -(days - 1));
  return points.filter((point) => point.date >= startDate && point.date <= targetDate);
}

const width = 340;
const height = 200;
const left = 46;
const right = 8;
const top = 10;
const bottom = 8;
const plotWidth = width - left - right;

/** The frame both charts share: y-axis lines, and picking a column by finger, mouse or arrow keys. */
function ChartFrame({
  label,
  ticks,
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
                {formatAxisKrw(tick)}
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

const yScale = (ticks: number[]) => {
  const min = ticks[0];
  const span = ticks[ticks.length - 1] - min;
  return (value: number) => height - bottom - ((value - min) / span) * (height - top - bottom);
};

/** Total assets by day: one line, or a band for each asset type. Picking a day shows its amounts below. */
export const TrendChart = memo(function TrendChart({ points, isByType, isUpdating }: { points: HistoryPoint[]; isByType: boolean; isUpdating: boolean }) {
  const [pickedIndex, setPickedIndex] = useState<number | null>(null);
  const drawing = useMemo(() => {
    const types = (Object.keys(typeColors) as AssetType[]).filter((type) => points.some((point) => point.byType[type]));
    const totals = points.map((point) => point.totalValueKrw);
    const ticks = isByType ? signedChartTicks(totals) : timelineChartYAxisTicks(totals);
    const toY = yScale(ticks);
    const toX = (index: number) => left + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
    const coordinates = (values: number[]) => values.map((value, index) => `${toX(index).toFixed(1)},${toY(value).toFixed(1)}`);
    let floor = points.map(() => 0);
    const bands = isByType
      ? types.map((type) => {
          const ceiling = points.map((point, index) => floor[index] + (point.byType[type] ?? 0));
          const band = { type, points: [...coordinates(ceiling), ...coordinates(floor).reverse()].join(" ") };
          floor = ceiling;
          return band;
        })
      : [];
    return { types, ticks, toX, toY, bands, line: coordinates(totals).join(" ") };
  }, [points, isByType]);

  if (points.length === 0) return <ChartEmpty isUpdating={isUpdating} />;

  const { types, ticks, toX, toY, bands, line } = drawing;
  const activeIndex = Math.min(pickedIndex ?? points.length - 1, points.length - 1);
  const active = points[activeIndex];
  const figures = isByType
    ? types.map((type) => ({ label: assetLabels[type], value: active.byType[type] ?? 0, color: typeColors[type] }))
    : [
        { label: "누적 손익", value: active.totalIncomeKrw, signed: true },
        { label: "현금화 가능", value: active.liquidValueKrw }
      ];

  return (
    <>
      <ChartFrame
        label={isByType ? "자산별 추이 그래프" : "총자산 추이 그래프"}
        ticks={ticks}
        toY={toY}
        dates={points}
        activeIndex={activeIndex}
        indexAt={(x) => Math.round(((x - left) / plotWidth) * (points.length - 1))}
        followsPointer
        isUpdating={isUpdating}
        onPick={setPickedIndex}
      >
        {bands.map((band) => (
          <polygon className="trendBand" key={band.type} points={band.points} fill={typeColors[band.type]} />
        ))}
        {!isByType && <polyline className="totalLine" points={line} />}
        {pickedIndex !== null && <line className="trendCursor" x1={toX(activeIndex)} x2={toX(activeIndex)} y1={top} y2={height - bottom} />}
        {(pickedIndex !== null || !isByType) && <circle className="activeTotalPoint" cx={toX(activeIndex)} cy={toY(active.totalValueKrw)} r="3.5" />}
      </ChartFrame>
      <dl className="trendFigures">
        <div className="trendTotal">
          <dt>{formatDisplayDate(active.date)}</dt>
          {pickedIndex !== null && <dd>{formatKrw(active.totalValueKrw)}</dd>}
        </div>
        {figures.map((figure) => (
          <div key={figure.label}>
            <dt>
              {"color" in figure && <i style={{ background: figure.color }} />}
              {figure.label}
            </dt>
            <dd className={"signed" in figure ? gainClass(figure.value) : undefined}>{"signed" in figure ? formatSignedKrw(figure.value) : formatKrw(figure.value)}</dd>
          </div>
        ))}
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
          입출금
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

function ChartEmpty({ isUpdating }: { isUpdating: boolean }) {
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
