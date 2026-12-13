import type { AssetTransaction, AssetType, AssetValuation, DayChange, HistoryPoint, TransactionType } from "./types";
import type {
  CashFlowInsight,
  CashFlowMonthReport,
  CashFlowMonthRow,
  CashFlowReportItem,
  CashFlowReportType,
  PerformanceRow,
  TransactionFlowSummary
} from "./InsightsView";
import { isInternalCashMove, isZeroQuantityTrade, compactKrw, compactSignedKrw, nativeTransactionAmount, typeColors } from "./format";
import { assetDetailItems, assetTickers, companyRows, normalizeAssetName, roundNumber } from "./assetRows";
import { addMonths, simulationAssetAvailability, simulationMaturity } from "./simulation";

export function performanceRows(assets: AssetValuation[], direction: "top" | "bottom", isMerged: boolean): PerformanceRow[] {
  const rows = assetDetailItems(
    assets.filter((asset) => asset.valueKrw > 0 && asset.costKrw > 0),
    0,
    0,
    isMerged
  ).filter((asset) => asset.gainRate !== null && (direction === "top" ? asset.gainRate > 0 : asset.gainRate < 0));

  return rows
    .sort((a, b) => (direction === "top" ? (b.gainRate ?? 0) - (a.gainRate ?? 0) : (a.gainRate ?? 0) - (b.gainRate ?? 0)))
    .slice(0, 3)
    .map((asset) => ({
      key: asset.key,
      label: asset.name,
      detail: [asset.accounts.length > 1 ? `계좌 ${asset.accounts.length}개` : asset.accounts[0].name, asset.tickers.join(", ")].filter(Boolean).join(" · "),
      tickers: asset.tickers,
      accountId: asset.accounts.length === 1 ? asset.accounts[0].id : undefined,
      valueKrw: asset.valueKrw,
      gainKrw: asset.gainKrw,
      gainRate: asset.gainRate
    }));
}

/** Movers come per ticker; the share classes of one company are one mover. */
export function mergedMovers(movers: DayChange["movers"], assets: AssetValuation[]) {
  const changeByTicker = new Map(movers.map((mover) => [mover.key.slice(mover.key.indexOf(":") + 1), mover]));
  return companyRows(assets.filter((asset) => asset.ticker && changeByTicker.has(asset.ticker.toUpperCase())))
    .map((row) => {
      const tickers = assetTickers(row.positions);
      const changeKrw = tickers.reduce((sum, ticker) => sum + changeByTicker.get(ticker)!.changeKrw, 0);
      return {
        key: changeByTicker.get(tickers[0])!.key,
        name: row.name,
        changeKrw,
        rate: roundNumber((changeKrw / (row.valueKrw - changeKrw)) * 100, 1),
        // The change is a price move at today's exchange rate, so dividing by that rate gives the dollars back.
        changeUsd: row.currency === "USD" ? changeKrw / row.fxRateToKrw : null,
        tickers
      };
    })
    .sort((a, b) => Math.abs(b.changeKrw) - Math.abs(a.changeKrw));
}

export const investmentTypes: AssetType[] = ["stock", "dividend", "bond"];

/** Deposits and housing barely move, so they would hide how the investments are doing. */
export function investmentReturnRate(assets: AssetValuation[]) {
  const investments = assets.filter((asset) => investmentTypes.includes(asset.type));
  const costKrw = investments.reduce((sum, asset) => sum + asset.costKrw, 0);
  const gainKrw = investments.reduce((sum, asset) => sum + asset.gainKrw, 0);
  return costKrw > 0 ? roundNumber((gainKrw / costKrw) * 100, 1) : null;
}

/** Why assets moved between two days: money in or out, prices, exchange rate. The three add up to the total. */
export function historyChange(base: HistoryPoint, now: HistoryPoint) {
  const totalKrw = now.totalValueKrw - base.totalValueKrw;
  const profitKrw = now.totalIncomeKrw - base.totalIncomeKrw;
  const fxKrw = now.fxGainKrw - base.fxGainKrw;
  return {
    base,
    now,
    totalKrw,
    profitKrw,
    profitRate: periodReturnRate(profitKrw, base.totalValueKrw, now.totalValueKrw),
    flowKrw: totalKrw - profitKrw,
    fxKrw,
    priceKrw: profitKrw - fxKrw
  };
}

