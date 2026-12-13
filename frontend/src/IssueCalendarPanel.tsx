import { useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CalendarDays } from "lucide-react";
import { transactionFacts, TransactionGain } from "./AssetLists";
import { formatNativeAmount } from "./assetRows";
import { daysUntil, formatFxRate, formatKrw, maxDate, minDate, nativeTransactionAmount, today, transactionLabel } from "./format";
import { buildIssues, firstIssueMonth, type IssueKind, issueKinds, issueSources, lastIssueMonth, monthDays, shiftMonth } from "./marketCalendar";
import { StockButton } from "./StockChart";
import type { AssetTransaction, Summary } from "./types";
import { PanelTitle } from "./ui";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
const thisMonth = minDate(maxDate([today.slice(0, 7), firstIssueMonth]), lastIssueMonth);
const kinds = Object.keys(issueKinds) as IssueKind[];
const dotKinds = kinds.filter((kind) => kind !== "trade");

const dayLabel = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 (${weekdays[new Date(`${date}T00:00:00.000Z`).getUTCDay()]})`;

/** A month of rate decisions, data, shocks, closures and the user's own dates. Tapping a day narrows the list to it. */
export function IssueCalendarPanel({ summary, transactions }: { summary: Summary; transactions: AssetTransaction[] }) {
  const [month, setMonth] = useState(thisMonth);
  const [day, setDay] = useState("");
  const issues = useMemo(() => buildIssues(transactions, summary.assets), [transactions, summary.assets]);
  const inMonth = issues.filter((item) => item.date.startsWith(month));
  const shown = day ? inMonth.filter((item) => item.date === day) : inMonth;

  function show(next: string) {
    setMonth(next);
    setDay("");
  }

  return (
    <article className="insightPanel issueCalendar">
      <PanelTitle icon={<CalendarDays />} title="주요 일정" detail="색칠한 날은 내가 거래한 날입니다. 날짜를 누르면 그날 일만 보입니다. 미국 일정은 미국 날짜에 있습니다." />
      <nav className="reviewPager" aria-label="달 바꾸기">
        <Button label="이전 달" variant="secondary" isDisabled={month <= firstIssueMonth} onClick={() => show(shiftMonth(month, -1))} />
        <strong aria-live="polite">
          {month.slice(0, 4)}년 {Number(month.slice(5))}월
        </strong>
        <Button label="다음 달" variant="secondary" isDisabled={month >= lastIssueMonth} onClick={() => show(shiftMonth(month, 1))} />
      </nav>
      <div className="issueDays">
        {weekdays.map((name) => (
          <small key={name} aria-hidden="true">{name}</small>
        ))}
        {monthDays(month).map((date, index) => {
          if (!date) return <span key={index} />;
          const found = inMonth.filter((item) => item.date === date);
          const trade = found.find((item) => item.trades);
          return (
            <button
              type="button"
              key={date}
              className={trade && "traded"}
              disabled={found.length === 0}
              aria-pressed={date === day}
              aria-current={date === today ? "date" : undefined}
              aria-label={[dayLabel(date), ...found.map((item) => item.title)].join(", ")}
              onClick={() => setDay(date === day ? "" : date)}
            >
              {Number(date.slice(8))}
              {trade && <small>{trade.title.replace("건", "")}</small>}
              <i>
                {dotKinds.filter((kind) => found.some((item) => item.kind === kind)).map((kind) => (
                  <span key={kind} style={{ background: issueKinds[kind].color }} />
                ))}
              </i>
            </button>
          );
        })}
      </div>
      <div className="issueListHead">
        <h3>{day ? dayLabel(day) : `${Number(month.slice(5))}월 전체`}</h3>
        {day && <Button label="한 달 보기" variant="ghost" onClick={() => setDay("")} />}
        {!day && month !== thisMonth && <Button label="이번 달로" variant="ghost" onClick={() => show(thisMonth)} />}
      </div>
      <ul className="issueList">
        {shown.map((item) => {
          const left = daysUntil(item.date) ?? -1;
          return (
            <li className={item.trades && "traded"} key={`${item.date}-${item.kind}-${item.title}`}>
              <span>
                <b style={{ background: issueKinds[item.kind].color }} aria-hidden="true" />
                {issueKinds[item.kind].label}
              </span>
              <div>
                <small>
                  {dayLabel(item.date)}
                  {left >= 0 && (left === 0 ? " · 오늘" : ` · ${left}일 남음`)}
                </small>
                <strong>{item.title}</strong>
                {item.detail && <p>{item.detail}</p>}
                {item.trades?.map((trade) => <Trade key={trade.id} trade={trade} />)}
              </div>
            </li>
          );
        })}
      </ul>
      <details>
        <summary>자료 출처</summary>
        <ul className="reviewSources">
          {issueSources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
            </li>
          ))}
          <li>지수 등락률: Yahoo Finance 종가. 사건은 2026년 12월 14일까지 확인한 내용입니다.</li>
        </ul>
      </details>
    </article>
  );
}

function Trade({ trade }: { trade: AssetTransaction }) {
  const label = transactionLabel(trade);
  const name = trade.assetName ?? "현금";
  const amount = Math.abs(nativeTransactionAmount(trade));
  return (
    <section className="issueTrade">
      <StockButton name={name} tickers={trade.ticker ? [trade.ticker.toUpperCase()] : []} range="3y">
        <em>{label}</em> <strong>{name}</strong>
      </StockButton>
      <small>{transactionFacts(trade)}</small>
      <b>{formatNativeAmount(amount, trade.currency)}</b>
      {trade.currency !== "KRW" && (
        <small>
          {formatKrw(amount * trade.fxRateToKrw)} · 환율 {formatFxRate(trade.fxRateToKrw)}
        </small>
      )}
      <TransactionGain transaction={trade} isDollar={trade.currency === "USD"} />
      {trade.notes && <small>메모: {trade.notes}</small>}
    </section>
  );
}
