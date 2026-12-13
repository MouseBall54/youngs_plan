/** Days worth knowing about since 2026, as read on 2026-12-14. US events are on the US date. */
import { compactKrw, isInternalCashMove, isZeroQuantityTrade, transactionLabel } from "./format";
import type { AssetValuation, AssetTransaction } from "./types";

export type IssueKind = "rate" | "data" | "market" | "closed" | "mine" | "trade";
export type Issue = { date: string; kind: IssueKind; title: string; detail: string; trades?: AssetTransaction[] };

export const issueKinds: Record<IssueKind, { label: string; color: string }> = {
  rate: { label: "금리 결정", color: "var(--chart-1)" },
  data: { label: "미국 지표", color: "var(--chart-2)" },
  market: { label: "시장 사건", color: "var(--chart-3)" },
  closed: { label: "휴장", color: "var(--chart-neutral)" },
  mine: { label: "내 일정", color: "var(--chart-5)" },
  trade: { label: "내 거래", color: "var(--chart-4)" }
};

export const firstIssueMonth = "2026-01";
export const lastIssueMonth = "2027-12";

const fed: Array<[date: string, title: string, detail: string]> = [
  ["2026-01-28", "미국 기준금리 동결", "3.50~3.75%"],
  ["2026-03-18", "미국 기준금리 동결", "3.50~3.75%, 경제 전망 발표"],
  ["2026-04-29", "미국 기준금리 동결", "3.50~3.75%"],
  ["2026-06-17", "미국 기준금리 동결", "3.50~3.75%, 경제 전망 발표"],
  ["2026-07-29", "미국 기준금리 동결", "3.50~3.75%"],
  ["2026-09-16", "미국 기준금리 0.25%p 인상", "3.75~4.00%, 경제 전망 발표"],
  ["2026-10-28", "미국 기준금리 동결", "3.75~4.00%"],
  ["2026-12-09", "미국 기준금리 0.25%p 인상", "4.00~4.25%, 경제 전망 발표"],
  ["2027-01-27", "미국 기준금리 결정", "잠정 일정"],
  ["2027-03-17", "미국 기준금리 결정", "경제 전망 발표, 잠정 일정"],
  ["2027-04-28", "미국 기준금리 결정", "잠정 일정"],
  ["2027-06-09", "미국 기준금리 결정", "경제 전망 발표, 잠정 일정"],
  ["2027-07-28", "미국 기준금리 결정", "잠정 일정"],
  ["2027-09-15", "미국 기준금리 결정", "경제 전망 발표, 잠정 일정"],
  ["2027-11-17", "미국 기준금리 결정", "2027년 마지막 회의, 경제 전망 발표, 잠정 일정"]
];

const bok: Array<[date: string, title: string, detail: string]> = [
  ["2026-01-15", "한국 기준금리 동결", "2.50%"],
  ["2026-02-26", "한국 기준금리 동결", "2.50%"],
  ["2026-04-10", "한국 기준금리 동결", "2.50%"],
  ["2026-05-28", "한국 기준금리 동결", "2.50%"],
  ["2026-07-16", "한국 기준금리 0.25%p 인상", "2.75%"],
  ["2026-08-27", "한국 기준금리 0.25%p 인상", "3.00%"],
  ["2026-10-22", "한국 기준금리 동결", "3.00%"],
  ["2026-11-26", "한국 기준금리 0.25%p 인상", "3.25%"],
  ...["2027-01-14", "2027-02-25", "2027-04-09", "2027-05-27", "2027-07-15", "2027-08-26", "2027-10-15", "2027-11-25"].map(
    (date): [string, string, string] => [date, "한국 기준금리 결정", "한국은행이 발표한 예정일"]
  )
];

const cpi = [
  "2026-01-13", "2026-02-13", "2026-03-11", "2026-04-10", "2026-05-12", "2026-06-10", "2026-07-14", "2026-08-12", "2026-09-11", "2026-10-14", "2026-11-10", "2026-12-10",
  "2027-01-13", "2027-02-11", "2027-03-10", "2027-04-13", "2027-05-12", "2027-06-10", "2027-07-14", "2027-08-11", "2027-09-14", "2027-10-14", "2027-11-10", "2027-12-10"
];

