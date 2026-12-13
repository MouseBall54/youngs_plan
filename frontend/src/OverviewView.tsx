import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AccountBreakdownList, AllocationAnalysis, CurrencyComposition, CurrencyHoldings } from "./Allocation";
import { fetchSummary } from "./api";
import { formatNativeAmount } from "./assetRows";
import { CurrencyAmount } from "./CurrencyAmount";
import { addAmounts, assetAmounts, breakdownAmounts, buildOverviewCurrencyBreakdown } from "./currencySummary";
import {
  allocationColors,
  assetLabels,
  compactKrw,
  compactSignedKrw,
  formatAxisKrw,
  formatDisplayDate,
  formatDisplayMonth,
  formatKrw,
  formatPercent,
  formatSignedKrw,
  formatSignedPercent,
  formatSignedUsd,
  gainClass,
  isInternalCashMove,
  nativeTransactionAmount,
  rangeLabels,
  today,
  transactionLabel,
  typeColors
} from "./format";
import {
  changeByAsset,
  type HistoryChange,
  historyChange,
  investmentReturnRate,
  liquidityEvents,
  liquiditySteps,
  mergedMovers,
  monthlyChanges
} from "./insights";
import { buildSummaryMetricDetails } from "./metricDetails";
import { MetricDetailPanel } from "./MetricGrid";
import type { RealizedGainCurrencyView } from "./model";
import { addMonths } from "./simulation";
import { expandSimulationIncomeEvents } from "./simulationModel";
import { StockButton } from "./StockChart";
import { historyPointsForRange, MonthChart, TrendChart } from "./TimelineChart";
import type { Account, AssetTransaction, AssetType, AssetValuation, HistoryPoint, SimulationIncome, Summary } from "./types";
import { Segmented } from "./ui";

export type TrendMode = "type" | "total" | "month";
type Area = "day" | "trend" | "change" | "mix" | "liquid" | "income";
type MixView = "type" | "account" | "currency";

const areaTitles: Record<Area, string> = {
  day: "직전 거래일 대비",
  trend: "월별 자산 변화",
  change: "변동 요인",
  mix: "자산 구성",
  liquid: "현금화 가능",
  income: "누적 손익"
};
const trendModes: Record<TrendMode, string> = { type: "자산별", total: "합계", month: "월별 변화" };
const mixViews: Record<MixView, string> = { type: "종류", account: "계좌", currency: "통화" };
const incomeViews = { "total-income": "구성", unrealized: "평가", realized: "실현", dividend: "배당", "total-cost": "원금" };
const liquidViews = { schedule: "일정", liquid: "가능", locked: "제한" };

/** Months shown for a period; shorter periods have too few bars to compare. */
const monthsInRange: Record<string, number> = { "3m": 3, "6m": 6, "1y": 12, "2y": 24, "3y": 36, "5y": 60, all: Infinity };
const monthRangeLabels = Object.fromEntries(Object.keys(monthsInRange).map((key) => [key, rangeLabels[key]]));

