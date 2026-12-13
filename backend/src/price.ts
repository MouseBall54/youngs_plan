import type { AssetMarket, AssetWithAccount, PriceSource, StockFigures, TickerSearchResult } from "./types.js";

export type MarketQuote = {
  price: number;
  date: string;
  symbol: string;
  source: Extract<PriceSource, "yahoo" | "stooq">;
};

export type FxQuote = {
  rate: number;
  date: string;
};

export type HistoricalMarketQuote = MarketQuote & {
  currency: string;
};

export type HistoricalFxQuote = FxQuote & {
  source: "yahoo";
};

export async function fetchLatestQuote(asset: Pick<AssetWithAccount, "ticker" | "market">): Promise<MarketQuote> {
  if (!asset.ticker?.trim()) {
    throw new Error("티커가 없습니다.");
  }

  const yahooQuote = await fetchYahooQuote(asset.ticker);
  if (yahooQuote) {
    return yahooQuote;
  }

  const symbol = normalizeStooqSymbol(asset.ticker, asset.market);
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(symbol)}&f=sd2t2ohlcv&h&e=csv`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`가격 조회 실패 (${response.status})`);
  }

  const text = await response.text();
  const quote = parseStooqQuote(text, symbol);

  if (!quote) {
    throw new Error("가격 데이터를 찾지 못했습니다.");
  }

  return quote;
}

export async function searchTickers(query: string, market?: AssetMarket): Promise<TickerSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const inMarket = (result: TickerSearchResult) => market === undefined || result.market === market;
  const [named, yahoo] = await Promise.all([searchNaverTickers(trimmed), searchYahooTickers(trimmed)]);
  return mergeTickerResults([...named, ...searchKoreanTickers(trimmed), ...yahoo].filter(inMarket)).slice(0, 8);
}

/** Knows Korean names of US stocks, which Yahoo does not. */
async function searchNaverTickers(query: string): Promise<TickerSearchResult[]> {
  try {
    const response = await fetch(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(query)}&target=stock`, {
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) return [];
    return parseNaverTickers((await response.json()) as Parameters<typeof parseNaverTickers>[0]);
  } catch {
    return [];
  }
}

export function parseNaverTickers(body: { items?: Array<{ code: string; name: string; typeCode: string; nationCode: string }> }): TickerSearchResult[] {
  return (body.items ?? []).flatMap((item): TickerSearchResult[] => {
    if (item.nationCode === "USA") {
      return [{ symbol: item.code.replace(/[. ]/, "-"), name: item.name, exchange: item.typeCode, market: "us", currency: "USD" }];
    }
    const suffix = { KOSPI: ".KS", KOSDAQ: ".KQ" }[item.typeCode];
    return suffix ? [{ symbol: `${item.code}${suffix}`, name: item.name, exchange: item.typeCode, market: "domestic", currency: "KRW" }] : [];
  });
}

async function searchYahooTickers(query: string): Promise<TickerSearchResult[]> {
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=12&newsCount=0`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "youngs-plan/1.0"
    }
  }).catch(() => null);

  if (!response?.ok) {
    return [];
  }

  const body = (await response.json()) as {
    quotes?: Array<{
      symbol?: string;
      shortname?: string;
      longname?: string;
      exchange?: string;
      exchDisp?: string;
      quoteType?: string;
    }>;
  };

  return (body.quotes ?? [])
    .filter((quote) => quote.symbol && isEquityLike(quote.quoteType))
    .map((quote) => ({
      symbol: quote.symbol ?? "",
      name: quote.longname || quote.shortname || quote.symbol || "",
      exchange: quote.exchDisp || quote.exchange || null,
      market: inferMarket(quote.symbol ?? ""),
      currency: inferCurrency(quote.symbol ?? "")
    }))
    .filter((quote): quote is TickerSearchResult => quote.currency !== null);
}

/** Base rates (매매기준율) published on Korean business days, which the tax office goes by. */
export async function fetchUsdBaseRates(startDate: string, endDate: string): Promise<FxQuote[]> {
  const response = await fetch(`http://www.smbs.biz/ExRate/StdExRate_xml.jsp?arr_value=USD_${startDate}_${endDate}`, {
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error(`매매기준율 조회 실패 (${response.status})`);
  return parseUsdBaseRates(await response.text());
}

