/** What happened in 2026 and what is expected of 2027, as read on 2026-12-14. Prices are closes of 2026-12-11. */
export type ReviewFact = { label: string; value: string; detail: string };

export const review2026 = {
  asOf: "2026.12.11",
  world: [
    { label: "중동 전쟁", value: "2월 28일 시작", detail: "미국·이스라엘이 이란을 공격했고 호르무즈 해협이 막혔습니다. 4월 8일 휴전했지만 7월 8일 깨졌습니다." },
    { label: "브렌트유", value: "$61 → $85", detail: "3월 30일 $118까지 올랐습니다. 한 해 +39%입니다." },
    { label: "세계 성장률", value: "3.0%", detail: "IMF 7월 전망입니다. 전쟁 전인 1월에는 3.3%였습니다." },
    { label: "금 · 비트코인", value: "-14% · -46%", detail: "안전자산으로 꼽히는 금도 내렸습니다. 모두 달러 가격 기준입니다." }
  ],
  us: [
    { label: "기준금리", value: "4.00~4.25%", detail: "9월과 12월에 0.25%p씩 올렸습니다." },
    { label: "물가", value: "3.7%", detail: "11월 소비자물가 상승률입니다. 목표 2%를 크게 웃돕니다." },
    { label: "10년물 국채 금리", value: "4.16 → 4.88%", detail: "금리가 오르면 이미 산 채권의 가격은 내립니다." },
    { label: "AI 주식 급락", value: "11월 5일", detail: "하루에 나스닥 -5.5%, 반도체 지수 -12.3%였습니다. AI 투자 비용과 수익에 대한 의심이 이유로 꼽혔습니다." }
  ],
  korea: [
    { label: "코스피", value: "9,115 → 5,064", detail: "6월 22일이 고점이었습니다. 11월 25일에는 4,698까지 내렸습니다." },
    { label: "기준금리", value: "2.50 → 3.25%", detail: "7월, 8월, 11월에 0.25%p씩 올렸습니다." },
    { label: "성장률", value: "3.9%", detail: "한국은행 11월 전망입니다. 반도체 수출이 이끌었습니다." },
    { label: "원/달러 환율", value: "1,438 → 1,324원", detail: "6월 1,554원까지 올랐다가 내렸습니다. 달러 자산의 원화 가치가 줄었습니다." }
  ],
  next: [
    { label: "미국 금리", value: "4.6%", detail: "연준 위원들이 본 2027년 말 중간값입니다. 지금보다 0.5%p쯤 높습니다." },
    { label: "한국 성장률", value: "3.9~4.1%", detail: "KDI와 한국은행 전망입니다. KDI는 2027년 성장의 3분의 2가 반도체라고 봤습니다." },
    { label: "한국 물가", value: "2.4%", detail: "KDI와 한국은행 전망이 같습니다. 목표 2%보다 높아 금리가 바로 내리기는 어렵습니다." },
    { label: "세계 성장률", value: "3.4%", detail: "IMF 7월 전망입니다. 중동 상황과 유가에 따라 달라질 수 있습니다." }
  ],
  /** Household Finance and Welfare Survey, end of March 2026, per household. */
  household: { assetsKrw: 594_780_000, savingsKrw: 110_440_000, housingKrw: 456_380_000 },
  /** UBS Global Wealth Report 2026, net wealth per adult at the end of 2025. */
  perAdultUsd: [
    { name: "미국 평균", usd: 696_277 },
    { name: "한국 평균", usd: 311_260 },
    { name: "한국 중앙값", usd: 101_739 },
    { name: "세계 평균", usd: 84_718 }
  ],
  dates: [
    { date: "2027-01-27", text: "미국 기준금리 결정 (이후 3월 17일, 4월 28일, 6월 9일)" },
    { date: "2027-05-31", text: "2026년에 판 해외주식 양도소득세 신고·납부 마감" }
  ],
  sources: [
    { name: "연준 12월 전망 (FRED)", url: "https://fred.stlouisfed.org/blog/2026/12/fomc-summary-of-economic-projections-december-2026" },
    { name: "미국 11월 소비자물가 (BLS)", url: "https://www.bls.gov/news.release/cpi.nr0.htm" },
    { name: "한국은행 11월 통화정책방향", url: "https://www.bok.or.kr/portal/bbs/P0000559/view.do?depth=200690&menuNo=200690&nttId=11067084&programType=newsData&relate=Y" },
    { name: "KDI 하반기 전망 (아이뉴스24)", url: "https://m.inews24.com/v/2027591" },
    { name: "IMF 7월 세계경제전망", url: "https://www.imf.org/en/publications/weo/issues/2026/07/08/world-economic-outlook-update-july-2026" },
    { name: "11월 5~6일 급락 (Yahoo Finance)", url: "https://finance.yahoo.com/markets/world-indices/articles/wall-street-ai-sell-off-012837647.html" },
    { name: "11월 25일 코스피 (중앙데일리)", url: "https://www.koreajoongangdaily.com/business/kospi-plunges-back-below-5000-as-chip-selloff-returns/12990750" },
    { name: "이란 전쟁 (위키백과)", url: "https://en.wikipedia.org/wiki/2026_Iran_war" },
    { name: "가계금융복지조사 (세계일보)", url: "https://www.segye.com/newsView/20261203520456" },
    { name: "1인당 자산 (UBS, 위키백과 정리)", url: "https://en.wikipedia.org/wiki/List_of_countries_by_wealth_per_adult" }
  ]
};