const cpiResults: Record<string, string> = {
  "2026-10-14": "1년 전보다 3.7% 올라 예상(3.6%)보다 높았습니다.",
  "2026-12-10": "1년 전보다 3.7% 올랐습니다."
};

const jobs = [
  "2026-01-09", "2026-02-11", "2026-03-06", "2026-04-03", "2026-05-08", "2026-06-05", "2026-07-02", "2026-08-07", "2026-09-04", "2026-10-02", "2026-11-06", "2026-12-04",
  "2027-01-08", "2027-02-05", "2027-03-05", "2027-04-02", "2027-05-07", "2027-06-04", "2027-07-02", "2027-08-06", "2027-09-03", "2027-10-08", "2027-11-05", "2027-12-03"
];

const koreaClosed: Record<string, string> = {
  "2026-01-01": "신정", "2026-02-16": "설 연휴", "2026-02-17": "설날", "2026-02-18": "설 연휴", "2026-03-02": "삼일절 대체공휴일", "2026-05-01": "노동절",
  "2026-05-05": "어린이날", "2026-05-25": "부처님오신날 대체공휴일", "2026-06-03": "지방선거", "2026-07-17": "제헌절", "2026-08-17": "광복절 대체공휴일",
  "2026-09-24": "추석 연휴", "2026-09-25": "추석", "2026-10-05": "개천절 대체공휴일", "2026-10-09": "한글날", "2026-12-25": "성탄절", "2026-12-31": "연말 휴장",
  "2027-01-01": "신정", "2027-02-08": "설 연휴", "2027-02-09": "설날 대체공휴일", "2027-03-01": "삼일절", "2027-05-03": "노동절 대체공휴일", "2027-05-05": "어린이날",
  "2027-05-13": "부처님오신날", "2027-07-19": "제헌절 대체공휴일", "2027-08-16": "광복절 대체공휴일", "2027-09-14": "추석 연휴", "2027-09-15": "추석",
  "2027-09-16": "추석 연휴", "2027-10-04": "개천절 대체공휴일", "2027-10-11": "한글날 대체공휴일", "2027-12-27": "성탄절 대체공휴일", "2027-12-31": "연말 휴장"
};

const usClosed: Record<string, string> = {
  "2026-01-01": "새해 첫날", "2026-01-19": "마틴 루서 킹의 날", "2026-02-16": "대통령의 날", "2026-04-03": "성금요일", "2026-05-25": "메모리얼 데이",
  "2026-06-19": "준틴스", "2026-07-03": "독립기념일 대체 휴일", "2026-09-07": "노동절", "2026-11-26": "추수감사절", "2026-12-25": "성탄절",
  "2027-01-01": "새해 첫날", "2027-01-18": "마틴 루서 킹의 날", "2027-02-15": "대통령의 날", "2027-03-26": "성금요일", "2027-05-31": "메모리얼 데이",
  "2027-06-18": "준틴스 대체 휴일", "2027-07-05": "독립기념일 대체 휴일", "2027-09-06": "노동절", "2027-11-25": "추수감사절", "2027-12-24": "성탄절 대체 휴일"
};

const usShort = ["2026-11-27", "2026-12-24", "2027-11-26"];

