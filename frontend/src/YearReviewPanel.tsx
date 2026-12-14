import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Carousel, type CarouselHandle } from "@astryxdesign/core/Carousel";
import { BookOpen } from "lucide-react";
import { fetchYearReview } from "./api";
import { compactKrw, compactSignedKrw, formatDisplayDate, formatPercent, formatSignedPercent, gainClass } from "./format";
import type { Summary, YearReview } from "./types";
import { PanelTitle } from "./ui";
import { dollarShare, nextYearRules, reviewHeadline, type ReviewPoint, reviewPoints, whatIf } from "./yearReview";
import { review2026, type ReviewFact } from "./yearReview2026";

type Card = { part: string; title: string; body: ReactNode };

const signedRate = (fraction: number) => formatSignedPercent(fraction * 100);

/** The year in cards to flip through: the world, then the user's own figures, then the year ahead. */
export function YearReviewPanel({ summary }: { summary: Summary }) {
  const [review, setReview] = useState<YearReview | null>(null);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const carousel = useRef<CarouselHandle>(null);
  const isReviewed = summary.date.startsWith("2026");

  // The summary is new whenever trades or prices change.
  useEffect(() => {
    if (!isReviewed) return;
    let isCurrent = true;
    setError("");
    fetchYearReview(2026)
      .then((result) => isCurrent && setReview(result))
      .catch((reason) => isCurrent && setError(reason instanceof Error ? reason.message : "올해 결산을 불러오지 못했습니다."));
    return () => {
      isCurrent = false;
    };
  }, [summary, isReviewed]);

  // Only 2026 has been written up.
  if (!isReviewed) return null;
  const cards = review ? reviewCards(review) : [];

  return (
    <article className="insightPanel reviewPanel">
      <PanelTitle icon={<BookOpen />} title="2026년 투자 결산" detail="옆으로 넘겨 보세요. 내 숫자는 거래와 시세가 바뀌면 다시 계산합니다." />
      {error && <span className="emptyText" role="alert">{error}</span>}
      {!error && !review && <span className="emptyText">한 해 기록을 계산하는 중입니다.</span>}
      {!error && review && (
        <>
          <div
            onScrollCapture={(event) => {
              const area = event.target as HTMLElement;
              if (area.clientWidth > 0) setIndex(Math.round(area.scrollLeft / area.clientWidth));
            }}
          >
            <Carousel label="2026년 투자 결산" handleRef={carousel} hasSnap hasButtons={false} hasEdgeFade={false} gap={0} className="reviewCards">
              {cards.map((card) => (
                <section className="reviewCard" key={card.title}>
                  <small>{card.part}</small>
                  <h3>{card.title}</h3>
                  {card.body}
                </section>
              ))}
            </Carousel>
          </div>
          <nav className="reviewPager" aria-label="결산 카드 넘기기">
            <Button label="이전" variant="secondary" isDisabled={index === 0} onClick={() => carousel.current?.scrollTo(index - 1)} />
            <span aria-live="polite">
              {index + 1} / {cards.length}
            </span>
            <Button label="다음" variant="secondary" isDisabled={index >= cards.length - 1} onClick={() => carousel.current?.scrollTo(index + 1)} />
          </nav>
        </>
      )}
    </article>
  );
}

