import type { AssetTransaction, AssetType, AssetValuation, BreakdownItem, HistoryPoint, Summary, TransactionType } from "./types";
import type { DashboardIncomePeriodRow } from "./model";
import type {
  CashFlowInsight,
  CashFlowMonthReport,
  CashFlowMonthRow,
  CashFlowReportItem,
  CashFlowReportType,
  PerformanceRow,
  TransactionFlowSummary
} from "./InsightsView";
import { isZeroQuantityTrade } from "./AssetLists";
import { type AssetDetailItem, assetDetailItems } from "./Allocation";
import { compactKrw, compactSignedKrw, formatDisplayDate, formatPercent, nativeTransactionAmount, shiftDate } from "./format";
import { roundNumber } from "./assetRows";

export function performanceRows(assets: AssetValuation[], direction: "top" | "bottom"): PerformanceRow[] {
  const rows = assetDetailItems(
    assets.filter((asset) => asset.valueKrw > 0 && asset.costKrw > 0),
    assets.reduce((sum, asset) => sum + Math.max(0, asset.valueKrw), 0),
    assets.reduce((sum, asset) => sum + Math.max(0, asset.valueKrw), 0)
  ).filter((asset) => asset.gainRate !== null && (direction === "top" ? asset.gainRate > 0 : asset.gainRate < 0));

  return rows
    .sort((a, b) => (direction === "top" ? (b.gainRate ?? 0) - (a.gainRate ?? 0) : (a.gainRate ?? 0) - (b.gainRate ?? 0)))
    .slice(0, 3)
    .map((asset) => ({
      key: asset.key,
      label: asset.name,
      valueKrw: asset.valueKrw,
      gainKrw: asset.gainKrw,
      gainRate: asset.gainRate
    }));
}

const investmentTypes: AssetType[] = ["stock", "dividend", "bond"];

/** Deposits and housing barely move, so they would hide how the investments are doing. */
export function investmentReturnRate(assets: AssetValuation[]) {
  const investments = assets.filter((asset) => investmentTypes.includes(asset.type));
  const costKrw = investments.reduce((sum, asset) => sum + asset.costKrw, 0);
  const gainKrw = investments.reduce((sum, asset) => sum + asset.gainKrw, 0);
  return costKrw > 0 ? roundNumber((gainKrw / costKrw) * 100, 1) : null;
}

const todoHorizonDays = 180;
const bigLossRate = -20;

export type OverviewTodo = { key: string; title: string; detail: string; isUrgent: boolean };

/** Things to act on: failed prices, big losses, then maturities and unlock dates within half a year. */
export function overviewTodos(assets: AssetValuation[], targetDate: string): OverviewTodo[] {
  const names = (items: string[]) => {
    const unique = [...new Set(items)];
    return unique.length > 1 ? `${unique[0]} 외 ${unique.length - 1}개` : unique[0];
  };
  const todos: OverviewTodo[] = [];

  const failed = assets.filter((asset) => asset.lastPriceError);
  if (failed.length > 0) {
    todos.push({ key: "price", title: "시세를 갱신하지 못함", detail: names(failed.map((asset) => asset.name)), isUrgent: true });
  }

  const losses = assetDetailItems(assets.filter((asset) => investmentTypes.includes(asset.type)), 0, 0)
    .filter((item) => item.gainRate !== null && item.gainRate <= bigLossRate)
    .sort((a, b) => a.gainKrw - b.gainKrw);
  if (losses.length > 0) {
    todos.push({ key: "loss", title: "손실이 큰 종목", detail: names(losses.map((item) => item.name)), isUrgent: true });
  }

  const horizon = shiftDate(targetDate, todoHorizonDays);
  const events = new Map<string, { date: string; title: string; names: string[] }>();
  for (const asset of assets) {
    const matures = asset.maturityDate !== null && !asset.maturedAt;
    const date = matures ? asset.maturityDate! : asset.effectiveLiquidFrom;
    if (date <= targetDate || date > horizon) continue;
    const title = matures ? "만기" : "매도 제한 해제";
    const event = events.get(`${date}:${title}`) ?? { date, title, names: [] };
    event.names.push(asset.name);
    events.set(`${date}:${title}`, event);
  }
  for (const [key, event] of [...events].sort(([, a], [, b]) => a.date.localeCompare(b.date))) {
    const days = Math.round((Date.parse(event.date) - Date.parse(targetDate)) / 86_400_000);
    todos.push({ key, title: `${event.title} D-${days}`, detail: `${names(event.names)} · ${formatDisplayDate(event.date)}`, isUrgent: false });
  }

  return todos.slice(0, 4);
}