const market: Array<[date: string, title: string, detail: string]> = [
  ["2026-01-20", "S&P 500 -2.06%", "트럼프 대통령이 그린란드 문제로 유럽 8개국에 관세를 예고했습니다."],
  ["2026-02-20", "미국 대법원, 상호관세 무효 판결", "비상경제권한법으로는 관세를 매길 수 없다고 6 대 3으로 판결했습니다."],
  ["2026-02-28", "미국·이스라엘, 이란 공격", "이후 호르무즈 해협이 막히고 유가가 뛰었습니다."],
  ["2026-03-03", "코스피 -7.24%", "이란 공격 뒤 열린 첫 거래일입니다."],
  ["2026-03-04", "코스피 -12.06%", "중동 전쟁과 외국인 매도로 서킷브레이커가 걸렸습니다. 2026년 최대 하락률입니다."],
  ["2026-03-05", "코스피 +9.63%", "이란과의 협상 기대로 전날 하락분의 일부를 되찾았습니다."],
  ["2026-03-31", "S&P 500 +2.91%", "2026년 들어 이날까지 가장 큰 하루 상승률입니다."],
  ["2026-04-01", "코스피 +8.44%", "전날 밤 미국 증시가 크게 오른 뒤 따라 올랐습니다."],
  ["2026-04-08", "미국·이란 2주 휴전", "코스피 +6.87%, S&P 500 +2.51%."],
  ["2026-04-13", "미국, 이란 항구 봉쇄", "휴전 중에도 해상 긴장이 이어졌습니다."],
  ["2026-05-21", "코스피 +8.42%", "삼성전자 임금 합의와 엔비디아 실적이 함께 작용했습니다."],
  ["2026-05-22", "케빈 워시 연준 의장 취임", "제롬 파월의 후임입니다."],
  ["2026-06-05", "S&P 500 -2.64%", "브로드컴의 AI 매출 전망과 예상보다 강한 고용지표가 부담이었습니다."],
  ["2026-06-08", "코스피 -8.29%", "미국 반도체주 하락이 이어졌고 환율은 장중 1,555원까지 올랐습니다."],
  ["2026-06-09", "코스피 +8.18%", "전날 급락의 반발 매수가 들어왔습니다."],
  ["2026-06-17", "미국·이란 양해각서", "전쟁을 끝내기 위한 합의문이지만 3주 뒤 휴전이 깨졌습니다."],
  ["2026-06-22", "코스피 최고치 9,114.55", "2026년 12월 11일까지의 가장 높은 종가입니다."],
  ["2026-06-23", "코스피 -9.99%", "반도체 차익실현과 MSCI 선진국지수 편입 불발이 겹쳤습니다."],
  ["2026-07-02", "코스피 -7.89%", "메타의 클라우드 사업 소식에 메모리 수요가 정점이라는 걱정이 커졌습니다."],
  ["2026-07-08", "미국·이란 휴전 파기", "유가가 다시 올랐습니다."],
  ["2026-07-13", "코스피 -8.95%", "메모리 업황 걱정과 주말 호르무즈 충돌이 겹쳤습니다."],
  ["2026-07-28", "코스피 -10.84%", "중국 메모리 업체의 증설 걱정으로 반도체주가 급락했습니다."],
  ["2026-07-31", "코스피 +17.91%", "역대 최대 상승률입니다. 미국 반도체주 반등과 과도한 하락에 대한 반발 매수가 배경입니다."],
  ["2026-10-06", "S&P 500·나스닥 최고치", "2026년 12월 11일까지의 가장 높은 종가입니다."],
  ["2026-10-15", "코스피 -7.57%", "예상보다 높은 미국 물가와 AI 투자 수익성 걱정이 겹쳤습니다."],
  ["2026-11-03", "미국 중간선거", "민주당이 상원과 하원 모두 다수당이 됐습니다."],
  ["2026-11-05", "S&P 500 -4.36%", "나스닥 -5.52%, 필라델피아 반도체지수 -12.25%. 2026년 S&P 500의 최대 하락률입니다."],
  ["2026-11-06", "코스피 5,000 붕괴", "장중 5,000 아래로 내려가며 서킷브레이커가 걸렸습니다."],
  ["2026-11-20", "S&P 500 -3.70%", "이틀 동안 5.6% 내렸습니다."],
  ["2026-11-23", "S&P 500 +4.73%", "젠슨 황의 엔비디아 복귀 소식에 급등했습니다."],
  ["2026-11-25", "코스피 -6.16%", "4,697.51로 마감했습니다."],
  ["2026-12-10", "S&P 500 -2.91%", "금리 인상 다음 날 물가가 3.7%로 나왔고 AI 투자 걱정이 겹쳤습니다."],
  ["2026-12-11", "코스피 -5.36%", "AI 인프라 자금 조달 걱정으로 반도체주가 내렸습니다."]
];

const myDates: Array<[date: string, title: string, detail: string]> = [
  ["2026-12-29", "2026년 세금에 들어가는 마지막 해외주식 매도일", "미국 날짜 기준입니다. 증권사마다 다를 수 있으니 미리 확인하세요."],
  ["2027-05-01", "해외주식 양도소득세 신고 시작", "2026년에 판 해외주식이 대상입니다."],
  ["2027-05-31", "해외주식 양도소득세 신고·납부 마감", "2026년에 판 해외주식이 대상입니다."]
];