function reviewCards(review: YearReview): Card[] {
  const { good, bad } = reviewPoints(review);
  const { holds } = review;
  const mine = { key: "mine", name: "내 금융자산", krwRate: review.rate, sameMoneyGainKrw: review.gainKrw };
  const winners = review.holdings.filter((item) => item.gainKrw > 0).slice(0, 4);
  const losers = review.holdings.filter((item) => item.gainKrw < 0).slice(-4).reverse();
  const perPersonUsd = holds.totalKrw / Math.max(holds.people, 1) / holds.usdRate;
  const dates = [...review2026.dates, ...holds.maturities.filter((item) => item.date.startsWith("2027")).map((item) => ({ date: item.date, text: `${item.name} 만기, 지금 가치 ${compactKrw(item.valueKrw)}원` }))].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return [
    {
      part: "한눈에 보기",
      title: `올해 ${review.gainKrw >= 0 ? "번" : "잃은"} 돈 ${compactKrw(Math.abs(review.gainKrw))}원`,
      body: (
        <>
          <p className="reviewLead">{reviewHeadline(review)}</p>
          <Rows
            rows={[
              { label: "올해 금융자산 수익률", value: signedRate(review.rate), gain: review.rate },
              ...review.benchmarks.filter((item) => item.key === "sp500" || item.key === "kospi").map((item) => ({ label: `${item.name} (원화)`, value: signedRate(item.krwRate), gain: item.krwRate })),
              { label: "올해 새로 넣은 돈", value: `${compactSignedKrw(review.flowKrw)}원` }
            ]}
          />
          <p>
            {formatDisplayDate(review.from)}부터 {formatDisplayDate(review.to)}까지, 부동산을 뺀 금융자산 기준입니다. 수익률은 돈을 넣고 뺀 영향을 없앤 값이라 지수와 바로 비교할 수 있습니다.
          </p>
        </>
      )
    },
    { part: "2026년 세계", title: "전쟁과 고유가", body: <Facts facts={review2026.world} /> },
    { part: "2026년 미국", title: "다시 오른 금리, 꺾인 AI 주식", body: <Facts facts={review2026.us} /> },
    { part: "2026년 한국", title: "반도체로 오르고, 반도체로 내렸다", body: <Facts facts={review2026.korea} /> },
    {
      part: "내 자산",
      title: `${compactKrw(review.startKrw)}원에서 ${compactKrw(review.endKrw)}원으로`,
      body: (
        <>
          <Bars
            rows={[
              { label: "새로 넣은 돈", valueKrw: review.flowKrw, isNeutral: true },
              { label: "가격 변동", valueKrw: review.priceKrw },
              { label: "환율 변동", valueKrw: review.fxKrw },
              { label: "배당·이자", valueKrw: review.incomeKrw }
            ]}
          />
          <p>늘어난 금액은 대부분 새로 넣은 돈입니다. 현금 잔액을 기록하기 전에 산 주식도 새로 넣은 돈으로 셉니다. 수수료와 앱에 적지 않은 배당은 빠져 있습니다.</p>
        </>
      )
    },
    {
      part: "내 자산",
      title: `${Number(review.best.date.slice(5, 7))}월 ${Number(review.best.date.slice(8))}일이 고점이었다`,
      body: (
        <>
          <Bars rows={review.months.map((item) => ({ label: `${Number(item.month.slice(5))}월`, valueKrw: item.gainKrw }))} />
          <p>
            {formatDisplayDate(review.best.date)}에 올해 손익이 {compactSignedKrw(review.best.gainKrw)}원으로 가장 높았고, 지금은 {compactSignedKrw(review.gainKrw)}원입니다.
          </p>
        </>
      )
    },
    {
      part: "시장과 비교",
      title: "수익률은 시장에서 어디쯤일까",
      body: (
        <>
          <Rows
            rows={[mine, { key: "stock", name: "내 주식만", krwRate: review.stockRate }, ...review.benchmarks]
              .sort((a, b) => b.krwRate - a.krwRate)
              .map((item) => ({ label: item.name, value: signedRate(item.krwRate), gain: item.krwRate, isMine: item.key === "mine" || item.key === "stock" }))}
          />
          <p>
            모두 원화로 바꾼 수익률이고 지수에는 배당을 넣지 않았습니다. 내 금융자산에는 현금과 채권도 있어, 지수와 같은 조건으로 보려면 “내 주식만”을 보세요.
          </p>
          {review.benchmarks.length === 0 && <p role="status">지수를 불러오지 못했습니다.</p>}
        </>
      )
    },
    {
      part: "시장과 비교",
      title: "같은 돈을 지수에 넣었다면",
      body: (
        <>
          <Bars rows={[mine, ...review.benchmarks].sort((a, b) => b.sameMoneyGainKrw - a.sameMoneyGainKrw).map((item) => ({ label: item.name, valueKrw: item.sameMoneyGainKrw, isMine: item.key === "mine" }))} />
          <p>내가 돈을 넣고 뺀 날마다 같은 금액으로 지수를 샀다고 보고 계산했습니다. 언제 넣었는지까지 같게 맞춘 비교입니다.</p>
        </>
      )
    },
    {
      part: "내 자산",
      title: "어떤 종목이 벌고 잃었나",
      body: (
        <>
          <Bars rows={[...winners, ...losers].map((item) => ({ label: item.name, valueKrw: item.gainKrw }))} />
          <p>올해 가격, 환율, 실현손익, 배당을 모두 더한 금액입니다. 많이 번 종목과 많이 잃은 종목을 4개씩 보여 줍니다.</p>
        </>
      )
    },
    {
      part: "평균과 비교",
      title: "다른 집, 다른 나라와 견주면",
      body: (
        <>
          <Versus
            rows={[
              { label: "금융자산", mineKrw: review.endKrw, averageKrw: review2026.household.savingsKrw },
              { label: "부동산·보증금", mineKrw: holds.realEstateKrw, averageKrw: review2026.household.housingKrw },
              { label: "전체 자산", mineKrw: holds.totalKrw, averageKrw: review2026.household.assetsKrw }
            ]}
          />
          <p>한국 가구 평균은 2026년 3월 말 가계금융복지조사입니다. 금융자산은 보증금을 뺀 저축액과 비교했고, 전체 자산에는 자동차 등도 들어갑니다.</p>
          <Rows
            rows={[{ name: `우리 (${holds.people}명으로 나눔)`, usd: perPersonUsd, isMine: true }, ...review2026.perAdultUsd.map((item) => ({ ...item, isMine: false }))]
              .sort((a, b) => b.usd - a.usd)
              .map((item) => ({ label: item.name, value: `${(item.usd / 10_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만 달러`, isMine: item.isMine }))}
          />
          <p>성인 1인당 순자산(UBS, 2025년 말)입니다. 앱에는 빚을 적지 않으므로, 대출이 있다면 우리 순자산은 이보다 적습니다.</p>
        </>
      )
    },
    { part: "돌아보기", title: "잘한 점", body: <Points points={good} empty="숫자로 확인되는 잘한 점이 없습니다." /> },
    { part: "돌아보기", title: "아쉬운 점", body: <Points points={bad} empty="숫자로 확인되는 아쉬운 점이 없습니다." /> },
    { part: "2027년", title: "무엇이 시장을 움직일까", body: <><Facts facts={review2026.next} /><p>기관의 전망이며 자주 바뀝니다. IMF의 2026년 세계 성장률 전망도 1월 3.3%에서 7월 3.0%로 낮아졌습니다.</p></> },
    {
      part: "2027년",
      title: "내 자산은 얼마나 흔들릴까",
      body: (
        <>
          <Rows rows={whatIf(review).map((item) => ({ label: item.label, value: `±${compactKrw(item.valueKrw)}원` }))} />
          <p>지금 가진 자산 기준의 단순 계산이며 예측이 아닙니다. 달러를 따라 움직이는 자산은 금융자산의 {formatPercent(dollarShare(review) * 100)}입니다.</p>
          <h4>달력에 적어 둘 날</h4>
          <Rows rows={dates.map((item) => ({ label: item.text, value: formatDisplayDate(item.date).slice(5) }))} />
        </>
      )
    },
    {
      part: "2027년",
      title: "시작 전에 정해 둘 것",
      body: (
        <>
          <Points points={nextYearRules(review)} empty="" />
          <p>올해 숫자에서 나온 점검 질문이며, 종목이나 비중을 추천하는 투자 자문이 아닙니다.</p>
          <details>
            <summary>자료 출처</summary>
            <ul className="reviewSources">
              {review2026.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
                </li>
              ))}
              <li>주가, 환율, 유가, 금리: Yahoo Finance ({review2026.asOf} 종가)</li>
            </ul>
          </details>
        </>
      )
    }
  ];
}