export function parseUsdBaseRates(xml: string): FxQuote[] {
  return [...xml.matchAll(/label='(\d\d)\.(\d\d)\.(\d\d)' value='([\d.]+)'/g)]
    .map(([, year, month, day, rate]) => ({ date: `20${year}-${month}-${day}`, rate: Number(rate) }))
    .filter((item) => item.rate > 0);
}

export async function fetchUsdKrwRate(date?: string): Promise<FxQuote> {
  const url = date ? yahooFxHistoryUrl(date) : "https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?range=5d&interval=1d";
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "youngs-plan/1.0"
    }
  });

  if (!response.ok) {
    throw new Error(`환율 조회 실패 (${response.status})`);
  }

  const quote = parseYahooDailyCloses(await response.json(), "KRW=X")
    .filter((item) => !date || item.date <= date)
    .at(-1);
  if (!quote) {
    throw new Error("환율 데이터를 찾지 못했습니다.");
  }

  return { rate: quote.price, date: quote.date };
}

/**
 * First day whose history still has to be fetched: the start of the first long gap since the asset was held,
 * or else the last stored day, which may hold a price saved before that day's close.
 */
export function historyFetchStart(firstDate: string, storedDates: string[], endDate: string): string {
  const longestHolidayDays = 10;
  let previous = firstDate;
  for (const date of [...storedDates.filter((item) => item > firstDate && item < endDate).sort(), endDate]) {
    if ((Date.parse(date) - Date.parse(previous)) / 86_400_000 > longestHolidayDays) return previous;
    if (date < endDate) previous = date;
  }
  return previous;
}

export async function fetchHistoricalQuotes(
  asset: Pick<AssetWithAccount, "ticker" | "market" | "currency">,
  startDate: string,
  endDate: string
): Promise<HistoricalMarketQuote[]> {
  if (!asset.ticker?.trim()) {
    throw new Error("티커가 없습니다.");
  }

  const symbol = asset.ticker.trim();
  const url = yahooChartUrl(symbol, startDate, endDate);
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "youngs-plan/1.0"
    }
  }).catch(() => null);

  if (!response?.ok) {
    throw new Error(`과거 가격 조회 실패 (${response?.status ?? "network"})`);
  }

  const rows = parseYahooDailyCloses(await response.json(), symbol).map((quote) => ({
    ...quote,
    currency: asset.currency,
    source: "yahoo" as const
  }));

  if (rows.length === 0) {
    throw new Error("과거 가격 데이터를 찾지 못했습니다.");
  }

  return rows.filter((quote) => quote.date >= startDate && quote.date <= endDate);
}

/** Closes of any ticker, also one that was never held. */
export function fetchTickerHistory(ticker: string, startDate: string, endDate: string) {
  return fetchHistoricalQuotes({ ticker, market: inferMarket(ticker), currency: inferCurrency(ticker) ?? "USD" }, startDate, endDate);
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`종목 지표 조회 실패 (${response.status})`);
  return (await response.json()) as T;
}

type NaverItems = Array<{ code: string; value: string }>;
type NaverAnnual = { financeInfo?: { trTitleList?: Array<{ title: string; isConsensus: string }> } | null };
type NasdaqForecast = { data?: { yearlyForecast?: { rows?: Array<{ fiscalEnd: string; consensusEPSForecast: number }> | null } | null } | null };

/** Market cap and price-earnings ratios. Naver has both markets but expected earnings only for Korea; Nasdaq has those for the US. */
export async function fetchStockFigures(ticker: string): Promise<StockFigures | null> {
  const symbol = ticker.toUpperCase();
  const korean = /^(\w{6})\.K[SQ]$/.exec(symbol);
  if (korean) {
    const base = `https://m.stock.naver.com/api/stock/${korean[1]}`;
    const [body, annual] = await Promise.all([fetchJson<{ totalInfos?: NaverItems }>(`${base}/integration`), fetchJson<NaverAnnual>(`${base}/finance/annual`).catch(() => null)]);
    return parseKoreanFigures(body.totalInfos ?? [], annual);
  }
  if (inferMarket(symbol) !== "us") return null;

  // Naver adds the exchange to some US codes (AVGO.O), which only its search knows.
  const found = await fetchJson<{ items?: Array<{ code: string; nationCode: string; reutersCode: string }> }>(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(symbol.replace("-", "."))}&target=stock`);
  const code = found.items?.find((item) => item.nationCode === "USA" && item.code.replace(/[. ]/, "-") === symbol)?.reutersCode;
  if (!code) return null;
  const [body, forecast] = await Promise.all([
    fetchJson<{ closePrice?: string; stockItemTotalInfos?: NaverItems }>(`https://api.stock.naver.com/stock/${encodeURIComponent(code)}/basic`),
    fetchJson<NasdaqForecast>(`https://api.nasdaq.com/api/analyst/${encodeURIComponent(symbol.replace("-", "."))}/earnings-forecast`).catch(() => null)
  ]);
  return parseUsFigures(body.stockItemTotalInfos ?? [], body.closePrice ?? "", forecast);
}