export type HistoryChange = ReturnType<typeof historyChange>;

/** Asset types held on any of these days, in the order they are always listed. */
export function heldTypes(points: HistoryPoint[]) {
  return (Object.keys(typeColors) as AssetType[]).filter((type) => points.some((point) => point.byType[type]));
}

/** The change of each calendar month, oldest first, counted from the last day of the month before. */
export function monthlyChanges(points: HistoryPoint[]): HistoryChange[] {
  const lastDays = points.filter((point, index) => point.date.slice(0, 7) !== points[index + 1]?.date.slice(0, 7));
  return lastDays.map((now, index) => historyChange(lastDays[index - 1] ?? points[0], now));
}

/** What each asset earned between two days: the move of its unrealized gain, plus what its sales and dividends in between brought in. */
export function changeByAsset(base: AssetValuation[], now: AssetValuation[], transactions: AssetTransaction[]) {
  const rows = new Map<string, { key: string; name: string; tickers: string[]; gainKrw: number }>();
  const add = (ticker: string | null, name: string, gainKrw: number) => {
    const symbol = ticker?.trim().toUpperCase();
    const key = symbol || normalizeAssetName(name);
    const row = rows.get(key) ?? { key, name, tickers: symbol ? [symbol] : [], gainKrw: 0 };
    row.gainKrw += gainKrw;
    rows.set(key, row);
  };
  now.forEach((asset) => add(asset.ticker, asset.name, asset.gainKrw));
  base.forEach((asset) => add(asset.ticker, asset.name, -asset.gainKrw));
  for (const item of transactions) {
    // Paying with dollars realizes the gain of those dollars, not of what they bought.
    const isCashGain = item.transactionType === "buy" || item.transactionType === "deposit";
    if (isCashGain) add(null, "외화 현금 환차익", item.realizedGainKrw);
    else add(item.ticker, item.assetName ?? "이름 없는 자산", item.realizedGainKrw + item.dividendIncomeKrw);
  }
  return [...rows.values()].filter((row) => row.gainKrw !== 0).sort((a, b) => Math.abs(b.gainKrw) - Math.abs(a.gainKrw));
}

/** What can be turned into cash by each date, at the values of the viewed date. */
export function liquiditySteps(assets: AssetValuation[], targetDate: string) {
  return [0, 3, 6, 12].map((months) => {
    const date = addMonths(targetDate, months);
    const isFree = (asset: AssetValuation) => asset.isLiquidByDate || (simulationAssetAvailability(asset).availableFrom ?? "9999") <= date;
    return { months, date, valueKrw: assets.filter(isFree).reduce((sum, asset) => sum + asset.valueKrw, 0) };
  });
}

export type LiquidityEvent = { key: string; date: string; title: "만기" | "제한 해제"; names: string[]; valueKrw: number };

