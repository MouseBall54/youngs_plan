import type {
  AssetPriceHistory,
  AssetTransaction,
  AssetValuation,
  FxRateHistory,
  HistoryPoint,
  HoldingHistories,
  YearReview,
  YearReviewBenchmark,
  YearReviewHolding
} from "./types.js";

export type BenchmarkCloses = { key: string; name: string; currency: string; closes: Array<{ date: string; price: number }> };

/** Daily return with money that came in or went out that day taken out, so it can be set against an index. */
function dailyReturns(points: HistoryPoint[]) {
  return points.slice(1).map((point, index) => {
    const before = points[index];
    const gainKrw = point.gainKrw - before.gainKrw;
    const flowKrw = point.totalValueKrw - before.totalValueKrw - gainKrw;
    const baseKrw = before.totalValueKrw + Math.max(flowKrw, 0);
    return { date: point.date, gainKrw, flowKrw, rate: baseKrw > 0 ? gainKrw / baseKrw : 0 };
  });
}

const compound = (rates: number[]) => rates.reduce((total, rate) => total * (1 + rate), 1) - 1;

/** Value on the last day with one, up to the date. Rows are in date order. */
function valueOn<T>(rows: T[], date: string, dateOf: (row: T) => string): T | undefined {
  let found: T | undefined;
  for (const row of rows) {
    if (dateOf(row) > date) break;
    found = row;
  }
  return found;
}