const figure = (items: NaverItems, code: string) => {
  const value = items.find((item) => item.code === code)?.value;
  return value && /\d/.test(value) ? value : null;
};

export function parseKoreanFigures(items: NaverItems, annual: NaverAnnual | null): StockFigures {
  const marketCap = figure(items, "marketValue");
  const year = annual?.financeInfo?.trTitleList?.find((item) => item.isConsensus === "Y")?.title.match(/^(\d{4})\.(\d{2})/);
  const forwardPer = figure(items, "cnsPer");
  return { marketCap: marketCap && `${marketCap}원`, per: figure(items, "per"), forwardPer, forwardYear: forwardPer && year ? `${year[1]}년 ${Number(year[2])}월 결산` : null };
}

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseUsFigures(items: NaverItems, closePrice: string, forecast: NasdaqForecast | null): StockFigures {
  const price = Number(closePrice.replaceAll(",", ""));
  // The first row is the fiscal year whose results are not out yet.
  const next = forecast?.data?.yearlyForecast?.rows?.[0];
  const [month, year] = next?.fiscalEnd.split(" ") ?? [];
  const hasForward = next !== undefined && next.consensusEPSForecast > 0 && price > 0;
  return {
    marketCap: figure(items, "marketValue")?.replace("USD", "달러") ?? null,
    per: figure(items, "per"),
    forwardPer: hasForward ? `${(price / next.consensusEPSForecast).toFixed(2)}배` : null,
    forwardYear: hasForward ? `${year}년 ${monthNames.indexOf(month) + 1}월 결산` : null
  };
}

export async function fetchUsdKrwHistory(startDate: string, endDate: string): Promise<HistoricalFxQuote[]> {
  const response = await fetch(yahooChartUrl("KRW=X", startDate, endDate), {
    headers: {
      Accept: "application/json",
      "User-Agent": "youngs-plan/1.0"
    }
  }).catch(() => null);

  if (!response?.ok) {
    throw new Error(`과거 환율 조회 실패 (${response?.status ?? "network"})`);
  }

  const rows = parseYahooDailyCloses(await response.json(), "KRW=X").map((quote) => ({
    rate: quote.price,
    date: quote.date,
    source: "yahoo" as const
  }));

  if (rows.length === 0) {
    throw new Error("과거 환율 데이터를 찾지 못했습니다.");
  }

  return rows.filter((quote) => quote.date >= startDate && quote.date <= endDate);
}

function yahooFxHistoryUrl(date: string) {
  const target = new Date(`${date}T00:00:00.000Z`);
  const start = new Date(target);
  const end = new Date(target);
  start.setUTCDate(target.getUTCDate() - 7);
  end.setUTCDate(target.getUTCDate() + 2);
  const period1 = Math.floor(start.getTime() / 1000);
  const period2 = Math.floor(end.getTime() / 1000);
  return `https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?period1=${period1}&period2=${period2}&interval=1d`;
}

