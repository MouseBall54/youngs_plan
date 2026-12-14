import { useEffect, useState } from "react";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Compass } from "lucide-react";
import { fetchThemeReports } from "./api";
import { formatNativeAmount } from "./assetRows";
import { formatDisplayDate, localDateString, marketLabels, shiftDate } from "./format";
import { StockButton } from "./StockChart";
import type { ThemePick, ThemeReport, ThemeReportPayload } from "./types";
import { PanelTitle } from "./ui";

const pageSize = 10;

/** Market themes and five stocks, written every Monday by `npm run report:weekly`. The latest is open; older weeks are a list. */
export function ThemeReportPanel() {
  const [reports, setReports] = useState<ThemeReport[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchThemeReports()
      .then(setReports)
      .catch((reason) => setError(reason instanceof Error ? reason.message : "주간 분석을 불러오지 못했습니다."));
  }, []);

  const latest = reports?.[0];
  const isLate = latest && latest.week <= shiftDate(localDateString(), -7);

  return (
    <article className="insightPanel themeReport">
      <PanelTitle icon={<Compass />} title="주간 테마와 5종목" detail="매주 월요일 Claude가 인터넷 자료를 읽고 씁니다. 내 자산은 반영하지 않은 일반 분석이며, 틀릴 수 있습니다." />
      {error && <span className="emptyText" role="alert">{error}</span>}
      {reports?.length === 0 && <span className="emptyText">아직 저장된 분석이 없습니다. 월요일 아침에 첫 분석이 올라옵니다.</span>}
      {latest && reports && (
        <>
          <small>
            {formatDisplayDate(latest.week)} 주 · {formatDisplayDate(localDate(latest.createdAt))} 작성
            {isLate && " · 이번 주 분석은 아직 없습니다"}
          </small>
          <ReportBody payload={latest.payload} />
          <PastReports reports={reports.slice(1)} />
        </>
      )}
    </article>
  );
}

const localDate = (time: string) => new Date(time).toLocaleDateString("sv-SE");

/** One line a week, newest first. Opening a week closes the one open before. */
function PastReports({ reports }: { reports: ThemeReport[] }) {
  const [page, setPage] = useState(1);
  if (reports.length === 0) return null;
  return (
    <section className="pastReports">
      <h3>지난 분석 {reports.length}개</h3>
      {reports.slice((page - 1) * pageSize, page * pageSize).map((item) => (
        <details name="pastReport" key={item.week}>
          <summary>
            <small>{formatDisplayDate(item.week)}</small>
            <strong>{item.payload.title ?? item.payload.headline}</strong>
          </summary>
          <div className="themeReport">
            <ReportBody payload={item.payload} />
          </div>
        </details>
      ))}
      {reports.length > pageSize && <Pagination label="지난 분석 페이지" page={page} totalItems={reports.length} pageSize={pageSize} onChange={setPage} />}
    </section>
  );
}

function ReportBody({ payload }: { payload: ThemeReportPayload }) {
  return (
    <>
      <p className="themeHeadline">{payload.headline}</p>
      <h3>5종목</h3>
      <div className="themePicks">
        {payload.picks.map((pick) => (
          <Pick key={pick.ticker} pick={pick} />
        ))}
      </div>
      <h3>테마와 위험</h3>
      <div className="themeTopics">
        {payload.themes.map((theme) => (
          <details key={theme.title}>
            <summary>{theme.title}</summary>
            <p>{theme.why}</p>
            <p><b>위험</b> {theme.risk}</p>
          </details>
        ))}
      </div>
      <details>
        <summary>자료 출처 {payload.sources.length}개</summary>
        <ul className="reviewSources">
          {payload.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

/** Opens the same chart as any other stock, with the reasons below it. */
function Pick({ pick }: { pick: ThemePick }) {
  const details = (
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
  );
  return (
    <StockButton name={pick.name} tickers={[pick.ticker]} range="3y" details={details}>
      <span>
        <strong>{pick.name}</strong>
        <small>{marketLabels[pick.market]} · {pick.ticker} · {pick.theme}</small>
      </span>
      <span>
        <b>{formatNativeAmount(pick.price, pick.currency)}</b>
        <small>작성 때 종가</small>
      </span>
    </StockButton>
  );
}
