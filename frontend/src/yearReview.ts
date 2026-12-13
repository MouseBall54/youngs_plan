import { compactKrw, compactSignedKrw, formatDisplayDate, formatPercent, formatSignedPercent } from "./format";
import type { YearReview } from "./types";

export type ReviewPoint = { title: string; figure: string; detail: string };

const percent = (fraction: number) => formatPercent(fraction * 100);
const signed = (fraction: number) => formatSignedPercent(fraction * 100);
const points = (fraction: number) => `${Math.abs(Math.round(fraction * 1000) / 10).toLocaleString("ko-KR")}%p`;

/** The holding bought again and again below its average cost that lost the most. */
function averagedDown(review: YearReview) {
  return [...review.holdings].reverse().find((item) => item.gainKrw < 0 && item.lowerBuyCount >= 3 && !/국채|SHV/.test(item.name));
}

/** Share of the year's money that went in up to the month the gain peaked. */
function flowBeforeBest(review: YearReview) {
  const paid = review.months.filter((item) => item.flowKrw > 0);
  const before = paid.filter((item) => item.month <= review.best.date.slice(0, 7));
  const total = (rows: typeof paid) => rows.reduce((sum, item) => sum + item.flowKrw, 0);
  return total(paid) > 0 ? { krw: total(before), share: total(before) / total(paid) } : null;
}

/** Share of the financial assets that moves with the dollar, won funds that hold US stocks included. */
export function dollarShare(review: YearReview) {
  return review.endKrw > 0 ? (review.holds.dollarKrw + review.holds.usFundKrw) / review.endKrw : 0;
}

export function reviewHeadline(review: YearReview) {
  if (review.rate > 0 && review.gainKrw < 0) return "수익률은 플러스였지만, 돈을 많이 넣은 뒤에 시장이 내려 번 돈은 마이너스입니다.";
  if (review.rate <= 0 && review.gainKrw > 0) return "수익률은 마이너스였지만, 돈이 많이 들어 있을 때 올라 번 돈은 플러스입니다.";
  return review.gainKrw >= 0 ? "수익률과 번 돈이 모두 플러스입니다." : "수익률과 번 돈이 모두 마이너스입니다.";
}

/** Each check goes to one side or the other by its figures alone. */
export function reviewPoints(review: YearReview): { good: ReviewPoint[]; bad: ReviewPoint[] } {
  const good: ReviewPoint[] = [];
  const bad: ReviewPoint[] = [];

  const sp500 = review.benchmarks.find((item) => item.key === "sp500");
  if (sp500) {
    const gap = review.gainKrw - sp500.sameMoneyGainKrw;
    (gap >= 0 ? good : bad).push({
      title: gap >= 0 ? "S&P 500에 넣었을 때보다 나았습니다" : "S&P 500에 넣었을 때보다 못했습니다",
      figure: compactSignedKrw(gap),
      detail: `같은 날 같은 돈을 S&P 500에 넣었다면 ${compactSignedKrw(sp500.sameMoneyGainKrw)}원, 실제는 ${compactSignedKrw(review.gainKrw)}원입니다.`
    });
  }

  const soldKrw = review.sales.reduce((sum, item) => sum + item.soldKrw, 0);
  const keptKrw = soldKrw - review.sales.reduce((sum, item) => sum + item.nowKrw, 0);
  if (soldKrw > 0) {
    const most = [...review.sales].sort((a, b) => (b.soldKrw - b.nowKrw - (a.soldKrw - a.nowKrw)) * Math.sign(keptKrw || 1))[0];
    (keptKrw >= 0 ? good : bad).push({
      title: keptKrw >= 0 ? "판 주식이 그 뒤에 내렸습니다" : "판 주식이 그 뒤에 올랐습니다",
      figure: compactSignedKrw(keptKrw),
      detail: `${compactKrw(soldKrw)}원에 판 주식이 지금은 ${compactKrw(soldKrw - keptKrw)}원입니다. ${most.name}의 차이가 ${compactKrw(Math.abs(most.soldKrw - most.nowKrw))}원으로 가장 큽니다.`
    });
  }

  const winners = review.holdings.filter((item) => item.gainKrw > 0).slice(0, 2);
  if (winners.length > 0) {
    good.push({
      title: `${winners.map((item) => item.name).join(", ")}에서 벌었습니다`,
      figure: compactSignedKrw(winners.reduce((sum, item) => sum + item.gainKrw, 0)),
      detail: `올해 번 종목은 ${review.holdings.filter((item) => item.gainKrw > 0).length}개, 잃은 종목은 ${review.holdings.filter((item) => item.gainKrw < 0).length}개입니다.`
    });
  }

  const kospi = review.benchmarks.find((item) => item.key === "kospi");
  if (kospi) {
    const gap = review.stockRate - kospi.krwRate;
    (gap >= 0 ? good : bad).push({
      title: gap >= 0 ? "주식 수익률이 코스피를 앞섰습니다" : "주식 수익률이 코스피에 뒤졌습니다",
      figure: `${gap >= 0 ? "+" : "-"}${points(gap)}`,
      detail: `내 주식은 ${signed(review.stockRate)}, 코스피는 ${signed(kospi.krwRate)}입니다.`
    });
  }

  const gaveBackKrw = review.best.gainKrw - review.gainKrw;
  if (review.best.gainKrw > 0 && gaveBackKrw > review.best.gainKrw / 2) {
    bad.push({
      title: "한때 번 돈을 지키지 못했습니다",
      figure: compactSignedKrw(-gaveBackKrw),
      detail: `${formatDisplayDate(review.best.date)}에는 ${compactSignedKrw(review.best.gainKrw)}원이었습니다. 수익률로는 고점에서 ${signed(review.drawdown.rate)}까지 내렸습니다.`
    });
  }

  if (review.fxKrw !== 0) {
    (review.fxKrw > 0 ? good : bad).push({
      title: review.fxKrw > 0 ? "환율 덕을 봤습니다" : "환율에서 잃었습니다",
      figure: compactSignedKrw(review.fxKrw),
      detail: `금융자산의 ${percent(dollarShare(review))}가 달러를 따라 움직입니다. 이 금액은 달러로 가진 자산만 계산한 것입니다.`
    });
  }

  const repeated = averagedDown(review);
  if (repeated) {
    bad.push({
      title: `${repeated.name}: 내릴 때마다 더 샀습니다`,
      figure: compactSignedKrw(repeated.gainKrw),
      detail: `${repeated.buyCount}번 사면서 ${repeated.lowerBuyCount}번은 평균 매수가보다 낮은 가격에 더 샀습니다. 그렇게 넣은 돈이 ${compactKrw(repeated.lowerBuyKrw)}원입니다.`
    });
  }
  return { good, bad };
}

