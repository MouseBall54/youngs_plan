import { useEffect, useId, useMemo, useState } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { fetchHoldingHistories } from "./api";
import { formatNativeAmount } from "./assetRows";
import { timelineChartYAxisTicks } from "./chartScale";
import { formatAxisKrw, formatDisplayDate, formatSignedPercent, gainClass, nativeTransactionAmount, rangeLabels } from "./format";
import { dayMarkers, holdingKey, holdingOptions, holdingPoints, type TradeKind, tradeKey } from "./holdingChart";
import { TradeSymbol, tradeText } from "./StockChart";
import { bottom, ChartEmpty, ChartFrame, height, historyPointsForRange, left, plotWidth, right, top, width, yScale } from "./TimelineChart";
import type { AssetTransaction, AssetType, HoldingHistories, Summary } from "./types";
import { Segmented } from "./ui";

const kindLabels: Record<TradeKind, string> = { buy: "매수", sell: "매도", dividend: "배당·이자" };
const allStocks = "all";

type Props = {
  /** Reloads the chart whenever the figures of the screen do. */
  summary: Summary;
  /** Empty for every type. */
  types: AssetType[];
  accountId: string | null;
  transactions: AssetTransaction[];
  showKrwForUsd: boolean;
};

/** Beside the list where there is room; on a phone folded above it, and loaded once opened. */
export function HoldingChart(props: Props) {
  const [isOpen, setIsOpen] = useState(() => window.matchMedia("(min-width: 1000px)").matches);
  return (
    <details className="holdingChart" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>평가액과 원금 그래프</summary>
      {isOpen && <HoldingChartBody {...props} />}
    </details>
  );
}