export const issueSources = [
  { name: "연준 회의 일정", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" },
  { name: "한국은행 통화정책방향 회의 일정", url: "https://www.bok.or.kr/portal/singl/crncyPolicyDrcMtg/listYear.do?mtgSe=A&menuNo=200755" },
  { name: "한국은행 2027년 일정 보도", url: "https://biz.sbs.co.kr/article/20000343023" },
  { name: "미국 노동통계국 물가 발표 일정", url: "https://www.bls.gov/schedule/news_release/cpi.htm" },
  { name: "미국 노동통계국 고용 발표 일정", url: "https://www.bls.gov/schedule/news_release/empsit.htm" },
  { name: "2026년 물가·고용 발표일 정리", url: "https://chartwatch.tv/cpi-nfp-release-dates" },
  { name: "뉴욕증권거래소 휴장일", url: "https://www.nyse.com/markets/hours-calendars" },
  { name: "2027년 한국 증시 휴장일 보도", url: "https://www.dpi1004.com/19498" }
];

const isUsSummerTime = (date: string) => (date >= "2026-03-08" && date < "2026-11-01") || (date >= "2027-03-14" && date < "2027-11-07");
const releaseTime = (date: string) => `한국 시각 밤 ${isUsSummerTime(date) ? "9시 30분" : "10시 30분"}`;

const rows = (kind: IssueKind, list: Array<[string, string, string]>): Issue[] => list.map(([date, title, detail]) => ({ date, kind, title, detail }));

export const publicIssues: Issue[] = [
  ...rows("rate", fed.map(([date, title, detail]) => [date, title, `${detail}. 한국 시각 다음 날 새벽 ${isUsSummerTime(date) ? 3 : 4}시에 나옵니다.`])),
  ...rows("rate", bok),
  ...rows("data", cpi.map((date) => [date, "미국 소비자물가 발표", [cpiResults[date], releaseTime(date)].filter(Boolean).join(" ")])),
  ...rows("data", jobs.map((date) => [date, "미국 고용지표 발표", releaseTime(date)])),
  ...rows("market", market),
  ...rows("closed", Object.entries(koreaClosed).map(([date, name]) => [date, "한국 증시 휴장", date < "2027-01-04" ? name : `${name}. 거래소 공지 전이라 바뀔 수 있습니다.`])),
  ...rows("closed", Object.entries(usClosed).map(([date, name]) => [date, "미국 증시 휴장", name])),
  ...rows("closed", usShort.map((date) => [date, "미국 증시 조기 마감", `한국 시각 다음 날 새벽 3시에 끝납니다.`])),
  ...rows("mine", myDates)
];

/** The user's own trades and maturities plus public events, in date order with a day's trades first. */
export function buildIssues(transactions: AssetTransaction[], assets: AssetValuation[]): Issue[] {
  const trades = new Map<string, AssetTransaction[]>();
  for (const item of transactions) {
    if (isInternalCashMove(item) || isZeroQuantityTrade(item)) continue;
    trades.set(item.transactionDate, [...(trades.get(item.transactionDate) ?? []), item]);
  }
  const maturities = new Map<string, Issue & { valueKrw: number }>();
  for (const item of assets) {
    if (!item.maturityDate) continue;
    const key = `${item.maturityDate}|${item.name}`;
    const valueKrw = (maturities.get(key)?.valueKrw ?? 0) + item.valueKrw;
    maturities.set(key, { date: item.maturityDate, kind: "mine", title: `${item.name} 만기`, detail: `지금 가치 ${compactKrw(valueKrw)}원`, valueKrw });
  }
  return [
    ...[...trades].map(([date, items]): Issue => {
      const labels = new Set(items.map(transactionLabel));
      return { date, kind: "trade", title: `${labels.size === 1 ? [...labels][0] : "거래"} ${items.length}건`, detail: "", trades: items };
    }),
    ...publicIssues,
    ...maturities.values()
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** The days of a month for a grid that starts on Sunday; empty strings fill the first week. */
export function monthDays(month: string) {
  const first = new Date(`${month}-01T00:00:00.000Z`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array<string>(first.getUTCDay()).fill(""), ...Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
}

export function shiftMonth(month: string, by: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}