/** The overview: five summaries, each opening its own details. */
export function OverviewView({
  summary,
  title,
  scopeTypes,
  history,
  transactions,
  accounts,
  incomes,
  currencyView,
  range,
  onRangeChange,
  mode: pickedMode,
  onModeChange,
  isUpdating
}: {
  summary: Summary;
  title: string;
  /** Null when everything is shown. */
  scopeTypes: AssetType[] | null;
  history: HistoryPoint[];
  transactions: AssetTransaction[];
  accounts: Account[];
  incomes: SimulationIncome[];
  currencyView: RealizedGainCurrencyView;
  range: string;
  onRangeChange: (range: string) => void;
  mode: TrendMode;
  onModeChange: (mode: TrendMode) => void;
  isUpdating: boolean;
}) {
  const [area, setArea] = useState<Area>("trend");
  const [isOpen, setIsOpen] = useState(false);
  const [mixView, setMixView] = useState<MixView>("type");
  const [incomeView, setIncomeView] = useState("total-income");
  const [liquidView, setLiquidView] = useState("schedule");
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);

  const { assets, date } = summary;
  const isNative = currencyView === "native";
  const pastPoints = useMemo(() => history.filter((point) => point.date <= date), [history, date]);
  const points = useMemo(() => historyPointsForRange(pastPoints, date, range), [pastPoints, date, range]);
  const monthRange = range in monthsInRange ? range : "3m";
  const months = useMemo(() => monthlyChanges(pastPoints).slice(-monthsInRange[monthRange]), [pastPoints, monthRange]);
  const details = useMemo(() => buildSummaryMetricDetails(summary, transactions, date), [summary, transactions, date]);
  const breakdown = useMemo(() => buildOverviewCurrencyBreakdown(assets, summary.totalValueKrw, summary.totalCostKrw), [summary]);

  // One asset type has nothing to tell apart: its total line shows more.
  const hasTypes = summary.byTypeDetails.filter((item) => item.valueKrw > 0).length > 1;
  const mode = pickedMode === "type" && !hasTypes ? "total" : pickedMode;
  const isMonthly = mode === "month";
  const foundMonth = months.findIndex((month) => month.now.date.startsWith(pickedMonth ?? "-"));
  const monthIndex = foundMonth < 0 ? months.length - 1 : foundMonth;
  const month = months[monthIndex];
  const pickMonth = (index: number) => setPickedMonth(months[index].now.date.slice(0, 7));
  const change = isMonthly ? month : points.length > 0 ? historyChange(points[0], points[points.length - 1]) : undefined;

  const dayChange = summary.dayChange ?? null;
  const dayChangeKrw = dayChange ? dayChange.priceKrw + dayChange.fxKrw : null;
  const failedPrices = [...new Set(assets.filter((asset) => asset.lastPriceError).map((asset) => asset.name))];
  const steps = liquiditySteps(assets, date);
  const events = liquidityEvents(assets, date);
  const totalIncome = details.get("total-income")!;
  const investmentRate = investmentReturnRate(assets);

  const open = (next: Area) => {
    setArea(next);
    setIsOpen(true);
  };

  return (
    <div className="overview">
      <section className="panel overviewCard overviewTrend">
        <CardHeader title={title} onOpen={() => open("trend")} />
        <div className="heroAssetTotal">
          <strong>{formatKrw(summary.totalValueKrw)}</strong>
          {isNative && <CurrencyAmount amounts={breakdownAmounts(breakdown, "value")} />}
        </div>
        {failedPrices.length > 0 && (
          <small className="priceWarning">
            시세 갱신 실패 · {failedPrices[0]}
            {failedPrices.length > 1 && ` 외 ${failedPrices.length - 1}개`}
          </small>
        )}
        {dayChangeKrw !== null && (
          <button type="button" className="dayChangeButton" aria-haspopup="dialog" onClick={() => open("day")}>
            <span>직전 거래일 대비</span>
            <b className={gainClass(dayChangeKrw)}>{formatSignedKrw(dayChangeKrw)}</b>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
        <div className="trendControls">
          <Segmented label="추이 보기 방식" options={hasTypes ? trendModes : { total: trendModes.total, month: trendModes.month }} value={mode} onChange={(value) => onModeChange(value as TrendMode)} />
        </div>
        {isMonthly ? (
          <>
            {month && (
              <div className="monthPicker">
                <span>
                  <small>{formatDisplayMonth(month.now.date)}</small>
                  <b>{formatSignedKrw(month.totalKrw)}</b>
                </span>
                <IconButton label="이전 달" icon={<ChevronLeft size={18} />} variant="ghost" isDisabled={monthIndex === 0} onClick={() => pickMonth(monthIndex - 1)} />
                <IconButton label="다음 달" icon={<ChevronRight size={18} />} variant="ghost" isDisabled={monthIndex === months.length - 1} onClick={() => pickMonth(monthIndex + 1)} />
              </div>
            )}
            <MonthChart months={months} activeIndex={monthIndex} isUpdating={isUpdating} onPick={pickMonth} />
          </>
        ) : (
          <TrendChart key={`${range}:${mode}`} points={points} isByType={mode === "type"} isUpdating={isUpdating} />
        )}
        <div className="trendControls trendRanges">
          <Segmented label="추이 기간" options={isMonthly ? monthRangeLabels : rangeLabels} value={isMonthly ? monthRange : range} onChange={onRangeChange} />
        </div>
      </section>

      <section className="panel overviewCard">
        <CardHeader title="변동 요인" detail={change && changePeriod(change)} onOpen={change && (() => open("change"))} />
        {change ? <ChangeCauses change={change} /> : <span className="emptyText">비교할 기록이 없습니다.</span>}
      </section>

      <section className="panel overviewCard">
        <CardHeader title="자산 구성" onOpen={() => open("mix")} />
        <Segmented label="구성 기준" options={mixViews} value={mixView} onChange={(value) => setMixView(value as MixView)} />
        <MixSummary items={mixItems(mixView, summary, breakdown)} />
      </section>

      <section className="panel overviewCard">
        <CardHeader title="현금화 가능" detail={`${title}의 ${formatPercent(summary.liquidRatio)}`} onOpen={() => open("liquid")} />
        <strong className="cardFigure">
          {isNative ? <CurrencyAmount amounts={assetAmounts(assets.filter((asset) => asset.isLiquidByDate), "value")} /> : formatKrw(summary.liquidValueKrw)}
        </strong>
        {steps[3].valueKrw > steps[0].valueKrw && (
          <ol className="liquiditySteps">
            {steps.map((step) => (
              <li key={step.months}>
                <b>{formatAxisKrw(step.valueKrw)}</b>
                <i style={{ height: `${Math.max(2, (step.valueKrw / summary.totalValueKrw) * 56)}px` }} />
                <small>{step.months === 0 ? (date === today ? "오늘" : "기준일") : step.months === 12 ? "1년 내" : `${step.months}개월 내`}</small>
              </li>
            ))}
          </ol>
        )}
        {events[0] && (
          <p className="nextEvent">
            <span>
              {formatDisplayDate(events[0].date)} {events[0].title}
              <small>{namesText(events[0].names)}</small>
            </span>
            <b>{compactKrw(events[0].valueKrw)}</b>
          </p>
        )}
      </section>

      <section className="panel overviewCard">
        <CardHeader title="누적 손익" detail={investmentRate === null ? undefined : `투자 수익률 ${formatSignedPercent(investmentRate)}`} onOpen={() => open("income")} />
        <strong className={`cardFigure ${isNative ? "" : gainClass(summary.totalIncomeKrw)}`}>
          {isNative ? <CurrencyAmount amounts={addAmounts(totalIncome.rows.map((row) => row.native?.amounts ?? {}))} signed /> : formatSignedKrw(summary.totalIncomeKrw)}
        </strong>
        {isNative && Boolean(totalIncome.exchangeGainKrw) && (
          <small>
            환율 손익 {compactSignedKrw(totalIncome.exchangeGainKrw ?? 0)} 별도 · 원화 환산 {compactSignedKrw(summary.totalIncomeKrw)}
          </small>
        )}
        <dl className="cardFigures">
          {totalIncome.rows.map((row) => (
            <div key={row.id}>
              <dt>{row.label}</dt>
              <dd className={isNative ? "" : gainClass(row.amountKrw)}>
                {isNative ? <CurrencyAmount amounts={row.native?.amounts ?? {}} signed /> : compactSignedKrw(row.amountKrw)}
              </dd>
            </div>
          ))}
          <div>
            <dt>원금</dt>
            <dd>{isNative ? <CurrencyAmount amounts={assetAmounts(assets, "cost")} /> : compactKrw(summary.totalCostKrw)}</dd>
          </div>
        </dl>
      </section>

      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={720} maxHeight="92dvh" padding={4} purpose="info">
        <DialogHeader title={areaTitles[area]} subtitle={`${title} · ${formatDisplayDate(date)} 기준`} onOpenChange={setIsOpen} />
        {isOpen && (
          <div className="dialogBody overviewDetail">
            {area === "day" && dayChange && (
              <>
                <FigureRows
                  rows={[
                    { label: "가격", amountKrw: dayChange.priceKrw },
                    { label: "환율", amountKrw: dayChange.fxKrw }
                  ]}
                />
                <h3>종목별 변동</h3>
                {mergedMovers(dayChange.movers, assets).map((mover) => (
                  <GainRow key={mover.key} name={mover.name} tickers={mover.tickers} gainKrw={mover.changeKrw}>
                    {isNative && mover.changeUsd !== null ? formatSignedUsd(mover.changeUsd) : formatSignedKrw(mover.changeKrw)}
                    <em className={gainClass(mover.changeKrw)}>{formatSignedPercent(mover.rate)}</em>
                  </GainRow>
                ))}
              </>
            )}
            {area === "trend" && <MonthList months={months} />}
            {area === "change" && change && (
              <ChangeDetail change={change} summary={summary} transactions={transactions} types={scopeTypes} />
            )}
            {area === "mix" && (
              <>
                <Segmented label="구성 기준" options={mixViews} value={mixView} onChange={(value) => setMixView(value as MixView)} />
                {mixView === "type" && <AllocationAnalysis items={summary.byTypeDetails} assets={assets} labels={assetLabels} currencyView={currencyView} />}
                {mixView === "account" && <AccountBreakdownList items={summary.byAccountDetails} assets={assets} currencyView={currencyView} />}
                {mixView === "currency" && (
                  <>
                    <CurrencyComposition breakdown={breakdown} />
                    <CurrencyHoldings assets={assets} />
                  </>
                )}
              </>
            )}
            {area === "liquid" && (
              <>
                <Segmented label="현금화 상세" options={liquidViews} value={liquidView} onChange={setLiquidView} />
                {liquidView === "schedule" ? (
                  <Schedule events={events} incomes={date === today && scopeTypes === null ? incomes : []} accounts={accounts} date={date} />
                ) : (
                  <MetricDetailPanel detail={details.get(liquidView)!} currencyView={currencyView} />
                )}
              </>
            )}
            {area === "income" && <MetricDetailPanel detail={details.get(incomeView)!} views={incomeViews} currencyView={currencyView} onSelectView={setIncomeView} />}
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** The whole card is pressed through this button; controls inside the card stay above it. */
function CardHeader({ title, detail, onOpen }: { title: string; detail?: string; onOpen?: () => void }) {
  return (
    <div className="cardHeader">
      <h2>{title}</h2>
      {detail && <small>{detail}</small>}
      {onOpen && (
        <button type="button" aria-label={`${title} 상세`} aria-haspopup="dialog" onClick={onOpen}>
          상세
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const changePeriod = (change: HistoryChange) => `${formatDisplayDate(change.base.date)} ~ ${formatDisplayDate(change.now.date)}`;

const namesText = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}개` : names[0]);

function ChangeCauses({ change }: { change: HistoryChange }) {
  const causes = [
    { label: "입출금", amountKrw: change.flowKrw, isFlow: true },
    { label: "가격·배당", amountKrw: change.priceKrw },
    { label: "환율", amountKrw: change.fxKrw }
  ];
  const largest = Math.max(1, ...causes.map((cause) => Math.abs(cause.amountKrw)));

  return (
    <>
      <strong className="cardFigure">{formatSignedKrw(change.totalKrw)}</strong>
      <dl className="changeCauses">
        {causes.map((cause) => (
          <div key={cause.label}>
            <dt>{cause.label}</dt>
            <dd className={cause.isFlow ? "" : gainClass(cause.amountKrw)}>{compactSignedKrw(cause.amountKrw)}</dd>
            <span aria-hidden="true">
              <i
                className={cause.isFlow ? "flowDot" : cause.amountKrw < 0 ? "lossDot" : "gainDot"}
                style={{ width: `${(Math.abs(cause.amountKrw) / largest) * 50}%`, [cause.amountKrw < 0 ? "right" : "left"]: "50%" }}
              />
            </span>
          </div>
        ))}
        <div className="changeProfit">
          <dt>투자 손익</dt>
          <dd className={gainClass(change.profitKrw)}>
            {compactSignedKrw(change.profitKrw)} <small>{formatSignedPercent(change.profitRate)}</small>
          </dd>
        </div>
      </dl>
    </>
  );
}

type MixItem = { key: string; label: string; share: number; color: string };

function mixItems(view: MixView, summary: Summary, breakdown: ReturnType<typeof buildOverviewCurrencyBreakdown>): MixItem[] {
  const share = (valueKrw: number) => (summary.totalValueKrw > 0 ? (valueKrw / summary.totalValueKrw) * 100 : 0);
  const items =
    view === "type"
      ? summary.byTypeDetails.map((item) => ({ key: item.key, label: assetLabels[item.key as AssetType], share: share(item.valueKrw), color: typeColors[item.key as AssetType] }))
      : view === "account"
        ? summary.byAccountDetails.map((item, index) => ({ key: item.key, label: item.label, share: share(item.valueKrw), color: allocationColors[index % allocationColors.length] }))
        : [
            { key: "krw", label: "원화", share: share(breakdown.krw.valueKrw), color: "var(--chart-2)" },
            { key: "usd", label: "달러", share: share(breakdown.usd.valueKrw), color: "var(--chart-1)" }
          ];
  return items.filter((item) => item.share > 0).sort((a, b) => b.share - a.share);
}

function MixSummary({ items }: { items: MixItem[] }) {
  if (items.length === 0) return <span className="emptyText">등록된 자산 없음</span>;
  return (
    <>
      <div className="mixBar" aria-hidden="true">
        {items.map((item) => (
          <i key={item.key} style={{ width: `${item.share}%`, background: item.color }} />
        ))}
      </div>
      <dl className="mixShares">
        {items.map((item) => (
          <div key={item.key}>
            <dt>
              <i style={{ background: item.color }} />
              {item.label}
            </dt>
            <dd>{formatPercent(item.share)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function FigureRows({ rows }: { rows: Array<{ label: string; amountKrw: number }> }) {
  return (
    <dl className="figureRows">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd className={gainClass(row.amountKrw)}>{formatSignedKrw(row.amountKrw)}</dd>
        </div>
      ))}
    </dl>
  );
}

function GainRow({ name, tickers, gainKrw, children }: { name: string; tickers: string[]; gainKrw: number; children: ReactNode }) {
  return (
    <StockButton className="performanceRow" name={name} tickers={tickers}>
      <span>
        <strong>{name}</strong>
      </span>
      <span>
        <b className={gainClass(gainKrw)}>{children}</b>
      </span>
    </StockButton>
  );
}

/** How much each asset type grew or shrank: an amount, not a gain, as money also moves between types. */
function TypeChanges({ change }: { change: HistoryChange }) {
  const { base, now } = change;
  return (Object.keys(typeColors) as AssetType[])
    .filter((type) => base.byType[type] || now.byType[type])
    .map((type) => (
      <div key={type}>
        <dt>
          <i style={{ background: typeColors[type] }} />
          {assetLabels[type]}
        </dt>
        <dd>
          {formatKrw(now.byType[type] ?? 0)}
          <small>{formatSignedKrw((now.byType[type] ?? 0) - (base.byType[type] ?? 0))}</small>
        </dd>
      </div>
    ));
}

function MonthList({ months }: { months: HistoryChange[] }) {
  if (months.length === 0) return <span className="emptyText">표시할 기록이 없습니다.</span>;
  return (
    <div>
      {[...months].reverse().map((month) => (
        <details className="assetItem foldedRow" key={month.now.date}>
          <summary>
            <span>
              <strong>{formatDisplayMonth(month.now.date)}</strong>
              <small>{formatKrw(month.now.totalValueKrw)}</small>
            </span>
            <span>
              <b>{formatSignedKrw(month.totalKrw)}</b>
              <small className={gainClass(month.profitKrw)}>투자 {compactSignedKrw(month.profitKrw)}</small>
            </span>
          </summary>
          <FigureRows
            rows={[
              { label: "가격·배당", amountKrw: month.priceKrw },
              { label: "환율", amountKrw: month.fxKrw }
            ]}
          />
          <dl className="figureRows">
            <div>
              <dt>입출금</dt>
              <dd>{formatSignedKrw(month.flowKrw)}</dd>
            </div>
            <TypeChanges change={month} />
          </dl>
        </details>
      ))}
    </div>
  );
}

/** Where the change came from: by asset type, by asset, and the trades in between. */
function ChangeDetail({ change, summary, transactions, types }: { change: HistoryChange; summary: Summary; transactions: AssetTransaction[]; types: AssetType[] | null }) {
  const [held, setHeld] = useState<{ base: AssetValuation[]; now: AssetValuation[] } | null>(null);
  const [error, setError] = useState("");
  const { base, now } = change;

  useEffect(() => {
    let isCurrent = true;
    setHeld(null);
    setError("");
    const assetsOn = async (date: string) =>
      date === summary.date ? summary.assets : (await fetchSummary(date)).assets.filter((asset) => types === null || types.includes(asset.type));
    Promise.all([assetsOn(base.date), assetsOn(now.date)])
      .then(([baseAssets, nowAssets]) => isCurrent && setHeld({ base: baseAssets, now: nowAssets }))
      .catch((reason) => isCurrent && setError(reason instanceof Error ? reason.message : "종목별 손익을 불러오지 못했습니다."));
    return () => {
      isCurrent = false;
    };
  }, [base.date, now.date, summary]);

  const trades = transactions
    .filter((item) => item.transactionDate > base.date && item.transactionDate <= now.date)
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  const rows = held && changeByAsset(held.base, held.now, trades);

  return (
    <>
      <small>{changePeriod(change)}</small>
      <ChangeCauses change={change} />

      <h3>종목별 투자 손익</h3>
      {error && <span className="emptyText">{error}</span>}
      {!rows && !error && <span className="emptyText">불러오는 중입니다.</span>}
      {rows?.length === 0 && <span className="emptyText">손익이 생긴 종목이 없습니다.</span>}
      {rows?.map((row) => (
        <GainRow key={row.key} name={row.name} tickers={row.tickers} gainKrw={row.gainKrw}>
          {formatSignedKrw(row.gainKrw)}
        </GainRow>
      ))}

      <h3>자산별 금액 변화</h3>
      <dl className="figureRows">
        <TypeChanges change={change} />
      </dl>

      <h3>거래 내역 {trades.length.toLocaleString("ko-KR")}건</h3>
      {trades.map((item) => (
        <div className="performanceRow" key={item.id}>
          <span>
            <strong>{item.assetName ?? item.accountName}</strong>
            <small>
              {formatDisplayDate(item.transactionDate)} · {transactionLabel(item)}
            </small>
          </span>
          <span>
            <b>{formatNativeAmount(isInternalCashMove(item) ? nativeTransactionAmount(item) : Math.abs(nativeTransactionAmount(item)), item.currency)}</b>
          </span>
        </div>
      ))}
    </>
  );
}

/** Maturities and unlock dates, with the next payment of each income expected within a year. */
function Schedule({ events, incomes, accounts, date }: { events: ReturnType<typeof liquidityEvents>; incomes: SimulationIncome[]; accounts: Account[]; date: string }) {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const expected = incomes.flatMap((income) => {
    const next = expandSimulationIncomeEvents([income], accountById, date, addMonths(date, 12))[0];
    return next ? [{ key: income.id, date: next.date, title: income.type === "monthly" ? "매월 예상 수입" : "예상 수입", names: [income.name], valueKrw: income.amountKrw }] : [];
  });
  const rows = [...events, ...expected].sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length === 0) return <span className="emptyText">예정된 만기, 제한 해제, 수입이 없습니다.</span>;

  return (
    <div>
      {rows.map((row) => (
        <div className="performanceRow" key={row.key}>
          <span>
            <strong>{row.names.join(", ")}</strong>
            <small>
              {formatDisplayDate(row.date)} · {row.title} · D-{Math.round((Date.parse(row.date) - Date.parse(date)) / 86_400_000)}
            </small>
          </span>
          <span>
            <b>{formatKrw(row.valueKrw)}</b>
          </span>
        </div>
      ))}
    </div>
  );
}
