import { KeyboardEvent, memo, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { timelineChartYAxisTicks } from "./chartScale";
import type { HistoryPoint } from "./types";
import { compactKrw, compactSignedKrw, formatAxisKrw, formatDisplayDate, historyRangeDays, shiftDate, today } from "./format";

export function historyPointsForRange(points: HistoryPoint[], targetDate: string, range: string) {
  if (range === "all") return points;

  const days = historyRangeDays(range);
  const startDate = shiftDate(targetDate, -(days - 1));
  return points.filter((point) => point.date >= startDate && point.date <= targetDate);
}

export const TimelineChart = memo(function TimelineChart({
  points,
  figure,
  basisDate,
  isUpdating = false
}: {
  points: HistoryPoint[];
  figure: "totalValueKrw" | "liquidValueKrw";
  basisDate: string;
  isUpdating?: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const width = 340;
  const height = 170;
  const leftPadding = 46;
  const rightPadding = 14;
  const topPadding = 16;
  const bottomPadding = 24;
  const chartBottom = height - bottomPadding;
  const chartData = useMemo(() => {
    const yTicks = timelineChartYAxisTicks(points.map((point) => point[figure]));
    const minValue = yTicks[0];
    const maxValue = yTicks[yTicks.length - 1];
    const xStep = points.length > 1 ? (width - leftPadding - rightPadding) / (points.length - 1) : 0;
    const toX = (index: number) => (points.length > 1 ? leftPadding + index * xStep : (leftPadding + width - rightPadding) / 2);
    const toY = (value: number) => chartBottom - ((value - minValue) / (maxValue - minValue)) * (chartBottom - topPadding);
    const linePoints = points.map((point, index) => [toX(index), toY(point[figure])]);

    const todayIndex = points.filter((point) => point.date <= today).length - 1;
    const hasFuture = todayIndex >= 0 && todayIndex < points.length - 1;
    const pastEnd = hasFuture ? todayIndex + 1 : points.length;
    const toLine = (line: number[][]) => line.map(([x, y]) => `${x},${y}`).join(" ");

    return {
      yTicks,
      xStep,
      toX,
      toY,
      line: toLine(linePoints.slice(0, pastEnd)),
      futureLine: hasFuture ? toLine(linePoints.slice(todayIndex)) : "",
      todayX: hasFuture ? toX(todayIndex) : null,
      legendPoint: points.filter((point) => point.date <= basisDate).at(-1) ?? points[points.length - 1],
      axisPoints: chartAxisPoints(points)
    };
  }, [chartBottom, leftPadding, rightPadding, topPadding, width, points, figure, basisDate]);
  const { yTicks, xStep, toX, toY, line, futureLine, todayX, legendPoint, axisPoints } = chartData;
  const activePoint = activeIndex === null ? null : points[activeIndex];
  const activeX = activeIndex === null ? 0 : toX(activeIndex);
  const labelX = activeX > width / 2 ? activeX - 120 : activeX + 8;
  const markerIndexes = useMemo(() => visibleTimelineMarkerIndexes(points.length, activeIndex), [points.length, activeIndex]);

  useEffect(() => {
    setActiveIndex((current) => (current !== null && current >= points.length ? null : current));
  }, [points.length]);

  function moveActivePoint(delta: number) {
    setActiveIndex((current) => {
      if (points.length === 0) return null;
      const baseIndex = current ?? (delta > 0 ? -1 : points.length);
      return Math.max(0, Math.min(points.length - 1, baseIndex + delta));
    });
  }

  function handleChartKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    moveActivePoint(event.key === "ArrowRight" ? 1 : -1);
  }

  function selectPoint(event: PointerEvent<SVGSVGElement>, shouldFocus = false) {
    if (points.length === 0) return;
    if (shouldFocus) chartRef.current?.focus({ preventScroll: true });
    const rect = event.currentTarget.getBoundingClientRect();
    const chartRight = width - rightPadding;
    const x = Math.max(leftPadding, Math.min(chartRight, ((event.clientX - rect.left) / rect.width) * width));
    const index = points.length > 1 ? Math.round((x - leftPadding) / (xStep || 1)) : 0;
    setActiveIndex(Math.max(0, Math.min(points.length - 1, index)));
  }

  if (points.length === 0) {
    return (
      <div className="chartWrap chartWrapEmpty" aria-busy={isUpdating}>
        <span className="emptyText">{isUpdating ? "추이 데이터를 불러오는 중입니다." : "표시할 추이 데이터가 없습니다."}</span>
      </div>
    );
  }

  return (
    <div
      ref={chartRef}
      className={`chartWrap${isUpdating ? " isUpdating" : ""}`}
      aria-busy={isUpdating}
      aria-label="자산 추이 그래프. 좌우 화살표로 선택 시점을 이동할 수 있습니다."
      onBlur={() => setActiveIndex(null)}
      onKeyDown={handleChartKeyDown}
      role="group"
      tabIndex={0}
    >
      {isUpdating && <span className="chartUpdateBadge">업데이트 중</span>}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="자산 추이 그래프"
        onPointerDown={(event) => selectPoint(event, true)}
        onPointerMove={(event) => {
          if (event.pointerType === "touch" && event.buttons === 0) return;
          selectPoint(event);
        }}
        onPointerLeave={() => {
          if (document.activeElement !== chartRef.current) setActiveIndex(null);
        }}
      >
        <g className="chartGrid">
          {yTicks.map((tick, index) => (
            <g className="chartYAxisTick" key={`${tick}-${index}`}>
              <line x1={leftPadding} x2={width - rightPadding} y1={toY(tick)} y2={toY(tick)} />
              <text x="4" y={toY(tick)} dominantBaseline="middle">
                {formatAxisKrw(tick)}
              </text>
            </g>
          ))}
        </g>
        <polyline points={line} className="totalLine" vectorEffect="non-scaling-stroke" />
        {todayX !== null && (
          <g className="chartFuture">
            <polyline points={futureLine} className="totalLine" vectorEffect="non-scaling-stroke" />
            <line x1={todayX} x2={todayX} y1={topPadding} y2={chartBottom} vectorEffect="non-scaling-stroke" />
            <text x={todayX} y={topPadding - 5} textAnchor="middle">
              오늘
            </text>
          </g>
        )}
        {markerIndexes.map((index) => {
          const point = points[index];
          return <circle className="chartMarker" key={point.date} cx={toX(index)} cy={toY(point[figure])} r="1.7" />;
        })}
        {activePoint && (
          <g className="chartTooltip">
            <line x1={activeX} x2={activeX} y1={topPadding} y2={chartBottom} vectorEffect="non-scaling-stroke" />
            <circle className="activeTotalPoint" cx={activeX} cy={toY(activePoint[figure])} r="4.2" />
            <rect x={labelX} y="12" width="112" height="72" rx="8" />
            <text className="tooltipDate" x={labelX + 9} y="29">
              {formatDisplayDate(activePoint.date)}
              {activePoint.date > today ? " 예상" : ""}
            </text>
            <text x={labelX + 9} y="47">
              전체 {compactKrw(activePoint.totalValueKrw)}
            </text>
            <text x={labelX + 9} y="62">
              현금화 {compactKrw(activePoint.liquidValueKrw)}
            </text>
            <text x={labelX + 9} y="77">
              손익 {compactSignedKrw(activePoint.totalIncomeKrw ?? activePoint.gainKrw)}
            </text>
          </g>
        )}
      </svg>
      <div className="chartAxis">
        {axisPoints.map((point) => (
          <span key={`${point.date}-${point.align}`} className={point.align}>
            {formatDisplayDate(point.date)}
          </span>
        ))}
      </div>
      <div className="chartLegend">
        <span>{formatDisplayDate(legendPoint.date)} 기준</span>
        <span>
          전체 {compactKrw(legendPoint.totalValueKrw)}
        </span>
        <span>
          현금화 가능 {compactKrw(legendPoint.liquidValueKrw)}
        </span>
        <span>누적 손익 {compactSignedKrw(legendPoint.totalIncomeKrw ?? legendPoint.gainKrw)}</span>
      </div>
      {todayX !== null && <p className="chartNote">점선은 지금 자산이 그대로라고 가정하고 제한 해제일만 반영한 예상입니다.</p>}
    </div>
  );
});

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