/** Maturities and the ends of sale restrictions after a date, soonest first. */
export function liquidityEvents(assets: AssetValuation[], targetDate: string): LiquidityEvent[] {
  const events = new Map<string, LiquidityEvent>();
  const add = (date: string, title: LiquidityEvent["title"], asset: AssetValuation, valueKrw: number) => {
    const key = `${date}:${title}`;
    const event = events.get(key) ?? { key, date, title, names: [], valueKrw: 0 };
    if (!event.names.includes(asset.name)) event.names.push(asset.name);
    event.valueKrw += valueKrw;
    events.set(key, event);
  };
  for (const asset of assets) {
    const maturityDate = asset.maturedAt === null && asset.maturityDate !== null && asset.maturityDate > targetDate ? asset.maturityDate : null;
    const freeFrom = asset.isLiquidByDate ? null : simulationAssetAvailability(asset).availableFrom;
    if (maturityDate) add(maturityDate, "만기", asset, simulationMaturity(asset)?.valueKrw ?? asset.valueKrw);
    if (freeFrom && freeFrom > targetDate && freeFrom !== maturityDate) add(freeFrom, "제한 해제", asset, asset.valueKrw);
  }
  return [...events.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Simple Dietz return: profit over the assets held, counting money moved in or out for half of the period. */
function periodReturnRate(gainKrw: number, startKrw: number, endKrw: number) {
  const averageAssetsKrw = startKrw + (endKrw - startKrw - gainKrw) / 2;
  return averageAssetsKrw > 0 ? roundNumber((gainKrw / averageAssetsKrw) * 100, 1) : null;
}

export function buildTransactionFlow(transactions: AssetTransaction[]): TransactionFlowSummary {
  const months = new Map<string, CashFlowMonthRow>();
  let excludedZeroTrades = 0;
  let ignoredMaturityCount = 0;

  transactions.forEach((transaction) => {
    if (transaction.transactionType === "maturity") {
      ignoredMaturityCount += 1;
      return;
    }

    if (transaction.transactionType === "deposit" && ((transaction.amount ?? 0) < 0 || isInternalCashMove(transaction))) return;

    if (isZeroQuantityTrade(transaction)) {
      excludedZeroTrades += 1;
      return;
    }

    const monthKey = transaction.transactionDate.slice(0, 7);
    const row = months.get(monthKey) ?? emptyCashFlowMonthRow(monthKey);
    const amountKrw = transactionFlowValueKrw(transaction);

    if (transaction.transactionType === "buy") {
      row.buyKrw += amountKrw;
      row.realizedGainKrw += transaction.realizedGainKrw;
      row.buyCount += 1;
    } else if (transaction.transactionType === "sell") {
      row.sellKrw += amountKrw;
      row.realizedGainKrw += transaction.realizedGainKrw;
      row.sellCount += 1;
    } else if (transaction.transactionType === "dividend") {
      row.dividendKrw += amountKrw;
      row.dividendCount += 1;
    } else if (transaction.transactionType === "deposit") {
      row.depositKrw += amountKrw;
      row.depositCount += 1;
    }

    addCashFlowReportItem(row, transaction, amountKrw);
    row.transactionCount += 1;
    months.set(monthKey, row);
  });

  const allRows = Array.from(months.values())
    .map(roundCashFlowMonthRow)
    .filter((row) => row.grossKrw > 0)
    .sort((a, b) => a.key.localeCompare(b.key));
  const rows = allRows.slice(-8).sort((a, b) => b.key.localeCompare(a.key));
  const totals = rows.reduce(
    (acc, row) => ({
      buyKrw: acc.buyKrw + row.buyKrw,
      sellKrw: acc.sellKrw + row.sellKrw,
      dividendKrw: acc.dividendKrw + row.dividendKrw,
      depositKrw: acc.depositKrw + row.depositKrw,
      depositCount: acc.depositCount + row.depositCount
    }),
    { buyKrw: 0, sellKrw: 0, dividendKrw: 0, depositKrw: 0, depositCount: 0 }
  );
  const maxMonthlyGrossKrw = rows.reduce((max, row) => Math.max(max, row.grossKrw), 0);
  const scopeLabel =
    allRows.length > rows.length
      ? `최근 ${rows.length.toLocaleString("ko-KR")}개 거래월`
      : rows.length > 0
        ? `${rows.length.toLocaleString("ko-KR")}개 거래월`
        : "거래월 없음";

  return {
    rows,
    scopeLabel,
    totalMonthCount: allRows.length,
    totalBuyKrw: totals.buyKrw,
    totalSellKrw: totals.sellKrw,
    totalDividendKrw: totals.dividendKrw,
    totalDepositKrw: totals.depositKrw,
    netBuyKrw: totals.buyKrw - totals.sellKrw,
    excludedZeroTrades,
    ignoredMaturityCount,
    depositCount: totals.depositCount,
    maxMonthlyGrossKrw,
    insights: transactionFlowInsights(rows, excludedZeroTrades, ignoredMaturityCount, totals.depositCount)
  };
}

function emptyCashFlowMonthRow(monthKey: string): CashFlowMonthRow {
  return {
    key: monthKey,
    label: monthKey.replace("-", "."),
    buyKrw: 0,
    sellKrw: 0,
    dividendKrw: 0,
    depositKrw: 0,
    realizedGainKrw: 0,
    transactionCount: 0,
    buyCount: 0,
    sellCount: 0,
    dividendCount: 0,
    depositCount: 0,
    netBuyKrw: 0,
    grossKrw: 0,
    report: emptyCashFlowMonthReport()
  };
}

function emptyCashFlowMonthReport(): CashFlowMonthReport {
  return {
    buy: [],
    sell: [],
    dividend: [],
    deposit: []
  };
}

function addCashFlowReportItem(row: CashFlowMonthRow, transaction: AssetTransaction, amountKrw: number) {
  if (!isCashFlowReportType(transaction.transactionType) || amountKrw <= 0) return;

  const itemKey = cashFlowReportItemKey(transaction);
  const items = row.report[transaction.transactionType];
  const current = items.find((item) => item.key === itemKey);
  const quantity = transaction.quantity ?? null;

  if (current) {
    current.amountKrw += amountKrw;
    current.realizedGainKrw += transaction.transactionType === "sell" ? transaction.realizedGainKrw : 0;
    current.transactionCount += 1;
    current.quantity = addNullableQuantity(current.quantity, quantity);
    return;
  }

  items.push({
    key: itemKey,
    type: transaction.transactionType,
    name: transactionFlowItemName(transaction),
    accountName: transaction.accountName,
    quantity,
    amountKrw,
    realizedGainKrw: transaction.transactionType === "sell" ? transaction.realizedGainKrw : 0,
    transactionCount: 1
  });
}

function isCashFlowReportType(type: TransactionType): type is CashFlowReportType {
  return type === "buy" || type === "sell" || type === "dividend" || type === "deposit";
}

function cashFlowReportItemKey(transaction: AssetTransaction) {
  const assetKey = transaction.positionKey ?? transaction.assetId ?? transaction.assetName ?? "cash";
  return `${transaction.transactionType}:${assetKey}:${transaction.accountId}`;
}

function transactionFlowItemName(transaction: AssetTransaction) {
  if (transaction.assetName) return transaction.assetName;
  return transaction.transactionType === "deposit" ? "입금성 거래" : "자산";
}

function addNullableQuantity(current: number | null, next: number | null) {
  if (current === null) return next;
  if (next === null) return current;
  return current + next;
}

function roundCashFlowMonthRow(row: CashFlowMonthRow): CashFlowMonthRow {
  return {
    ...row,
    buyKrw: Math.round(row.buyKrw),
    sellKrw: Math.round(row.sellKrw),
    dividendKrw: Math.round(row.dividendKrw),
    depositKrw: Math.round(row.depositKrw),
    realizedGainKrw: Math.round(row.realizedGainKrw),
    netBuyKrw: Math.round(row.buyKrw - row.sellKrw),
    grossKrw: Math.round(row.buyKrw + row.sellKrw + row.dividendKrw + row.depositKrw),
    report: {
      buy: roundCashFlowReportItems(row.report.buy),
      sell: roundCashFlowReportItems(row.report.sell),
      dividend: roundCashFlowReportItems(row.report.dividend),
      deposit: roundCashFlowReportItems(row.report.deposit)
    }
  };
}

function roundCashFlowReportItems(items: CashFlowReportItem[]) {
  return items
    .map((item) => ({
      ...item,
      quantity: item.quantity === null ? null : roundNumber(item.quantity, 6),
      amountKrw: Math.round(item.amountKrw),
      realizedGainKrw: Math.round(item.realizedGainKrw)
    }))
    .sort((a, b) => b.amountKrw - a.amountKrw);
}

function transactionFlowValueKrw(transaction: AssetTransaction) {
  if (transaction.transactionType === "dividend") {
    return positiveKrw(transaction.dividendIncomeKrw || nativeTransactionAmount(transaction) * transaction.fxRateToKrw);
  }

  return positiveKrw(nativeTransactionAmount(transaction) * transaction.fxRateToKrw);
}

function positiveKrw(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

export function cashFlowSegments(row: CashFlowMonthRow) {
  return [
    { key: "buy", label: "매수", valueKrw: row.buyKrw },
    { key: "sell", label: "매도", valueKrw: row.sellKrw },
    { key: "dividend", label: "배당", valueKrw: row.dividendKrw },
    { key: "deposit", label: "입금", valueKrw: row.depositKrw }
  ];
}

export function cashFlowMonthReportTitle(row: CashFlowMonthRow) {
  const parts = [
    row.buyCount > 0 ? `매수 ${row.buyCount.toLocaleString("ko-KR")}건` : "",
    row.sellCount > 0 ? `매도 ${row.sellCount.toLocaleString("ko-KR")}건` : "",
    row.dividendCount > 0 ? `배당 ${row.dividendCount.toLocaleString("ko-KR")}건` : "",
    row.depositCount > 0 ? `입금 ${row.depositCount.toLocaleString("ko-KR")}건` : ""
  ].filter(Boolean);

  return `${row.label}에는 ${parts.length > 0 ? parts.join(", ") : "표시할 거래"}이 있었습니다.`;
}

function transactionFlowInsights(
  rows: CashFlowMonthRow[],
  excludedZeroTrades: number,
  ignoredMaturityCount: number,
  depositCount: number
): CashFlowInsight[] {
  if (rows.length === 0) {
    return [];
  }

  const insights: CashFlowInsight[] = [];
  const recentRows = rows.slice(0, 3);
  const recentBuy = recentRows.reduce((sum, row) => sum + row.buyKrw, 0);
  const recentSell = recentRows.reduce((sum, row) => sum + row.sellKrw, 0);
  const recentNet = recentBuy - recentSell;
  insights.push({
    key: "recent-net",
    title: recentNet >= 0 ? "최근 순매수 우위" : "최근 매도 우위",
    detail: `최근 ${recentRows.length.toLocaleString("ko-KR")}개 거래월 기준 순매수 ${compactSignedKrw(recentNet)}입니다.`,
    tone: recentNet >= 0 ? "neutral" : "warning"
  });

  const largestBuyMonth = [...rows].sort((a, b) => b.buyKrw - a.buyKrw)[0];
  if (largestBuyMonth?.buyKrw > 0) {
    insights.push({
      key: "largest-buy",
      title: "가장 큰 매수월",
      detail: `${largestBuyMonth.label}에 ${compactKrw(largestBuyMonth.buyKrw)}을 매수했습니다.`,
      tone: "neutral"
    });
  }

  const largestSellMonth = [...rows].sort((a, b) => b.sellKrw - a.sellKrw)[0];
  if (largestSellMonth?.sellKrw > 0) {
    insights.push({
      key: "largest-sell",
      title: "가장 큰 매도월",
      detail: `${largestSellMonth.label}에 매도 대금 ${compactKrw(largestSellMonth.sellKrw)}이 발생했습니다.`,
      tone: "negative"
    });
  }

  const dividendMonths = rows.filter((row) => row.dividendKrw > 0).length;
  if (dividendMonths > 0) {
    const totalDividend = rows.reduce((sum, row) => sum + row.dividendKrw, 0);
    insights.push({
      key: "dividend-months",
      title: "배당 발생",
      detail: `${dividendMonths.toLocaleString("ko-KR")}개 거래월에서 배당 ${compactKrw(totalDividend)}이 확인됩니다.`,
      tone: "positive"
    });
  }

  if (excludedZeroTrades > 0 || depositCount > 0 || ignoredMaturityCount > 0) {
    insights.push({
      key: "calculation-note",
      title: "계산 기준",
      detail: `0주 거래 ${excludedZeroTrades.toLocaleString("ko-KR")}건 제외 · 입금성 ${depositCount.toLocaleString("ko-KR")}건 참고 · 만기 ${ignoredMaturityCount.toLocaleString("ko-KR")}건 제외`,
      tone: excludedZeroTrades > 0 ? "warning" : "neutral"
    });
  }

  return insights.slice(0, 5);
}
