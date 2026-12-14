import { useState } from "react";
import { Banknote } from "lucide-react";
import { compactKrw, compactSignedKrw, formatKrw, formatQuantity, gainClass } from "./format";
import { cashFlowMonthReportTitle, cashFlowSegments } from "./insights";
import { PanelTitle } from "./ui";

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

/** What was bought, sold and received, month by month. */
export function TransactionFlowCard({ flow }: { flow: TransactionFlowSummary }) {
  const [expandedMonthKey, setExpandedMonthKey] = useState<string | null>(null);

  return (
    <section className="insightPanel">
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
    </section>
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
