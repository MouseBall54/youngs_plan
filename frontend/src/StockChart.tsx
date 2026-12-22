import { createContext, type KeyboardEvent, type PointerEvent, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ChartLine } from "lucide-react";
import { Selector } from "@astryxdesign/core/Selector";
import { fetchStockDetail } from "./api";
import { AppDialog } from "./AppDialog";
import { formatNativeAmount } from "./assetRows";
import { timelineChartYAxisTicks } from "./chartScale";
import { buildOverviewCurrencyBreakdown } from "./currencySummary";
import { formatDisplayDate, formatQuantity, formatSignedKrw, formatSignedPercent, gainClass, isFixedType, nativeTransactionAmount, shiftDate, today } from "./format";
import { realizedGainDetailRow } from "./metricDetailGroups";
import { averageCostSteps, saleTotals, tradeMarkers } from "./stockTrades";
import { chartAxisPoints } from "./TimelineChart";
import type { AssetTransaction, AssetValuation, StockFigures, StockPrice } from "./types";
import { Segmented } from "./ui";

/** A stock picked somewhere on the screen. One company can have several tickers. */
export type StockPick = { name: string; tickers: string[]; accountId?: string; range?: Range; /** Shown below the chart. */ details?: ReactNode };

type StockData = { assets: AssetValuation[]; transactions: AssetTransaction[] };

const StockContext = createContext<StockData & { open: (pick: StockPick) => void }>({ assets: [], transactions: [], open: () => undefined });

/** Lets any stock name below open its price chart. */
export function StockProvider({ assets, transactions, children }: StockData & { children: ReactNode }) {
  const [pick, setPick] = useState<StockPick | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const open = (next: StockPick) => {
    setPick(next);
    setIsOpen(true);
  };

  return (
    <StockContext.Provider value={{ assets, transactions, open }}>
      {children}
      <AppDialog isOpen={isOpen} onClose={() => setIsOpen(false)} title={pick?.name ?? "종목"} subtitle="일별 종가와 매매 지점">
        {pick && (
          <>
            <StockChart key={pick.tickers.join()} {...pick} />
            {pick.details}
          </>
        )}
      </AppDialog>
    </StockContext.Provider>
  );
}

/** A stock's name, or a whole row about it, that opens the price chart. Without a ticker there is no chart to open. */
export function StockButton({ className = "", children, ...pick }: StockPick & { className?: string; children: ReactNode }) {
  const { open } = useContext(StockContext);
  if (pick.tickers.length === 0) return <div className={className}>{children}</div>;
  return (
    <button type="button" className={`stockButton ${className}`} aria-haspopup="dialog" onClick={() => open(pick)}>
      {children}
    </button>
  );
}

/** The chart icon beside a stock's name, for rows where a tap already opens something else. */
export function ChartButton(pick: StockPick) {
  const { open } = useContext(StockContext);
  if (pick.tickers.length === 0) return null;
  return (
    <button type="button" className="chartButton" aria-label={`${pick.name} 시세 그래프`} aria-haspopup="dialog" onClick={() => open(pick)}>
      <ChartLine size={18} aria-hidden="true" />
    </button>
  );
}

const rangeDays = { "3m": 90, "6m": 180, "1y": 365, "3y": 365 * 3 };
const rangeLabels = { trades: "전체", "3y": "3년", "1y": "1년", "6m": "6개월", "3m": "3개월" };
type Range = keyof typeof rangeLabels;

const sideLabels = { buy: "매수", sell: "매도" };

const width = 340;
const height = 220;
const left = 48;
const right = 12;
const top = 14;
const bottom = 14;

