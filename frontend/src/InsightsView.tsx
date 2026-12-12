import { useState } from "react";
import { Activity, AlertTriangle, Banknote, Target, TrendingUp } from "lucide-react";
import type { AssetTransaction, HistoryPoint, Summary } from "./types";
import {
  allocationColors,
  compactKrw,
  compactSignedKrw,
  formatDisplayDate,
  formatKrw,
  formatPercent,
  formatQuantity,
  gainClass
} from "./format";
import type { DashboardIncomePeriodRow } from "./model";
import { PanelTitle } from "./ui";
import { assetDetailItems } from "./Allocation";
import {
  buildTransactionFlow,
  cashFlowMonthReportTitle,
  cashFlowSegments,
  dashboardIncomePeriodRows,
  dashboardPeriodRows,
  dashboardRiskInsights,
  performanceRows,
  previousHistoryPoint
} from "./insights";

export function ComparisonDashboardView({
  summary,
  history,
  transactions,
  targetDate
}: {
  summary: Summary | null;
  history: HistoryPoint[];
  transactions: AssetTransaction[];
  targetDate: string;
}) {
  if (!summary) {
    return (
      <section className="insightDashboard">
        <section className="insightHero">
          <div>
            <span>변화와 점검</span>
            <h2>데이터를 불러오는 중입니다.</h2>
          </div>
        </section>
      </section>
    );
  }

  const topAssets = assetDetailItems(
    summary.assets.filter((asset) => asset.valueKrw > 0),
    summary.totalValueKrw,
    summary.totalValueKrw
  ).slice(0, 5);
  const accountRows = summary.byAccountDetails.filter((item) => item.valueKrw > 0).slice(0, 5);
  const topPerformers = performanceRows(summary.assets, "top");
  const bottomPerformers = performanceRows(summary.assets, "bottom");
  const previousPoint = previousHistoryPoint(history, targetDate);
  const recentDelta = previousPoint ? summary.totalValueKrw - previousPoint.totalValueKrw : null;
  const periodRows = dashboardPeriodRows(summary, history, targetDate);
  const incomePeriodRows = dashboardIncomePeriodRows(summary, history, targetDate);
  const insights = dashboardRiskInsights(summary, topAssets, accountRows, bottomPerformers, history, targetDate);
  const transactionFlow = buildTransactionFlow(transactions);
  const changeRows = [
    { label: previousPoint ? `${formatDisplayDate(previousPoint.date)} 대비` : "전날 대비", deltaKrw: recentDelta },
    ...periodRows.filter((row) => row.label === "1개월 전" || row.label === "1년 전").map((row) => ({ label: `${row.label} 대비`, deltaKrw: row.deltaKrw }))
  ];

  return (
    <section className="insightDashboard">
      <section className="insightHero">
        <div className="insightHeroCopy">
          <span>변화와 점검</span>
          <h2>총자산이 얼마나 달라졌나</h2>
          <p>입금과 출금도 포함한 변화입니다. 투자로 번 금액은 아래 누적 손익 변화에서 확인하세요.</p>
        </div>
        <div className="insightHeroStats" aria-label="총자산 변화">
          {changeRows.map((row) => (
            <div key={row.label}>
              <span>{row.label}</span>
              <b className={row.deltaKrw === null ? "" : gainClass(row.deltaKrw)}>{row.deltaKrw === null ? "기록 없음" : compactSignedKrw(row.deltaKrw)}</b>
            </div>
          ))}
        </div>
      </section>

      <section className="insightGrid">
        <article className="insightPanel wide">
          <PanelTitle icon={<AlertTriangle />} title="점검할 것" detail="집중도, 손실, 시세 상태" />
          <div className="riskInsightList">
            {insights.map((item) => (
              <div className={`riskInsightItem ${item.tone}`} key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="insightPanel">
          <PanelTitle icon={<Activity />} title="총자산 변화" detail="그날의 총자산과 지금의 차이" />
          <div className="periodCompareList">
            {periodRows.map((row) => (
              <div className="periodCompareRow" key={row.label}>
                <span>
                  <strong>{row.label}</strong>
                  <small>{row.date ? formatDisplayDate(row.date) : "데이터 부족"}</small>
                </span>
                <b>{row.valueKrw === null ? "-" : compactKrw(row.valueKrw)}</b>
                <em className={row.deltaKrw === null ? "" : gainClass(row.deltaKrw)}>
                  {row.deltaKrw === null ? "비교 불가" : compactSignedKrw(row.deltaKrw)}
                </em>
              </div>
            ))}
          </div>
        </article>

        <article className="insightPanel">
          <PanelTitle icon={<TrendingUp />} title="누적 손익 변화" detail="그날 이후 늘거나 줄어든 손익" />
          <DashboardIncomeChangeCompare rows={incomePeriodRows} />
        </article>

        <TransactionFlowCard flow={transactionFlow} />

        <article className="insightPanel">
          <PanelTitle icon={<TrendingUp />} title="수익 종목" detail="수익률이 높은 순서로 최대 3개" />
          <PerformanceList rows={topPerformers} emptyText="수익 중인 종목이 없습니다." />
        </article>

        <article className="insightPanel">
          <PanelTitle icon={<AlertTriangle />} title="손실 종목" detail="수익률이 낮은 순서로 최대 3개" />
          <PerformanceList rows={bottomPerformers} emptyText="손실 중인 종목이 없습니다." />
        </article>

        <article className="insightPanel wide">
          <PanelTitle icon={<Target />} title="상위 비중 종목" detail="같은 종목은 합산 기준" />
          <DashboardRankList
            rows={topAssets.map((asset) => ({
              key: asset.key,
              label: asset.name,
              valueKrw: asset.valueKrw,
              share: asset.totalShare ?? 0,
              detail: `수익률 ${formatPercent(asset.gainRate)}`
            }))}
          />
        </article>
      </section>
    </section>
  );
}

type DashboardRankRow = {
  key: string;
  label: string;
  valueKrw: number;
  share: number;
  detail?: string;
};

export type PerformanceRow = {
  key: string;
  label: string;
  valueKrw: number;
  gainKrw: number;
  gainRate: number | null;
};

export type CashFlowMonthRow = {
  key: string;
  label: string;
  buyKrw: number;
  sellKrw: number;
  dividendKrw: number;
  depositKrw: number;
  realizedGainKrw: number;
  transactionCount: number;
  buyCount: number;
  sellCount: number;
  dividendCount: number;
  depositCount: number;
  netBuyKrw: number;
  grossKrw: number;
  report: CashFlowMonthReport;
};

export type CashFlowReportType = "buy" | "sell" | "dividend" | "deposit";

export type CashFlowReportItem = {
  key: string;
  type: CashFlowReportType;
  name: string;
  accountName: string;
  quantity: number | null;
  amountKrw: number;
  realizedGainKrw: number;
  transactionCount: number;
};

export type CashFlowMonthReport = Record<CashFlowReportType, CashFlowReportItem[]>;

export type CashFlowInsight = {
  key: string;
  title: string;
  detail: string;
  tone: "neutral" | "warning" | "positive" | "negative";
};

export type TransactionFlowSummary = {
  rows: CashFlowMonthRow[];
  scopeLabel: string;
  totalMonthCount: number;
  totalBuyKrw: number;
  totalSellKrw: number;
  totalDividendKrw: number;
  totalDepositKrw: number;
  netBuyKrw: number;
  excludedZeroTrades: number;
  ignoredMaturityCount: number;
  depositCount: number;
  maxMonthlyGrossKrw: number;
  insights: CashFlowInsight[];
};

function DashboardRankList({
  rows
}: {
  rows: DashboardRankRow[];
}) {
  const visibleRows = rows.filter((row) => row.valueKrw > 0);

  if (visibleRows.length === 0) {
    return <span className="emptyText">비교할 데이터가 없습니다.</span>;
  }

  return (
    <div className="dashboardRankList">
      {visibleRows.map((row, index) => (
        <div className="dashboardRankRow" key={row.key}>
          <div className="dashboardRankMain">
            <span>
              <i style={{ background: allocationColors[index % allocationColors.length] }} />
              <strong>{row.label}</strong>
            </span>
            <b>{formatKrw(row.valueKrw)}</b>
          </div>
          <div className="dashboardRankMeta">
            <span>{row.detail ?? `전체 ${formatPercent(row.share)}`}</span>
            <em>{formatPercent(row.share)}</em>
          </div>
          <span className="dashboardRankBar" aria-hidden="true">
            <i
              style={{
                width: `${Math.max(2, Math.min(100, row.share))}%`,
                background: allocationColors[index % allocationColors.length]
              }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

function PerformanceList({ rows, emptyText }: { rows: PerformanceRow[]; emptyText: string }) {
  if (rows.length === 0) {
    return <span className="emptyText">{emptyText}</span>;
  }

  return (
    <div className="performanceList">
      {rows.map((row) => (
        <div className="performanceRow" key={row.key}>
          <span>
            <strong>{row.label}</strong>
            <small>{formatKrw(row.valueKrw)}</small>
          </span>
          <span>
            <b className={gainClass(row.gainKrw)}>{compactSignedKrw(row.gainKrw)}</b>
            <em className={gainClass(row.gainKrw)}>{formatPercent(row.gainRate)}</em>
          </span>
        </div>
      ))}
    </div>
  );
}

function TransactionFlowCard({ flow }: { flow: TransactionFlowSummary }) {
  const [expandedMonthKey, setExpandedMonthKey] = useState<string | null>(null);

  return (
    <article className="insightPanel wide cashFlowPanel">
      <PanelTitle icon={<Banknote />} title="거래 흐름" detail={`${flow.scopeLabel} 매수, 매도, 배당, 입금성 거래를 월별로 비교합니다.`} />
      {flow.rows.length === 0 ? (
        <div className="cashFlowEmpty">
          <span className="emptyText">표시할 매수/매도/배당 흐름이 없습니다.</span>
          {(flow.excludedZeroTrades > 0 || flow.ignoredMaturityCount > 0) && (
            <span>
              0주 거래 {flow.excludedZeroTrades.toLocaleString("ko-KR")}건, 만기 거래 {flow.ignoredMaturityCount.toLocaleString("ko-KR")}건은 흐름 계산에서 제외했습니다.
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="cashFlowSummaryGrid">
            <div className="cashFlowSummaryItem net">
              <span>순매수</span>
              <b>{compactSignedKrw(flow.netBuyKrw)}</b>
              <small>매수 - 매도</small>
            </div>
            <div className="cashFlowSummaryItem buy">
              <span>총 매수</span>
              <b>{compactKrw(flow.totalBuyKrw)}</b>
              <small>매수 대금 기준</small>
            </div>
            <div className="cashFlowSummaryItem sell">
              <span>총 매도</span>
              <b>{compactKrw(flow.totalSellKrw)}</b>
              <small>실현손익과 별도</small>
            </div>
            <div className="cashFlowSummaryItem dividend">
              <span>배당/입금</span>
              <b>{compactKrw(flow.totalDividendKrw)}</b>
              <small>입금 참고 {compactKrw(flow.totalDepositKrw)}</small>
            </div>
          </div>

          <div className="cashFlowMonthList" aria-label="월별 거래 흐름">
            {flow.rows.map((row) => {
              const scaleWidth = flow.maxMonthlyGrossKrw > 0 ? Math.max(3, (row.grossKrw / flow.maxMonthlyGrossKrw) * 100) : 0;
              const segments = cashFlowSegments(row).filter((segment) => segment.valueKrw > 0);
              const isExpanded = expandedMonthKey === row.key;

              return (
                <article className={isExpanded ? "cashFlowMonthRow expanded" : "cashFlowMonthRow"} key={row.key}>
                  <button
                    type="button"
                    className="cashFlowMonthButton"
                    aria-expanded={isExpanded}
                    aria-controls={`cash-flow-report-${row.key}`}
                    onClick={() => setExpandedMonthKey((current) => (current === row.key ? null : row.key))}
                  >
                    <div className="cashFlowMonthHead">
                      <strong>{row.label}</strong>
                      <span>{row.transactionCount.toLocaleString("ko-KR")}건 · {isExpanded ? "접기" : "상세"}</span>
                    </div>
                    <div className="cashFlowMonthStats">
                      <span>
                        <em>매수</em>
                        <b>{compactKrw(row.buyKrw)}</b>
                      </span>
                      <span>
                        <em>매도</em>
                        <b>{compactKrw(row.sellKrw)}</b>
                      </span>
                      <span>
                        <em>배당</em>
                        <b>{compactKrw(row.dividendKrw)}</b>
                      </span>
                      {flow.depositCount > 0 && (
                        <span>
                          <em>입금</em>
                          <b>{compactKrw(row.depositKrw)}</b>
                        </span>
                      )}
                    </div>
                    <div className="cashFlowMonthNet">
                      <span>순매수 {compactSignedKrw(row.netBuyKrw)}</span>
                      {row.realizedGainKrw !== 0 && <em className={gainClass(row.realizedGainKrw)}>실현 {compactSignedKrw(row.realizedGainKrw)}</em>}
                    </div>
                    <div className="cashFlowStackTrack" aria-label={`${row.label} 거래 대금 비교`}>
                      <div className="cashFlowStackScale" style={{ width: `${scaleWidth}%` }}>
                        {segments.map((segment) => (
                          <span
                            className={segment.key}
                            key={segment.key}
                            style={{ width: `${(segment.valueKrw / row.grossKrw) * 100}%` }}
                            title={`${segment.label} ${formatKrw(segment.valueKrw)}`}
                          />
                        ))}
                      </div>
                    </div>
                  </button>
                  {isExpanded && <CashFlowMonthReportView row={row} id={`cash-flow-report-${row.key}`} />}
                </article>
              );
            })}
          </div>

          <div className="cashFlowInsights">
            {flow.insights.map((item) => (
              <div className={`cashFlowInsight ${item.tone}`} key={item.key}>
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </div>
            ))}
          </div>

          <p className="cashFlowFootnote">
            순매수는 매수 대금에서 매도 대금을 뺀 값입니다. 실제 현금 입출금, 환전, 입금성 거래와는 다를 수 있습니다.
          </p>
        </>
      )}
    </article>
  );
}

function CashFlowMonthReportView({ row, id }: { row: CashFlowMonthRow; id: string }) {
  const sections: Array<{ type: CashFlowReportType; title: string; amountLabel: string; rows: CashFlowReportItem[] }> = [
    { type: "buy" as CashFlowReportType, title: "매수", amountLabel: "매수", rows: row.report.buy },
    { type: "sell" as CashFlowReportType, title: "매도", amountLabel: "매도", rows: row.report.sell },
    { type: "dividend" as CashFlowReportType, title: "배당", amountLabel: "배당", rows: row.report.dividend },
    { type: "deposit" as CashFlowReportType, title: "입금", amountLabel: "입금", rows: row.report.deposit }
  ].filter((section) => section.rows.length > 0);

  return (
    <div className="cashFlowReport" id={id}>
      <p className="cashFlowReportSummary">
        <strong>{cashFlowMonthReportTitle(row)}</strong>
        <span>
          순매수 {compactSignedKrw(row.netBuyKrw)} · 실현손익 {compactSignedKrw(row.realizedGainKrw)} · 배당 {compactKrw(row.dividendKrw)}
        </span>
      </p>
      <div className="cashFlowReportSections">
        {sections.map((section) => (
          <section className={`cashFlowReportSection ${section.type}`} key={section.type}>
            <h4>{section.title}</h4>
            <div className="cashFlowReportItems">
              {section.rows.map((item) => (
                <div className="cashFlowReportItem" key={item.key}>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {item.accountName}
                      {item.quantity !== null ? ` · ${formatQuantity(item.quantity)}주` : ""}
                      {item.transactionCount > 1 ? ` · ${item.transactionCount.toLocaleString("ko-KR")}건 합산` : ""}
                      {item.type === "deposit" ? " · 참고용" : ""}
                    </small>
                  </span>
                  <span>
                    <b>{compactKrw(item.amountKrw)}</b>
                    {item.type === "sell" && <em className={gainClass(item.realizedGainKrw)}>실현 {compactSignedKrw(item.realizedGainKrw)}</em>}
                    {item.type !== "sell" && <em>{section.amountLabel} 금액</em>}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function DashboardIncomeChangeCompare({ rows }: { rows: DashboardIncomePeriodRow[] }) {
  return (
    <div className="periodCompareList">
      {rows.map((row) => (
        <div className="periodCompareRow" key={row.label}>
          <span>
            <strong>{row.label}</strong>
            <small>
              {row.date && row.valueKrw !== null
                ? `${formatDisplayDate(row.date)} · 기준 ${compactSignedKrw(row.valueKrw)}`
                : "데이터 부족"}
            </small>
          </span>
          <b className={row.deltaKrw === null ? "" : gainClass(row.deltaKrw)}>
            {row.deltaKrw === null ? "-" : compactSignedKrw(row.deltaKrw)}
          </b>
          <em className={row.deltaKrw === null ? "" : gainClass(row.deltaKrw)}>
            {formatDashboardIncomeChangeRate(row)}
          </em>
        </div>
      ))}
    </div>
  );
}

function formatDashboardIncomeChangeRate(row: DashboardIncomePeriodRow) {
  if (row.deltaKrw === null) return "비교 불가";
  if (row.rate !== null) return formatPercent(row.rate);
  if (row.valueKrw === 0 && row.deltaKrw > 0) return "신규 수익";
  return "비율 불가";
}