/** What the year's figures leave to decide. Questions to settle beforehand, never what to buy or sell. */
export function nextYearRules(review: YearReview): ReviewPoint[] {
  const rules: ReviewPoint[] = [];
  const repeated = averagedDown(review);
  if (repeated) {
    rules.push({
      title: "한 종목에 넣을 최대 금액은?",
      figure: compactKrw(repeated.lowerBuyKrw),
      detail: `${repeated.name}에 더 산 금액입니다. 한도와 추가 매수 횟수를 사기 전에 적어 두면 계속 늘어나는 것을 막을 수 있습니다.`
    });
  }
  const flow = flowBeforeBest(review);
  if (flow && flow.share > 0.5) {
    rules.push({
      title: "큰돈은 몇 번에 나눠 넣을까?",
      figure: percent(flow.share),
      detail: `올해 넣은 돈 중 고점이던 ${Number(review.best.date.slice(5, 7))}월까지 들어간 비율입니다. 날짜와 금액을 미리 정하면 한 시점에 몰리지 않습니다.`
    });
  }
  if (review.best.gainKrw > 0 && review.best.gainKrw - review.gainKrw > review.best.gainKrw / 2) {
    rules.push({
      title: "얼마나 오르거나 내리면 다시 볼까?",
      figure: signed(review.drawdown.rate),
      detail: "올해 고점에서 가장 많이 내린 폭입니다. 비중을 다시 맞출 기준이 있으면 급락한 날 즉석에서 정하지 않아도 됩니다."
    });
  }
  rules.push({
    title: "달러 비중은 어느 정도가 편할까?",
    figure: percent(dollarShare(review)),
    detail: "미국 주식에 투자하는 원화 ETF까지 더한 비율입니다. 쓸 돈이 원화라면 환율이 내릴 때 견딜 수 있는 폭부터 정해야 합니다."
  });
  const maturing = review.holds.maturities.filter((item) => item.date.startsWith(String(review.year + 1)));
  const waitingKrw = review.holds.cashKrw + maturing.reduce((sum, item) => sum + item.valueKrw, 0);
  if (waitingKrw > 0) {
    rules.push({
      title: "현금은 어디에 쓸 돈일까?",
      figure: compactKrw(waitingKrw),
      detail: `지금 현금${maturing.length > 0 ? `과 ${review.year + 1}년에 만기가 오는 채권` : ""}입니다. 비상금, 쓸 날이 정해진 돈, 투자할 돈으로 먼저 나누세요.`
    });
  }
  return rules;
}

/** How much the assets held now would move. Simple shares of today's values, not a forecast. */
export function whatIf(review: YearReview) {
  const { holds } = review;
  const top = holds.topStocks[0];
  return [
    { label: "환율이 10% 움직이면", valueKrw: (holds.dollarKrw + holds.usFundKrw) * 0.1 },
    { label: "가진 주식이 모두 20% 움직이면", valueKrw: holds.stockKrw * 0.2 },
    ...(top ? [{ label: `${top.name}만 30% 움직이면`, valueKrw: top.valueKrw * 0.3 }] : [])
  ];
}