export function previousHistoryPoint(points: HistoryPoint[], targetDate: string) {
  return [...points]
    .filter((point) => point.date < targetDate)
    .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

function historyPointOnOrBefore(points: HistoryPoint[], targetDate: string) {
  return [...points]
    .filter((point) => point.date <= targetDate)
    .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

export function dashboardPeriodRows(summary: Summary, points: HistoryPoint[], targetDate: string) {
  const targets = [
    { label: "현재", date: targetDate },
    { label: "1개월 전", date: shiftDate(targetDate, -30) },
    { label: "3개월 전", date: shiftDate(targetDate, -90) },
    { label: "1년 전", date: shiftDate(targetDate, -365) },
    { label: "전체 시작", date: points[0]?.date ?? "" }
  ];

  return targets.map((target) => {
    if (target.label === "현재") {
      return {
        label: target.label,
        date: targetDate,
        valueKrw: summary.totalValueKrw,
        deltaKrw: 0
      };
    }

    const point = target.date ? historyPointOnOrBefore(points, target.date) : null;
    return {
      label: target.label,
      date: point?.date ?? null,
      valueKrw: point?.totalValueKrw ?? null,
      deltaKrw: point ? summary.totalValueKrw - point.totalValueKrw : null
    };
  });
}

export function dashboardIncomePeriodRows(summary: Summary, points: HistoryPoint[], targetDate: string): DashboardIncomePeriodRow[] {
  const targets = [
    { label: "1년", date: shiftDate(targetDate, -365) },
    { label: "3개월", date: shiftDate(targetDate, -90) },
    { label: "1개월", date: shiftDate(targetDate, -30) },
    { label: "2주일", date: shiftDate(targetDate, -14) },
    { label: "1주일", date: shiftDate(targetDate, -7) },
    { label: "3일", date: shiftDate(targetDate, -3) },
    { label: "1일", date: shiftDate(targetDate, -1) }
  ];

  return targets.map((target) => {
    const point = historyPointOnOrBefore(points, target.date);
    if (!point) {
      return {
        label: target.label,
        date: null,
        valueKrw: null,
        deltaKrw: null,
        rate: null
      };
    }

    const deltaKrw = summary.totalIncomeKrw - point.totalIncomeKrw;
    return {
      label: target.label,
      date: point.date,
      valueKrw: point.totalIncomeKrw,
      deltaKrw,
      rate: periodReturnRate(deltaKrw, point.totalValueKrw, summary.totalValueKrw)
    };
  });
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

    if (transaction.transactionType === "deposit" && (transaction.amount ?? 0) < 0) return;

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

export function dashboardRiskInsights(
  summary: Summary,
  topAssets: AssetDetailItem[],
  accountRows: BreakdownItem[],
  bottomPerformers: PerformanceRow[],
  points: HistoryPoint[],
  targetDate: string
) {
  const insights: Array<{ title: string; detail: string; tone: "neutral" | "warning" | "negative" | "positive" }> = [];
  const topAsset = topAssets[0];
  const topAccount = accountRows[0];
  const priceErrors = summary.assets.filter((asset) => asset.lastPriceError);
  const monthPoint = historyPointOnOrBefore(points, shiftDate(targetDate, -30));

  if (topAsset && (topAsset.totalShare ?? 0) >= 30) {
    insights.push({
      title: "종목 집중도 확인",
      detail: `${topAsset.name} 비중이 ${formatPercent(topAsset.totalShare)}입니다.`,
      tone: "warning"
    });
  }

  if (topAccount && topAccount.share >= 45) {
    insights.push({
      title: "계좌 집중도 확인",
      detail: `${topAccount.label} 계좌가 전체의 ${formatPercent(topAccount.share)}입니다.`,
      tone: "warning"
    });
  }

  const worst = bottomPerformers[0];
  if (worst) {
    insights.push({
      title: "손실 종목 확인",
      detail: `${worst.label} 수익률 ${formatPercent(worst.gainRate)} · 손익 ${compactSignedKrw(worst.gainKrw)}`,
      tone: "negative"
    });
  }

  if (priceErrors.length > 0) {
    insights.push({
      title: "시세 오류",
      detail: `${priceErrors.slice(0, 2).map((asset) => asset.name).join(", ")}${priceErrors.length > 2 ? ` 외 ${priceErrors.length - 2}개` : ""}`,
      tone: "negative"
    });
  }

  if (!monthPoint) {
    insights.push({
      title: "기간 비교 데이터 부족",
      detail: "한 달 전 기록이 없어 최근 변화 일부를 계산하지 못했습니다.",
      tone: "neutral"
    });
  }

  if (insights.length === 0) {
    insights.push({
      title: "특이사항 없음",
      detail: "현재 데이터 기준 큰 집중, 손실, 시세 오류가 보이지 않습니다.",
      tone: "positive"
    });
  }

  return insights.slice(0, 5);
}