function yahooChartUrl(symbol: string, startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  // A session can open on the previous UTC day, so ask for one extra day and let callers filter by date.
  start.setUTCDate(start.getUTCDate() - 1);
  end.setUTCDate(end.getUTCDate() + 1);
  const period1 = Math.floor(start.getTime() / 1000);
  const period2 = Math.floor(end.getTime() / 1000);
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d`;
}

async function fetchYahooQuote(ticker: string): Promise<MarketQuote | null> {
  const symbol = ticker.trim();
  if (!symbol) {
    return null;
  }

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "youngs-plan/1.0"
    }
  }).catch(() => null);

  if (!response?.ok) {
    return null;
  }

  const rows = parseYahooDailyCloses(await response.json(), symbol);
  return rows.at(-1) ?? null;
}

function parseYahooDailyCloses(body: unknown, symbol: string): MarketQuote[] {
  const parsed = body as {
    chart?: {
      result?: Array<{
        meta?: { currency?: string; exchangeTimezoneName?: string };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            close?: Array<number | null>;
          }>;
        };
      }>;
    };
  };

  const result = parsed.chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const timestamps = result?.timestamp ?? [];
  const unit = minorCurrencyUnits[result?.meta?.currency ?? ""] ?? 1;
  // Daily bars are stamped with the exchange's local session start, not with a UTC date.
  const exchangeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: result?.meta?.exchangeTimezoneName ?? "UTC" });
  const rows: MarketQuote[] = [];

  for (let index = 0; index < closes.length; index += 1) {
    const close = closes[index];
    if (close !== null && close !== undefined && Number.isFinite(close) && close > 0) {
      rows.push({
        price: close / unit,
        date: exchangeDate.format(new Date((timestamps[index] ?? Date.now() / 1000) * 1000)),
        symbol,
        source: "yahoo"
      });
    }
  }

  return rows;
}

// Yahoo quotes some exchanges in 1/100 of the currency (pence, cents, agorot).
const minorCurrencyUnits: Record<string, number> = { GBp: 100, ZAc: 100, ILA: 100 };

const currencyBySuffix: Record<string, string> = {
  KS: "KRW", KQ: "KRW", T: "JPY", HK: "HKD", SS: "CNY", SZ: "CNY", TW: "TWD", TWO: "TWD", SI: "SGD", AX: "AUD",
  L: "GBP", DE: "EUR", F: "EUR", PA: "EUR", AS: "EUR", MI: "EUR", MC: "EUR", BR: "EUR", HE: "EUR", VI: "EUR", LS: "EUR", IR: "EUR",
  SW: "CHF", ST: "SEK", CO: "DKK", OL: "NOK", TO: "CAD", V: "CAD", NE: "CAD", NS: "INR", BO: "INR", SA: "BRL", MX: "MXN",
  JK: "IDR", BK: "THB", VN: "VND", JO: "ZAR", TA: "ILS", WA: "PLN"
};

function inferCurrency(symbol: string): string | null {
  if (inferMarket(symbol) === "us") return "USD";
  return currencyBySuffix[symbol.split(".").at(-1)?.toUpperCase() ?? ""] ?? null;
}

function normalizeStooqSymbol(ticker: string, market: AssetWithAccount["market"]): string {
  const normalized = ticker.trim().toLowerCase();
  if (normalized.includes(".")) {
    return normalized;
  }

  if (market === "us") {
    return `${normalized}.us`;
  }

  return normalized;
}

function parseStooqQuote(csv: string, requestedSymbol: string): MarketQuote | null {
  const [headerLine, rowLine] = csv.trim().split(/\r?\n/);
  if (!headerLine || !rowLine) {
    return null;
  }

  const headers = headerLine.split(",");
  const values = rowLine.split(",");
  const row = headers.reduce<Record<string, string>>((acc, header, index) => {
    acc[header.trim().toLowerCase()] = values[index]?.trim() ?? "";
    return acc;
  }, {});

  const close = Number(row.close);
  if (!Number.isFinite(close) || close <= 0) {
    return null;
  }

  return {
    price: close,
    date: row.date || new Date().toISOString().slice(0, 10),
    symbol: row.symbol || requestedSymbol,
    source: "stooq"
  };
}

function inferMarket(symbol: string): AssetMarket {
  const lower = symbol.toLowerCase();
  if (lower.endsWith(".ks") || lower.endsWith(".kq")) {
    return "domestic";
  }

  if (/^[a-z]+(-[a-z]+)?$/i.test(symbol)) {
    return "us";
  }

  return "other";
}

function isEquityLike(quoteType?: string) {
  return !quoteType || ["EQUITY", "ETF", "MUTUALFUND"].includes(quoteType);
}

function searchKoreanTickers(query: string): TickerSearchResult[] {
  const normalized = query.replace(/\s+/g, "").toLowerCase();
  return koreanTickerSeeds
    .filter((item) =>
      [item.name, item.symbol, ...item.aliases].some((value) => value.replace(/\s+/g, "").toLowerCase().includes(normalized))
    )
    .map((item) => ({
      symbol: item.symbol,
      name: item.name,
      exchange: item.exchange,
      market: "domestic",
      currency: "KRW"
    }));
}

function mergeTickerResults(results: TickerSearchResult[]): TickerSearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = result.symbol.toUpperCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

const koreanTickerSeeds = [
  { symbol: "005930.KS", name: "삼성전자", exchange: "KOSPI", aliases: ["Samsung Electronics", "삼전"] },
  { symbol: "000660.KS", name: "SK하이닉스", exchange: "KOSPI", aliases: ["SK Hynix", "하이닉스"] },
  { symbol: "373220.KS", name: "LG에너지솔루션", exchange: "KOSPI", aliases: ["LG Energy Solution", "엘지에너지솔루션"] },
  { symbol: "207940.KS", name: "삼성바이오로직스", exchange: "KOSPI", aliases: ["Samsung Biologics"] },
  { symbol: "005380.KS", name: "현대차", exchange: "KOSPI", aliases: ["Hyundai Motor", "현대자동차"] },
  { symbol: "000270.KS", name: "기아", exchange: "KOSPI", aliases: ["Kia"] },
  { symbol: "068270.KS", name: "셀트리온", exchange: "KOSPI", aliases: ["Celltrion"] },
  { symbol: "035420.KS", name: "NAVER", exchange: "KOSPI", aliases: ["네이버"] },
  { symbol: "035720.KS", name: "카카오", exchange: "KOSPI", aliases: ["Kakao"] },
  { symbol: "005490.KS", name: "POSCO홀딩스", exchange: "KOSPI", aliases: ["포스코홀딩스", "POSCO"] },
  { symbol: "051910.KS", name: "LG화학", exchange: "KOSPI", aliases: ["LG Chem"] },
  { symbol: "006400.KS", name: "삼성SDI", exchange: "KOSPI", aliases: ["Samsung SDI"] },
  { symbol: "028260.KS", name: "삼성물산", exchange: "KOSPI", aliases: ["Samsung C&T"] },
  { symbol: "012330.KS", name: "현대모비스", exchange: "KOSPI", aliases: ["Hyundai Mobis"] },
  { symbol: "105560.KS", name: "KB금융", exchange: "KOSPI", aliases: ["KB Financial"] },
  { symbol: "055550.KS", name: "신한지주", exchange: "KOSPI", aliases: ["Shinhan"] },
  { symbol: "086790.KS", name: "하나금융지주", exchange: "KOSPI", aliases: ["Hana Financial"] },
  { symbol: "323410.KS", name: "카카오뱅크", exchange: "KOSPI", aliases: ["KakaoBank"] },
  { symbol: "352820.KS", name: "하이브", exchange: "KOSPI", aliases: ["HYBE"] },
  { symbol: "259960.KS", name: "크래프톤", exchange: "KOSPI", aliases: ["Krafton"] },
  { symbol: "066570.KS", name: "LG전자", exchange: "KOSPI", aliases: ["LG Electronics"] },
  { symbol: "003550.KS", name: "LG", exchange: "KOSPI", aliases: ["LG Corp"] },
  { symbol: "015760.KS", name: "한국전력", exchange: "KOSPI", aliases: ["KEPCO", "한전"] },
  { symbol: "096770.KS", name: "SK이노베이션", exchange: "KOSPI", aliases: ["SK Innovation"] },
  { symbol: "034730.KS", name: "SK", exchange: "KOSPI", aliases: ["SK Inc"] },
  { symbol: "247540.KQ", name: "에코프로비엠", exchange: "KOSDAQ", aliases: ["Ecopro BM"] },
  { symbol: "086520.KQ", name: "에코프로", exchange: "KOSDAQ", aliases: ["Ecopro"] },
  { symbol: "091990.KQ", name: "셀트리온헬스케어", exchange: "KOSDAQ", aliases: ["Celltrion Healthcare"] },
  { symbol: "293490.KQ", name: "카카오게임즈", exchange: "KOSDAQ", aliases: ["Kakao Games"] },
  { symbol: "440110.KQ", name: "파두", exchange: "KOSDAQ", aliases: ["FADU", "Fadu"] },
  { symbol: "196170.KQ", name: "알테오젠", exchange: "KOSDAQ", aliases: ["Alteogen"] },
  { symbol: "028300.KQ", name: "HLB", exchange: "KOSDAQ", aliases: ["에이치엘비"] },
  { symbol: "041510.KQ", name: "에스엠", exchange: "KOSDAQ", aliases: ["SM Entertainment", "SM"] },
  { symbol: "035900.KQ", name: "JYP Ent.", exchange: "KOSDAQ", aliases: ["JYP", "제이와이피"] },
  { symbol: "263750.KQ", name: "펄어비스", exchange: "KOSDAQ", aliases: ["Pearl Abyss"] }
];
