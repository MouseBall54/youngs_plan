import { useEffect, useState } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { Compass } from "lucide-react";
import { fetchThemeReports } from "./api";
import { formatNativeAmount } from "./assetRows";
import { formatDisplayDate, localDateString, marketLabels, shiftDate } from "./format";
import { StockChart } from "./StockChart";
import type { ThemeReport, ThemePick } from "./types";
import { PanelTitle } from "./ui";

const weekLabel = (week: string) => `${formatDisplayDate(week)} 주`;

/** Market themes and five stocks, written every Monday by `npm run report:weekly`. Older weeks stay. */
export function ThemeReportPanel() {
  const [reports, setReports] = useState<ThemeReport[] | null>(null);
  const [error, setError] = useState("");
  const [week, setWeek] = useState("");

  useEffect(() => {
    fetchThemeReports()
      .then(setReports)
      .catch((reason) => setError(reason instanceof Error ? reason.message : "주간 분석을 불러오지 못했습니다."));
  }, []);

  const report = reports?.find((item) => item.week === week) ?? reports?.[0];
  const isLate = report && report === reports?.[0] && report.week <= shiftDate(localDateString(), -7);

  return (
    <article className="insightPanel themeReport">
      <PanelTitle icon={<Compass />} title="주간 테마와 5종목" detail="매주 월요일 Claude가 인터넷 자료를 읽고 씁니다. 내 자산은 반영하지 않은 일반 분석이며, 틀릴 수 있습니다." />
      {error && <span className="emptyText" role="alert">{error}</span>}
      {reports?.length === 0 && <span className="emptyText">아직 저장된 분석이 없습니다. 월요일 아침에 첫 분석이 올라옵니다.</span>}
      {report && reports && (
        <>
          {reports.length > 1 && (
            <Selector
              label="지난 분석"
              htmlName="themeReportWeek"
              value={report.week}
              options={reports.map((item) => ({ value: item.week, label: weekLabel(item.week) }))}
              onChange={setWeek}
            />
          )}
          <small>
            {weekLabel(report.week)} · {formatDisplayDate(localDate(report.createdAt))} 작성
            {isLate && " · 이번 주 분석은 아직 없습니다"}
          </small>
          <p className="themeHeadline">{report.payload.headline}</p>
          <h3>테마</h3>
          <ul className="reviewPoints">
            {report.payload.themes.map((theme) => (
              <li key={theme.title}>
                <strong>{theme.title}</strong>
                <p>{theme.why}</p>
                <p><b>위험</b> {theme.risk}</p>
              </li>
            ))}
          </ul>
          <h3>5종목</h3>
          <div className="themePicks">
            {report.payload.picks.map((pick) => (
              <PickDetails key={`${report.week}-${pick.ticker}`} pick={pick} />
            ))}
          </div>
          <details>
            <summary>자료 출처 {report.payload.sources.length}개</summary>
            <ul className="reviewSources">
              {report.payload.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </article>
  );
}

const localDate = (time: string) => new Date(time).toLocaleDateString("sv-SE");

/** The chart loads once the stock is opened. */
function PickDetails({ pick }: { pick: ThemePick }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <strong>{pick.name}</strong>
          <small>{marketLabels[pick.market]} · {pick.ticker} · {pick.theme}</small>
        </span>
        <span>
          <b>{formatNativeAmount(pick.price, pick.currency)}</b>
          <small>작성 때 종가</small>
        </span>
      </summary>
      {isOpen && <StockChart name={pick.name} tickers={[pick.ticker]} range="3y" />}
      <dl className="pickReasons">
        <dt>고른 이유</dt>
        <dd>{pick.reason}</dd>
        <dt>확인한 숫자</dt>
        <dd>{pick.evidence}</dd>
        <dt>가장 큰 위험</dt>
        <dd>{pick.risk}</dd>
        <dt>틀렸다고 볼 신호</dt>
        <dd>{pick.exitSign}</dd>
      </dl>
    </details>
  );
}