function Facts({ facts }: { facts: ReviewFact[] }) {
  return <Points points={facts.map((fact) => ({ title: fact.label, figure: fact.value, detail: fact.detail }))} empty="" />;
}

function Points({ points, empty }: { points: ReviewPoint[]; empty: string }) {
  if (points.length === 0) return <p>{empty}</p>;
  return (
    <ul className="reviewPoints">
      {points.map((point) => (
        <li key={point.title}>
          <div>
            <strong>{point.title}</strong>
            <b>{point.figure}</b>
          </div>
          <p>{point.detail}</p>
        </li>
      ))}
    </ul>
  );
}

function Rows({ rows }: { rows: Array<{ label: string; value: string; gain?: number; isMine?: boolean }> }) {
  return (
    <dl className="reviewRows">
      {rows.map((row) => (
        <div className={row.isMine ? "mine" : undefined} key={row.label}>
          <dt>{row.label}</dt>
          <dd className={row.gain === undefined ? undefined : gainClass(row.gain)}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Gains grow to the right of the middle and losses to the left. */
function Bars({ rows }: { rows: Array<{ label: string; valueKrw: number; isNeutral?: boolean; isMine?: boolean }> }) {
  const most = Math.max(...rows.map((row) => Math.abs(row.valueKrw)), 1);
  return (
    <dl className="reviewBars">
      {rows.map((row) => (
        <div className={row.isMine ? "mine" : undefined} key={row.label}>
          <dt>{row.label}</dt>
          <dd>
            <i aria-hidden="true">
              <span
                className={row.isNeutral ? "neutral" : row.valueKrw >= 0 ? "up" : "down"}
                style={{ width: `${(Math.abs(row.valueKrw) / most) * 50}%`, [row.valueKrw >= 0 ? "left" : "right"]: "50%" }}
              />
            </i>
            <b className={row.isNeutral ? undefined : gainClass(row.valueKrw)}>{compactSignedKrw(row.valueKrw)}</b>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Versus({ rows }: { rows: Array<{ label: string; mineKrw: number; averageKrw: number }> }) {
  return (
    <table className="reviewVersus">
      <thead>
        <tr>
          <th scope="col">가구 기준</th>
          <th scope="col">우리</th>
          <th scope="col">한국 평균</th>
          <th scope="col">평균 대비</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>{compactKrw(row.mineKrw)}</td>
            <td>{compactKrw(row.averageKrw)}</td>
            <td><b>{formatPercent((row.mineKrw / row.averageKrw) * 100)}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