export function buildYearReview(input: {
  year: number;
  /** Financial assets by day, from the last day of the year before. */
  points: HistoryPoint[];
  /** Stocks and dividend stocks alone, over the same days. */
  stockPoints: HistoryPoint[];
  startHoldings: HoldingHistories;
  endHoldings: HoldingHistories;
  transactions: AssetTransaction[];
  /** Everything held at the end, real estate too. */
  assets: AssetValuation[];
  prices: AssetPriceHistory[];
  fxRates: FxRateHistory[];
  benchmarks: BenchmarkCloses[];
}): YearReview {
  const { year, points, transactions, assets, prices, fxRates } = input;
  const first = points[0];
  const last = points[points.length - 1];
  const days = dailyReturns(points);
  const fxOn = (date: string) => (valueOn(fxRates, date, (row) => row.rateDate) ?? fxRates[0])?.rate ?? 1;
  const inYear = transactions
    .filter((item) => item.transactionDate > first.date && item.transactionDate <= last.date)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const months = [...new Set(days.map((day) => day.date.slice(0, 7)))].map((month) => {
    const inMonth = days.filter((day) => day.date.startsWith(month));
    return {
      month,
      rate: compound(inMonth.map((day) => day.rate)),
      gainKrw: sum(inMonth.map((day) => day.gainKrw)),
      flowKrw: sum(inMonth.map((day) => day.flowKrw))
    };
  });

  let level = 1;
  let top = { level: 1, date: first.date };
  let drawdown = { rate: 0, from: first.date, to: first.date };
  for (const day of days) {
    level *= 1 + day.rate;
    if (level > top.level) top = { level, date: day.date };
    if (level / top.level - 1 < drawdown.rate) drawdown = { rate: level / top.level - 1, from: top.date, to: day.date };
  }
  const best = points.reduce((found, point) => (point.gainKrw > found.gainKrw ? point : found), first);

  const benchmarks = input.benchmarks.flatMap((item): YearReviewBenchmark[] => {
    const priceOn = (date: string) => valueOn(item.closes, date, (row) => row.date)?.price;
    const krwOn = (date: string) => (priceOn(date) ?? 0) * (item.currency === "USD" ? fxOn(date) : 1);
    const [start, end] = [priceOn(first.date), priceOn(last.date)];
    if (!start || !end) return [];
    const held = item.closes.filter((row) => row.date > first.date && row.date <= last.date);
    const high = held.reduce((found, row) => (row.price > found.price ? row : found), { date: first.date, price: start });
    const units = first.totalValueKrw / krwOn(first.date) + sum(days.map((day) => day.flowKrw / krwOn(day.date)));
    const paidKrw = first.totalValueKrw + sum(days.map((day) => day.flowKrw));
    return [
      { key: item.key, name: item.name, rate: end / start - 1, krwRate: krwOn(last.date) / krwOn(first.date) - 1, end, high, sameMoneyGainKrw: Math.round(units * krwOn(last.date) - paidKrw) }
    ];
  });

  const holdings = new Map<string, YearReviewHolding>();
  const holdingOf = (ticker: string | null, name: string) => {
    const key = ticker?.trim().toUpperCase() || name;
    const holding = holdings.get(key) ?? { key, name, gainKrw: 0, buyCount: 0, lowerBuyCount: 0, lowerBuyKrw: 0 };
    holdings.set(key, holding);
    return holding;
  };
  const unrealized = (history: HoldingHistories, sign: number) => {
    for (const item of history.holdings) holdingOf(item.ticker, item.name).gainKrw += sign * (item.valuesKrw[0] - item.costsKrw[0]);
  };
  unrealized(input.startHoldings, -1);
  unrealized(input.endHoldings, 1);

  const traded = (item: AssetTransaction) => ["stock", "dividend", "bond"].includes(item.assetType ?? "");
  for (const item of inYear.filter(traded)) holdingOf(item.ticker, item.assetName ?? "").gainKrw += item.realizedGainKrw + item.dividendIncomeKrw;

  // Buys below the average price paid so far, counted over every account and from the first purchase on.
  const owned = new Map<string, { quantity: number; cost: number }>();
  for (const item of [...transactions].filter(traded).reverse().sort((a, b) => a.transactionDate.localeCompare(b.transactionDate))) {
    if (item.transactionDate > last.date || !item.quantity || item.price === null) continue;
    const holding = holdingOf(item.ticker, item.assetName ?? "");
    const own = owned.get(holding.key) ?? { quantity: 0, cost: 0 };
    owned.set(holding.key, own);
    if (item.transactionType === "buy") {
      if (item.transactionDate > first.date) {
        holding.buyCount += 1;
        if (own.quantity > 0 && item.price < own.cost / own.quantity) {
          holding.lowerBuyCount += 1;
          holding.lowerBuyKrw += Math.round(item.quantity * item.price * item.fxRateToKrw);
        }
      }
      own.quantity += item.quantity;
      own.cost += item.quantity * item.price;
    } else if (item.transactionType === "sell" && own.quantity > 0) {
      own.cost -= (own.cost / own.quantity) * item.quantity;
      own.quantity -= item.quantity;
    }
  }

  // What the shares sold would be worth now, against what they brought in.
  const sales = new Map<string, { key: string; name: string; soldKrw: number; nowKrw: number }>();
  for (const item of inYear) {
    if (item.transactionType !== "sell" || !item.ticker || !item.quantity || item.price === null) continue;
    const key = item.ticker.trim().toUpperCase();
    const price = valueOn(prices.filter((row) => row.ticker.toUpperCase() === key), last.date, (row) => row.priceDate)?.closePrice;
    if (price === undefined) continue;
    const sale = sales.get(key) ?? { key, name: item.assetName ?? key, soldKrw: 0, nowKrw: 0 };
    sale.soldKrw += Math.round((item.quantity * item.price - item.fee) * item.fxRateToKrw);
    sale.nowKrw += Math.round(item.quantity * price * (item.currency === "USD" ? fxOn(last.date) : 1));
    sales.set(key, sale);
  }

  const gainKrw = last.gainKrw - first.gainKrw;
  const fxKrw = last.fxGainKrw - first.fxGainKrw;
  const incomeKrw = last.dividendIncomeKrw - first.dividendIncomeKrw;
  const financial = assets.filter((asset) => asset.type !== "real_estate");
  const valueOf = (rows: AssetValuation[]) => sum(rows.map((asset) => asset.valueKrw));
  const isDollar = (asset: AssetValuation) => asset.currency === "USD";
  // ponytail: only the name tells that a won fund holds US stocks; it needs a field if such a fund has another name.
  const isUsFund = (asset: AssetValuation) => !isDollar(asset) && /미국|나스닥|S&P/i.test(asset.name) && !/\(H\)/i.test(asset.name);
  const stocks = new Map<string, { name: string; valueKrw: number }>();
  for (const asset of financial.filter((item) => item.type === "stock" || item.type === "dividend")) {
    const key = asset.ticker?.toUpperCase() ?? asset.name;
    stocks.set(key, { name: asset.name, valueKrw: (stocks.get(key)?.valueKrw ?? 0) + asset.valueKrw });
  }
  const bonds = new Map<string, { name: string; date: string; valueKrw: number }>();
  for (const asset of financial) {
    if (!asset.maturityDate || asset.maturityDate <= last.date) continue;
    const key = `${asset.name}|${asset.maturityDate}`;
    bonds.set(key, { name: asset.name, date: asset.maturityDate, valueKrw: (bonds.get(key)?.valueKrw ?? 0) + asset.valueKrw });
  }

  return {
    year,
    from: first.date,
    to: last.date,
    startKrw: first.totalValueKrw,
    endKrw: last.totalValueKrw,
    gainKrw,
    fxKrw,
    incomeKrw,
    priceKrw: gainKrw - fxKrw - incomeKrw,
    flowKrw: last.totalValueKrw - first.totalValueKrw - gainKrw,
    rate: compound(days.map((day) => day.rate)),
    stockRate: compound(dailyReturns(input.stockPoints).map((day) => day.rate)),
    best: { date: best.date, gainKrw: best.gainKrw - first.gainKrw },
    drawdown,
    months,
    benchmarks,
    holdings: [...holdings.values()].filter((item) => item.gainKrw !== 0 || item.buyCount > 0).sort((a, b) => b.gainKrw - a.gainKrw),
    sales: [...sales.values()],
    holds: {
      totalKrw: valueOf(assets),
      realEstateKrw: valueOf(assets) - valueOf(financial),
      stockKrw: sum([...stocks.values()].map((item) => item.valueKrw)),
      cashKrw: valueOf(financial.filter((asset) => asset.type === "cash")),
      dollarKrw: valueOf(financial.filter(isDollar)),
      usFundKrw: valueOf(financial.filter(isUsFund)),
      people: new Set(financial.map((asset) => asset.accountName.trim().split(/\s+/)[0])).size,
      usdRate: fxOn(last.date),
      topStocks: [...stocks.values()].sort((a, b) => b.valueKrw - a.valueKrw).slice(0, 3),
      maturities: [...bonds.values()].sort((a, b) => a.date.localeCompare(b.date))
    }
  };
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}