/** Daily closes of a stock with every buy and sale on them, and what the market pays for its earnings. */
export function StockChart({ name, tickers, accountId, range: firstRange = "trades" }: StockPick) {
  const { assets, transactions } = useContext(StockContext);
  const [ticker, setTicker] = useState(tickers[0]);
  const [account, setAccount] = useState(accountId ?? "all");
  const [range, setRange] = useState<Range>(firstRange);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [prices, setPrices] = useState<StockPrice[] | null>(null);
  const [figures, setFigures] = useState<StockFigures | null>(null);
  const [error, setError] = useState("");
  const chartRef = useRef<HTMLDivElement | null>(null);

  const held = assets.filter((asset) => asset.ticker?.toUpperCase() === ticker && (account === "all" || asset.accountId === account) && asset.valueKrw > 0);
  const lastPriceAt = assets.find((asset) => asset.ticker?.toUpperCase() === ticker)?.lastPriceAt;
  const allTrades = useMemo(
    () =>
      transactions
        .filter((item) => item.ticker?.toUpperCase() === ticker && (item.transactionType === "buy" || item.transactionType === "sell") && item.quantity && item.price)
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate)),
    [transactions, ticker]
  );
  const accounts = [...new Map(allTrades.map((trade) => [trade.accountId, trade.accountName]))];
  const trades = useMemo(() => allTrades.filter((trade) => account === "all" || trade.accountId === account), [allTrades, account]);

  useEffect(() => {
    let isCurrent = true;
    setError("");
    fetchStockDetail(ticker)
      .then((result) => {
        if (!isCurrent) return;
        setPrices(result.prices);
        setFigures(result.figures);
      })
      .catch((reason) => isCurrent && setError(reason instanceof Error ? reason.message : "시세를 불러오지 못했습니다."));
    return () => {
      isCurrent = false;
    };
  }, [ticker, lastPriceAt]);

  const firstTrade = trades.at(-1)?.transactionDate;
  const startDate = range === "trades" ? (firstTrade ? shiftDate(firstTrade, -30) : "") : shiftDate(today, -rangeDays[range]);
  const points = useMemo(() => (prices ?? []).filter((point) => point.date >= startDate), [prices, startDate]);
  const markers = useMemo(() => tradeMarkers(trades, points.map((point) => point.date)), [trades, points]);
  const costSteps = useMemo(() => averageCostSteps(trades, points.map((point) => point.date)), [trades, points]);

  const currency = prices?.[0]?.currency ?? held[0]?.currency ?? "KRW";
  const money = (value: number) => formatNativeAmount(value, currency);
  const quantity = held.reduce((sum, asset) => sum + (asset.quantity ?? 0), 0);
  const breakdown = buildOverviewCurrencyBreakdown(held);
  const cost = currency === "USD" ? breakdown.usd.costNative : breakdown.krw.costKrw;
  const averageCost = quantity > 0 ? cost / quantity : null;
  const returnRate = currency === "USD" ? breakdown.usd.gainRateNative : breakdown.krw.gainRate;

  // Once everything is sold, how it was sold matters instead of what is held.
  const sold = quantity === 0 && trades.some((trade) => trade.transactionType === "sell") ? saleTotals(trades.filter((trade) => trade.transactionType === "sell")) : null;
  const isMine = quantity > 0 || allTrades.length > 0;
  const averageSale = sold && sold.quantity > 0 ? sold.proceedsNative / sold.quantity : null;

  const ticks = timelineChartYAxisTicks([
    ...points.map((point) => point.price),
    ...markers.map((marker) => marker.price),
    ...costSteps.flatMap((step) => (step ? [step.averageCost] : []))
  ]);
  const step = points.length > 1 ? (width - left - right) / (points.length - 1) : 0;
  const toX = (index: number) => left + index * step;
  const toY = (value: number) => height - bottom - ((value - ticks[0]) / (ticks.at(-1)! - ticks[0])) * (height - top - bottom);
  // A step for each change of the average: it holds until the next trading day, and breaks while nothing is held.
  const costPath = costSteps
    .map((step, index) => {
      if (step === null) return "";
      const y = toY(step.averageCost);
      const end = toX(Math.min(index + 1, points.length - 1));
      return `${costSteps[index - 1] == null ? "M" : "L"}${toX(index)} ${y}H${end}`;
    })
    .join("");
  // A date picked before the shown range (after switching to a shorter one) counts as no pick: the latest day shows.
  const pickedIndex = activeDate === null ? -1 : points.findLastIndex((point) => point.date <= activeDate);
  const isPicked = pickedIndex >= 0;
  const activeIndex = isPicked ? pickedIndex : points.length - 1;
  const active = points[activeIndex];
  const activeStep = costSteps[activeIndex];
  const activeGain = active && activeStep ? (active.price - activeStep.averageCost) * activeStep.quantity : null;
  const latestPrice = prices?.at(-1)?.price ?? null;

  function selectAt(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width;
    // A finger covers several days: a trade close by is what it aims at.
    const trade = [...markers].sort((a, b) => Math.abs(toX(a.index) - x) - Math.abs(toX(b.index) - x))[0];
    const index = trade && Math.abs(toX(trade.index) - x) < 5 ? trade.index : Math.round((x - left) / (step || 1));
    setActiveDate(points[Math.max(0, Math.min(points.length - 1, index))]?.date ?? null);
  }

  function moveByKey(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = activeIndex + (event.key === "ArrowRight" ? 1 : -1);
    setActiveDate(points[Math.max(0, Math.min(points.length - 1, index))]?.date ?? null);
  }

  function selectTrade(trade: AssetTransaction) {
    if (trade.transactionDate < startDate) setRange("trades");
    setActiveDate(trade.transactionDate);
    chartRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  return (
    <div className="stockChart">
      {tickers.length > 1 && (
        <Segmented label="주식 종류" options={Object.fromEntries(tickers.map((item) => [item, item]))} value={ticker} onChange={(value) => {
          setPrices(null);
          setFigures(null);
          setActiveDate(null);
          setAccount("all");
          setTicker(value);
        }} />
      )}
      <dl className={isMine ? "stockFigures" : "stockFigures two"}>
        <div>
          <dt>현재가</dt>
          <dd>
            {latestPrice === null ? "-" : money(latestPrice)}
            {latestPrice !== null && averageSale !== null && <small> 판 뒤 {formatSignedPercent((latestPrice / averageSale - 1) * 100)}</small>}
          </dd>
        </div>
        {!isMine ? null : sold ? (
          <>
            <div>
              <dt>평균 매도가</dt>
              <dd>{averageSale === null ? "-" : money(averageSale)}</dd>
            </div>
            <div>
              <dt>실현손익</dt>
              <dd className={gainClass(sold.gainNative)}>
                {signedNative(sold.gainNative, currency)}
                <small> {formatSignedPercent(sold.gainRateNative)}</small>
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>평균 매수가</dt>
              <dd>{averageCost === null ? "-" : money(averageCost)}</dd>
            </div>
            <div>
              <dt>보유</dt>
              <dd>
                {quantity > 0 ? `${formatQuantity(quantity)}주` : "없음"}
                {quantity > 0 && <small className={gainClass(returnRate ?? 0)}> {formatSignedPercent(returnRate)}</small>}
              </dd>
            </div>
          </>
        )}
        {figures?.marketCap && (
          <>
            <div>
              <dt>시가총액</dt>
              <dd>{figures.marketCap}</dd>
            </div>
            <div>
              <dt>PER</dt>
              <dd>
                {figures.per ?? "-"}
                <small>최근 1년 이익</small>
              </dd>
            </div>
            <div>
              <dt>예상 PER</dt>
              <dd>
                {figures.forwardPer ?? "-"}
                <small>{figures.forwardYear ?? "전망 없음"}</small>
              </dd>
            </div>
          </>
        )}
      </dl>
      {figures?.marketCap && <small>지표는 네이버 증권과 나스닥 자료라, 위 종가로 계산한 값과 조금 다를 수 있습니다.</small>}
      <Segmented label="시세 기간" options={rangeLabels} value={range} onChange={(value) => setRange(value as Range)} />
      {accounts.length > 1 && (
        <Selector
          label="매매한 계좌"
          isLabelHidden
          value={account}
          options={[{ value: "all", label: `모든 계좌의 매매 ${allTrades.length}건` }, ...accounts.map(([id, label]) => ({ value: id, label }))]}
          onChange={setAccount}
        />
      )}
      {error && <span className="emptyText">{error}</span>}
      {!error && points.length === 0 && <span className="emptyText">{prices === null ? "시세를 불러오는 중입니다." : "이 기간에 저장된 시세가 없습니다."}</span>}
      {points.length > 0 && (
        <>
          <div className="stockChartWrap" ref={chartRef} role="group" tabIndex={0} aria-label={`${name} 일별 시세. 좌우 화살표로 날짜를 옮길 수 있습니다.`} onKeyDown={moveByKey}>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${formatDisplayDate(points[0].date)}부터 ${formatDisplayDate(points.at(-1)!.date)}까지의 종가와 매매 지점`}
              onPointerDown={selectAt}
              onPointerMove={(event) => {
                if (event.pointerType !== "touch" || event.buttons > 0) selectAt(event);
              }}
            >
              <g className="chartGrid">
                {ticks.map((tick) => (
                  <g className="chartYAxisTick" key={tick}>
                    <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} />
                    <text x="2" y={toY(tick)} dominantBaseline="middle">
                      {currency === "USD" ? "$" : ""}
                      {tick.toLocaleString("ko-KR")}
                    </text>
                  </g>
                ))}
              </g>
              {costPath && <path className="averageCostLine" d={costPath} fill="none" vectorEffect="non-scaling-stroke" />}
              <polyline className="totalLine" points={points.map((point, index) => `${toX(index)},${toY(point.price)}`).join(" ")} vectorEffect="non-scaling-stroke" />
              {isPicked && (
                <g className="chartTooltip">
                  <line x1={toX(activeIndex)} x2={toX(activeIndex)} y1={top} y2={height - bottom} vectorEffect="non-scaling-stroke" />
                  <circle className="activeTotalPoint" cx={toX(activeIndex)} cy={toY(active.price)} r="3" />
                </g>
              )}
              {markers.map((marker) => (
                <path
                  key={`${marker.index}-${marker.side}`}
                  className={`tradeMarker ${marker.side}${isPicked && marker.index === activeIndex ? " active" : ""}`}
                  // The tip touches the traded price: a buy points up at it from below, a sale down from above.
                  d={marker.side === "buy" ? "M0 0 4.5 8H-4.5Z" : "M0 0 4.5 -8H-4.5Z"}
                  transform={`translate(${toX(marker.index)} ${toY(marker.price)})`}
                />
              ))}
            </svg>
          </div>
          <div className="chartAxis stockChartAxis">
            {chartAxisPoints(points).map((point) => (
              <span key={point.date}>{formatDisplayDate(point.date)}</span>
            ))}
          </div>
          {isMine && <div className="chartLegend">
            {(["buy", "sell"] as const).map((side) => (
              <span key={side}>
                <TradeSymbol side={side} /> {sideLabels[side]} {trades.filter((trade) => trade.transactionType === side).length}건
              </span>
            ))}
            {costPath && (
              <span>
                <svg className="tradeSymbol" viewBox="0 0 12 10" aria-hidden="true">
                  <line className="averageCostLine" x1="0" x2="12" y1="5" y2="5" />
                </svg>{" "}
                평균 매수가
              </span>
            )}
          </div>}
          <p className="stockReadout">
            <strong>
              {formatDisplayDate(active.date)} 종가 {money(active.price)}
              {activeStep && ` · 평균 매수가 ${money(activeStep.averageCost)}`}
            </strong>
            {activeStep && activeGain !== null && (
              <span className={gainClass(activeGain)}>
                {formatQuantity(activeStep.quantity)}주 평가손익 {signedNative(activeGain, currency)} · {formatSignedPercent((active.price / activeStep.averageCost - 1) * 100)}
              </span>
            )}
            {isPicked &&
              markers
                .filter((marker) => marker.index === activeIndex)
                .flatMap((marker) => marker.trades)
                .map((trade) => (
                  <span key={trade.id}>
                    <TradeSymbol side={trade.transactionType as "buy" | "sell"} /> {tradeText(trade, money)} · {trade.accountName}
                  </span>
                ))}
          </p>
        </>
      )}
      {trades.length > 0 && (
        <section className="stockTrades">
          <h3>매매 기록</h3>
          <TradeRows trades={trades} latestPrice={latestPrice} onSelect={selectTrade} />
        </section>
      )}
      {isMine && prices !== null && trades.length === 0 && <span className="emptyText">기록된 매매가 없습니다.</span>}
    </div>
  );
}

/** Trades one by one. A sale also tells what it was bought for, what it earned and how the price moved afterwards. */
export function TradeRows({ trades, latestPrice = null, onSelect }: { trades: AssetTransaction[]; latestPrice?: number | null; onSelect?: (trade: AssetTransaction) => void }) {
  return (
    <ul>
      {trades.map((trade) => {
        const money = (value: number) => formatNativeAmount(value, trade.currency);
        const isBuy = trade.transactionType === "buy";
        const change = latestPrice === null || !trade.price ? null : (latestPrice / trade.price - 1) * 100;
        const content = (
          <>
            <TradeSymbol side={isBuy ? "buy" : "sell"} />
            <span>
              <strong>{tradeText(trade, money)}</strong>
              <small>
                {formatDisplayDate(trade.transactionDate)} · {trade.accountName}
              </small>
              {!isBuy && <SaleResult sale={trade} />}
            </span>
            {change !== null && (
              <span>
                <small>{isBuy ? "지금까지" : "판 뒤 시세"}</small>
                <b className={isBuy ? gainClass(change) : ""}>{formatSignedPercent(change)}</b>
              </span>
            )}
          </>
        );
        return (
          <li key={trade.id}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(trade)}>
                {content}
              </button>
            ) : (
              <div>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SaleResult({ sale }: { sale: AssetTransaction }) {
  const row = realizedGainDetailRow(sale);
  const isForeign = row.currency !== "KRW";
  const bought = sale.lots.map((lot) => lot.valuationDate).sort();
  const dates = [...new Set([bought[0], bought.at(-1)])].filter((date) => date !== undefined).map(formatDisplayDate);
  return (
    <>
      <small>
        {dates.length > 0 && `${dates.join(" ~ ")} 매수`}
        {row.buyUnitCostNative !== null && `${dates.length > 0 ? " · " : ""}평균 ${formatNativeAmount(row.buyUnitCostNative, row.currency)}`}
      </small>
      <small className={gainClass(row.gainNative)}>
        실현손익 {signedNative(row.gainNative, row.currency)} · {formatSignedPercent(row.nativeGainRate)}
      </small>
      {isForeign && row.exchangeBreakdownAvailable && (
        <>
          <small className={gainClass(row.exchangeGainKrw)}>환율 손익 {formatSignedKrw(row.exchangeGainKrw)}</small>
          <small className={gainClass(row.gainKrw)}>모두 원화로 {formatSignedKrw(row.gainKrw)}</small>
        </>
      )}
    </>
  );
}

function signedNative(value: number, currency: string) {
  return `${value > 0 ? "+" : ""}${formatNativeAmount(value, currency)}`;
}

export function tradeText(trade: AssetTransaction, money: (value: number) => string) {
  if (trade.transactionType === "maturity") return `만기 상환 ${money(nativeTransactionAmount(trade))}`;
  const label = sideLabels[trade.transactionType as "buy" | "sell"];
  if (!trade.quantity || !trade.price) return `${label} ${money(nativeTransactionAmount(trade))}`;
  return `${label} ${formatQuantity(trade.quantity)}${trade.assetType && isFixedType(trade.assetType) ? "건" : "주"} × ${money(trade.price)}`;
}

export function TradeSymbol({ side }: { side: "buy" | "sell" }) {
  return (
    <svg className="tradeSymbol" viewBox="0 0 12 10" aria-hidden="true">
      <path className={`tradeMarker ${side}`} d={side === "buy" ? "M6 1 11 9H1Z" : "M6 9 11 1H1Z"} />
    </svg>
  );
}