/** Value against cost of the stocks and bonds in view, together or one at a time, with their trades on the line. */
function HoldingChartBody({ summary, types, accountId, transactions, showKrwForUsd }: Props) {
  const [histories, setHistories] = useState<HoldingHistories | null>(null);
  const [error, setError] = useState("");
  const [pickedStock, setPickedStock] = useState(allStocks);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [range, setRange] = useState("1y");
  const clipId = useId();
  const { date } = summary;

  useEffect(() => {
    let isCurrent = true;
    setError("");
    fetchHoldingHistories(date)
      .then((result) => isCurrent && setHistories(result))
      .catch((reason) => isCurrent && setError(reason instanceof Error ? reason.message : "종목별 추이를 불러오지 못했습니다."));
    return () => {
      isCurrent = false;
    };
  }, [summary, date]);

  const inView = useMemo(
    () => (histories?.holdings ?? []).filter((item) => (types.length === 0 || types.includes(item.type)) && (accountId === null || item.accountId === accountId)),
    [histories, types, accountId]
  );
  const options = useMemo(() => holdingOptions(inView), [inView]);
  // A stock outside the picked types or account is not in the list any more.
  const stock = options.some((option) => option.key === pickedStock) ? pickedStock : allStocks;
  const shown = useMemo(() => inView.filter((item) => stock === allStocks || holdingKey(item) === stock), [inView, stock]);
  const isNative = !showKrwForUsd && shown.length > 0 && shown.every((item) => item.currency === "USD");
  const points = useMemo(() => historyPointsForRange(holdingPoints(histories?.dates ?? [], shown, isNative), date, range), [histories, shown, isNative, date, range]);
  const markers = useMemo(() => {
    const keys = new Set(shown.map(holdingKey));
    const trades = transactions.filter((item) => keys.has(tradeKey(item)) && (accountId === null || item.accountId === accountId));
    return dayMarkers(trades, points.map((point) => point.date));
  }, [transactions, shown, accountId, points]);

  if (histories !== null && inView.length === 0) return <span className="emptyText">그래프로 볼 종목이 없습니다.</span>;

  const money = (value: number) => formatNativeAmount(value, isNative ? "USD" : "KRW");
  const ticks = timelineChartYAxisTicks(points.flatMap((point) => [point.value, point.cost]));
  const toY = yScale(ticks);
  const toX = (index: number) => left + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
  const line = (pick: (point: (typeof points)[number]) => number) => points.map((point, index) => `${toX(index).toFixed(1)},${toY(pick(point)).toFixed(1)}`);
  const valueLine = line((point) => point.value);
  const costLine = line((point) => point.cost);
  const gapArea = [...valueLine, ...[...costLine].reverse()].join(" ");
  const pickedIndex = points.findIndex((point) => point.date === pickedDate);
  const activeIndex = pickedIndex < 0 ? points.length - 1 : pickedIndex;
  const active = points[activeIndex];
  const gain = active ? active.value - active.cost : 0;
  const activeTrades = pickedIndex < 0 ? [] : markers.filter((marker) => marker.index === pickedIndex).flatMap((marker) => marker.trades.map((trade) => ({ kind: marker.kind, trade })));

  function indexAt(x: number) {
    // A finger covers several days: a trade close by is what it aims at.
    const nearest = [...markers].sort((a, b) => Math.abs(toX(a.index) - x) - Math.abs(toX(b.index) - x))[0];
    return nearest && Math.abs(toX(nearest.index) - x) < 4 ? nearest.index : Math.round(((x - left) / plotWidth) * (points.length - 1));
  }

  return (
    <>
      <Selector
        label="그래프로 볼 종목"
        isLabelHidden
        htmlName="chartStock"
        hasSearch
        searchPlaceholder="종목 검색"
        value={stock}
        options={[
          { value: allStocks, label: `모든 종목 ${options.length}개` },
          ...options.map((option) => ({ value: option.key, label: option.valueKrw > 0 ? option.name : `${option.name} · 모두 매도` }))
        ]}
        onChange={(value) => {
          setPickedStock(value);
          setPickedDate(null);
        }}
      />
      {error && <span className="emptyText" role="alert">{error}</span>}
      {!error && points.length === 0 && <ChartEmpty isUpdating={histories === null} />}
      {points.length > 0 && (
        <>
          <ChartFrame
            label="평가액과 원금 추이, 매매 지점"
            ticks={ticks}
            formatTick={isNative ? (value) => `$${value.toLocaleString("en-US")}` : formatAxisKrw}
            toY={toY}
            dates={points}
            activeIndex={activeIndex}
            indexAt={indexAt}
            followsPointer
            isUpdating={false}
            onPick={(index) => setPickedDate(index === null ? null : points[index].date)}
          >
            <clipPath id={`${clipId}gain`}>
              <polygon points={[...costLine, `${width - right},0`, `${left},0`].join(" ")} />
            </clipPath>
            <clipPath id={`${clipId}loss`}>
              <polygon points={[...costLine, `${width - right},${height}`, `${left},${height}`].join(" ")} />
            </clipPath>
            <polygon className="gainArea" points={gapArea} clipPath={`url(#${clipId}gain)`} />
            <polygon className="lossArea" points={gapArea} clipPath={`url(#${clipId}loss)`} />
            <polyline className="principalLine" points={costLine.join(" ")} />
            <polyline className="totalLine" points={valueLine.join(" ")} />
            {pickedIndex >= 0 && <line className="trendCursor" x1={toX(activeIndex)} x2={toX(activeIndex)} y1={top} y2={height - bottom} />}
            {markers.map((marker) => {
              const x = toX(marker.index);
              const y = toY(points[marker.index].value);
              const className = `tradeMarker ${marker.kind}${marker.index === pickedIndex ? " active" : ""}`;
              // Dividends do not move the line, so they sit along the bottom.
              return marker.kind === "dividend" ? (
                <circle key={`${marker.index}-dividend`} className={className} cx={x} cy={height - bottom} r="2.8" />
              ) : (
                <path key={`${marker.index}-${marker.kind}`} className={className} d={marker.kind === "buy" ? "M0 1 4 8H-4Z" : "M0 -1 4 -8H-4Z"} transform={`translate(${x} ${y})`} />
              );
            })}
            {pickedIndex >= 0 && <circle className="activeTotalPoint" cx={toX(activeIndex)} cy={toY(active.value)} r="3" />}
          </ChartFrame>
          <div className="chartLegend">
            <span>
              <i className="valueKey" />
              평가액
            </span>
            <span>
              <i className="principalKey" />
              원금
            </span>
            {(Object.keys(kindLabels) as TradeKind[])
              .filter((kind) => markers.some((marker) => marker.kind === kind))
              .map((kind) => (
                <span key={kind}>
                  <KindSymbol kind={kind} /> {kindLabels[kind]} {markers.reduce((sum, marker) => sum + (marker.kind === kind ? marker.trades.length : 0), 0)}건
                </span>
              ))}
          </div>
          <Segmented label="추이 기간" options={rangeLabels} value={range} onChange={setRange} />
          <dl className="trendFigures">
            <div className="trendTotal">
              <dt>{formatDisplayDate(active.date)} 평가액</dt>
              <dd>{money(active.value)}</dd>
            </div>
            <div>
              <dt>원금</dt>
              <dd>{money(active.cost)}</dd>
            </div>
            <div>
              <dt>평가 손익</dt>
              <dd className={gainClass(gain)}>
                {gain > 0 ? "+" : ""}
                {money(gain)}
                {active.cost > 0 && ` · ${formatSignedPercent((gain / active.cost) * 100)}`}
              </dd>
            </div>
          </dl>
          <ul className="holdingTrades">
            {pickedIndex < 0 && <li>그래프를 짚으면 그날의 금액과 매매가 나옵니다.</li>}
            {pickedIndex >= 0 && activeTrades.length === 0 && <li>이날은 매매가 없습니다.</li>}
            {activeTrades.map(({ kind, trade }) => (
              <li key={trade.id}>
                <KindSymbol kind={kind} />
                <span>
                  <b>{trade.assetName}</b>{" "}
                  {kind === "dividend"
                    ? `${trade.assetType === "bond" ? "이자" : "배당"} ${formatNativeAmount(nativeTransactionAmount(trade), trade.currency)}`
                    : tradeText(trade, (value) => formatNativeAmount(value, trade.currency))}
                  <small>{trade.accountName}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function KindSymbol({ kind }: { kind: TradeKind }) {
  if (kind !== "dividend") return <TradeSymbol side={kind} />;
  return (
    <svg className="tradeSymbol" viewBox="0 0 12 10" aria-hidden="true">
      <circle className="tradeMarker dividend" cx="6" cy="5" r="4" />
    </svg>
  );
}
