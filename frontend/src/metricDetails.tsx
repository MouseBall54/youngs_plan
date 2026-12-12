import { ReactNode } from "react";
import { buildOverviewCurrencyBreakdown, buildRealizedCurrencyBreakdown } from "./currencySummary";
import {
  groupedDividendIncomeRows,
  groupedUnrealizedGainRows,
  type RealizedGainDetailRow,
  realizedGainDetailRows
} from "./metricDetailGroups";
import type { Account, AssetTransaction, AssetValuation, SimulationIncome, Summary } from "./types";
import {
  assetLabels,
  compactSignedKrw,
  formatDisplayDate,
  formatFxRate,
  formatKrw,
  formatNullableFxRate,
  formatNullableKrw,
  formatNullableUsd,
  formatPercent,
  formatQuantity,
  formatSignedKrw,
  formatSignedUsd,
  formatUsd,
  gainClass
} from "./format";
import type {
  MetricDetail,
  MetricDetailFormat,
  MetricDetailRow,
  MetricDetailRowDetail,
  MetricTone,
  OverviewCurrencyBreakdown,
  RealizedCurrencyBreakdown,
  RealizedGainCurrencyView,
  SimulationAssetRow,
  SimulationIncomeEvent,
  SimulationLockedItem,
  SimulationResult
} from "./model";
import { expandSimulationIncomeEvents, simulationLockedItemMeta } from "./simulationModel";
import { formatNativeAmount } from "./assetRows";

export function overviewUnrealizedMetricDisplay(
  summary: Summary | null,
  breakdown: OverviewCurrencyBreakdown | null,
  currencyView: RealizedGainCurrencyView
): { value: ReactNode; detail?: string; tone: MetricTone } {
  if (!summary || !breakdown) {
    return { value: compactSignedKrw(0), detail: "데이터 대기 중", tone: "neutral" };
  }

  if (currencyView === "native") {
    return {
      value: formatCurrencySplitGain(breakdown.krw.gainKrw, breakdown.usd.gainNative),
      detail: `원화 환산 총액 ${compactSignedKrw(summary.unrealizedGainKrw)}`,
      tone: metricValueTone(summary.unrealizedGainKrw)
    };
  }

  return {
    value: compactSignedKrw(summary.unrealizedGainKrw),
    detail: "USD 자산 환율 반영",
    tone: metricValueTone(summary.unrealizedGainKrw)
  };
}

export function overviewRealizedMetricDisplay(
  summary: Summary | null,
  breakdown: RealizedCurrencyBreakdown,
  currencyView: RealizedGainCurrencyView
): { value: ReactNode; detail?: string; tone: MetricTone } {
  if (!summary) {
    return { value: compactSignedKrw(0), detail: "데이터 대기 중", tone: "neutral" };
  }

  if (currencyView === "native") {
    return {
      value: formatCurrencySplitGain(breakdown.krwGainKrw, breakdown.usdGainNative),
      detail: `원화 환산 총액 ${compactSignedKrw(summary.realizedGainKrw)}`,
      tone: metricValueTone(summary.realizedGainKrw)
    };
  }

  return {
    value: compactSignedKrw(summary.realizedGainKrw),
    detail: "USD 거래 환율 반영",
    tone: metricValueTone(summary.realizedGainKrw)
  };
}

export function overviewTotalIncomeDetail(summary: Summary | null) {
  if (!summary) return "데이터 대기 중";

  const parts = [
    `평가 ${compactSignedKrw(summary.unrealizedGainKrw)}`,
    `실현 ${compactSignedKrw(summary.realizedGainKrw)}`
  ];

  if (summary.dividendIncomeKrw !== 0) {
    parts.push(`배당 ${compactSignedKrw(summary.dividendIncomeKrw)}`);
  }

  return parts.join(" · ");
}

function metricValueTone(value: number): MetricTone {
  if (value > 0) return "positive";
  if (value < 0) return "negative";
  return "neutral";
}

function formatCurrencySplitGain(krwGainKrw: number, usdGainNative: number) {
  return (
    <span className="metricCurrencySplitValue">
      <span className={`metricCurrencySplitAmount ${gainClass(usdGainNative)}`}>{formatSignedUsd(usdGainNative)}</span>
      <span className="metricCurrencySplitDivider">·</span>
      <span className={`metricCurrencySplitAmount ${gainClass(krwGainKrw)}`}>{compactSignedKrw(krwGainKrw)}</span>
    </span>
  );
}

export function buildSummaryMetricDetails(summary: Summary, transactions: AssetTransaction[], basisDate: string) {
  const details = new Map<string, MetricDetail>();
  const assets = summary.assets;
  const transactionsToDate = transactions.filter((transaction) => transaction.transactionDate <= basisDate);
  const liquidAssets = assets.filter((asset) => asset.isLiquidByDate);
  const lockedAssets = assets.filter((asset) => !asset.isLiquidByDate);
  const realizedTransactions = transactionsToDate.filter((transaction) => transaction.realizedGainKrw !== 0);
  const dividendTransactions = transactionsToDate.filter((transaction) => transaction.dividendIncomeKrw !== 0);
  const unrealizedCurrencyBreakdown = buildOverviewCurrencyBreakdown(summary.assets, summary.totalValueKrw, summary.totalCostKrw);
  const realizedCurrencyBreakdown = buildRealizedCurrencyBreakdown(transactionsToDate);

  details.set("total-cost", {
    key: "total-cost",
    title: "총 원금 구성",
    totalKrw: summary.totalCostKrw,
    basisDate,
    format: "money",
    rows: assetDetailRows(assets, "cost"),
    emptyText: "표시할 원금 내역이 없습니다.",
    note: "보유 자산의 원금 기준 합계입니다."
  });
  details.set("liquid", {
    key: "liquid",
    title: "현금화 가능 내역",
    totalKrw: summary.liquidValueKrw,
    basisDate,
    format: "money",
    rows: assetDetailRows(liquidAssets, "value"),
    emptyText: "현재 현금화 가능한 자산이 없습니다.",
    note: "현재 기준 현금화 가능으로 분류된 자산입니다."
  });
  details.set("locked", {
    key: "locked",
    title: "제한 자산 내역",
    totalKrw: summary.lockedValueKrw,
    basisDate,
    format: "money",
    rows: assetDetailRows(lockedAssets, "value", lockedAssetMeta),
    emptyText: "현재 제한 상태인 자산이 없습니다.",
    note: "계좌 제한과 사용자가 지정한 자산 제한을 기준으로 합니다."
  });
  details.set("total-income", {
    key: "total-income",
    title: "누적 손익 구성",
    totalKrw: summary.totalIncomeKrw,
    basisDate,
    format: "signed",
    rows: [
      {
        id: "total-income-unrealized",
        label: "평가손익",
        meta: "현재 보유 자산의 미실현 손익",
        amountKrw: roundMetricAmount(summary.unrealizedGainKrw),
        tone: metricTone(summary.unrealizedGainKrw)
      },
      {
        id: "total-income-realized",
        label: "실현손익",
        meta: `${realizedTransactions.length.toLocaleString("ko-KR")}건 거래 기준`,
        amountKrw: roundMetricAmount(summary.realizedGainKrw),
        tone: metricTone(summary.realizedGainKrw)
      },
      {
        id: "total-income-dividend",
        label: "배당수익",
        meta: `${dividendTransactions.length.toLocaleString("ko-KR")}건 배당 기준`,
        amountKrw: roundMetricAmount(summary.dividendIncomeKrw),
        tone: metricTone(summary.dividendIncomeKrw)
      }
    ],
    emptyText: "표시할 수익 구성 내역이 없습니다.",
    note: "평가손익, 실현손익, 배당수익을 합산합니다. 이미 판 종목의 손익도 포함합니다."
  });
  details.set("unrealized", {
    key: "unrealized",
    title: "평가손익 내역",
    totalKrw: summary.unrealizedGainKrw,
    basisDate,
    format: "signed",
    rows: groupedUnrealizedGainDetailRows(assets),
    emptyText: "평가손익이 있는 보유 자산이 없습니다.",
    note: "현재 보유 자산별 미실현 손익입니다.",
    summaryItems: unrealizedMetricSummaryItems(summary, unrealizedCurrencyBreakdown),
    groupRowsByTone: true
  });
  details.set("realized", {
    key: "realized",
    title: "실현손익 내역",
    totalKrw: summary.realizedGainKrw,
    basisDate,
    format: "signed",
    rows: realizedGainMetricDetailRows(realizedTransactions),
    emptyText: "실현손익이 있는 거래가 없습니다.",
    note: "매도 총액에서 기존 원가를 차감한 실현손익과, 매수에 쓴 외화 현금의 환차익입니다.",
    summaryItems: realizedMetricSummaryItems(realizedCurrencyBreakdown),
    groupRowsByTone: true
  });
  details.set("dividend", {
    key: "dividend",
    title: "배당수익 내역",
    totalKrw: summary.dividendIncomeKrw,
    basisDate,
    format: "signed",
    rows: groupedDividendIncomeDetailRows(dividendTransactions, assets),
    emptyText: "배당수익 거래가 없습니다.",
    note: "기준일까지 반영된 배당 거래입니다.",
    groupRowsByTone: true
  });

  return details;
}

export function buildSimulationMetricDetails(
  result: SimulationResult,
  incomes: SimulationIncome[],
  accounts: Account[],
  startDate: string,
  endDate: string
) {
  const details = new Map<string, MetricDetail>();
  const finalPoint = result.finalPoint;
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const incomeEvents = expandSimulationIncomeEvents(incomes, accountById, startDate, endDate);
  const liquidAssets = result.assetRows.filter((asset) => asset.availableFrom !== null && asset.availableFrom <= finalPoint.date);
  const liquidAssetValue = liquidAssets.reduce((sum, asset) => sum + asset.valueKrw, 0);
  const liquidIncomeValue = Math.max(0, finalPoint.liquidValueKrw - liquidAssetValue);

  details.set("simulation-total", {
    key: "simulation-total",
    title: "예상 총자산 구성",
    totalKrw: finalPoint.totalValueKrw,
    basisDate: finalPoint.date,
    format: "money",
    rows: [
      {
        id: "simulation-total-assets",
        label: "시작 자산",
        meta: `${result.assetRows.length.toLocaleString("ko-KR")}개 자산`,
        amountKrw: roundMetricAmount(result.startingAssetsKrw)
      },
      {
        id: "simulation-total-income",
        label: "누적 예상 수입",
        meta: `${incomeEvents.length.toLocaleString("ko-KR")}건 예상 이벤트`,
        amountKrw: roundMetricAmount(result.cumulativeIncomeKrw)
      }
    ],
    emptyText: "예상 총자산 구성 내역이 없습니다.",
    note: "시작 자산에 시뮬레이션 기간의 예상 수입을 더합니다."
  });
  details.set("simulation-liquid", {
    key: "simulation-liquid",
    title: "시뮬레이션 현금화 가능 내역",
    totalKrw: finalPoint.liquidValueKrw,
    basisDate: finalPoint.date,
    format: "money",
    rows: [
      ...simulationAssetDetailRows(liquidAssets),
      ...(liquidIncomeValue > 0
        ? [
            {
              id: "simulation-liquid-income",
              label: "현금화 가능 예상 수입",
              meta: "시뮬레이션 기간 중 현금화 가능해진 수입",
              amountKrw: roundMetricAmount(liquidIncomeValue)
            }
          ]
        : [])
    ],
    emptyText: "시뮬레이션 종료 시점에 현금화 가능한 내역이 없습니다.",
    note: "종료 기준일에 현금화 가능한 자산과 수입입니다."
  });
  details.set("simulation-locked", {
    key: "simulation-locked",
    title: "시뮬레이션 제한 자산 내역",
    totalKrw: finalPoint.lockedValueKrw,
    basisDate: finalPoint.date,
    format: "money",
    rows: [
      ...simulationLockedDetailRows(finalPoint.detail.accountLockedItems, "계좌 제한"),
      ...simulationLockedDetailRows(finalPoint.detail.assetLockedItems, "자산 제한")
    ],
    emptyText: "시뮬레이션 종료 시점에 제한 상태인 내역이 없습니다.",
    note: "종료 기준일에도 현금화되지 않은 계좌/자산 제한입니다."
  });
  details.set("simulation-income", {
    key: "simulation-income",
    title: "누적 예상 수입 내역",
    totalKrw: result.cumulativeIncomeKrw,
    basisDate: finalPoint.date,
    format: "money",
    rows: simulationIncomeDetailRows(incomeEvents),
    emptyText: "입력된 예상 수입이 없습니다.",
    note: "반복 수입은 기간 내 발생 횟수별로 합산합니다."
  });

  return details;
}

function unrealizedMetricSummaryItems(summary: Summary, breakdown: OverviewCurrencyBreakdown): MetricDetailRowDetail[] {
  const items: MetricDetailRowDetail[] = [
    {
      label: "보유 종목 수익률",
      value: formatPercent(summary.totalGainRate),
      tone: metricTone(summary.unrealizedGainKrw),
      toneValue: summary.unrealizedGainKrw
    },
    {
      label: "원화 자산",
      value: compactSignedKrw(breakdown.krw.gainKrw),
      tone: metricTone(breakdown.krw.gainKrw),
      toneValue: breakdown.krw.gainKrw
    }
  ];

  if (breakdown.usd.valueKrw !== 0 || breakdown.usd.costKrw !== 0) {
    items.push(
      {
        label: "USD 가격",
        value: compactSignedKrw(breakdown.usd.priceGainKrw),
        tone: metricTone(breakdown.usd.priceGainKrw),
        toneValue: breakdown.usd.priceGainKrw
      },
      {
        label: "환율",
        value: compactSignedKrw(breakdown.usd.exchangeGainKrw),
        tone: metricTone(breakdown.usd.exchangeGainKrw),
        toneValue: breakdown.usd.exchangeGainKrw
      },
      {
        label: "USD 기준",
        value: `${formatSignedUsd(breakdown.usd.gainNative)} · ${formatPercent(breakdown.usd.gainRateNative)}`,
        tone: metricTone(breakdown.usd.gainNative),
        toneValue: breakdown.usd.gainNative
      }
    );
  }

  return items;
}

function realizedMetricSummaryItems(breakdown: RealizedCurrencyBreakdown): MetricDetailRowDetail[] {
  const items: MetricDetailRowDetail[] = [
    {
      label: "원화 거래",
      value: compactSignedKrw(breakdown.krwGainKrw),
      tone: metricTone(breakdown.krwGainKrw),
      toneValue: breakdown.krwGainKrw
    }
  ];

  if (breakdown.usdGainKrw !== 0 || breakdown.usdPriceGainKrw !== 0 || breakdown.usdExchangeGainKrw !== 0) {
    items.push(
      {
        label: "USD 가격",
        value: compactSignedKrw(breakdown.usdPriceGainKrw),
        tone: metricTone(breakdown.usdPriceGainKrw),
        toneValue: breakdown.usdPriceGainKrw
      },
      {
        label: "환율",
        value: compactSignedKrw(breakdown.usdExchangeGainKrw),
        tone: metricTone(breakdown.usdExchangeGainKrw),
        toneValue: breakdown.usdExchangeGainKrw
      },
      {
        label: "USD 기준",
        value: `${formatSignedUsd(breakdown.usdGainNative)} · ${formatPercent(breakdown.usdGainRateNative)}`,
        tone: metricTone(breakdown.usdGainNative),
        toneValue: breakdown.usdGainNative
      }
    );
  }

  return items;
}

function assetDetailRows(
  assets: AssetValuation[],
  amountType: "value" | "cost" | "gain",
  metaFormatter: (asset: AssetValuation) => string = baseAssetMeta
): MetricDetailRow[] {
  return [...assets]
    .sort((a, b) => Math.abs(metricAssetAmount(b, amountType)) - Math.abs(metricAssetAmount(a, amountType)))
    .map((asset) => ({
      id: `${amountType}-${asset.id}`,
      label: asset.name,
      meta: metaFormatter(asset),
      amountKrw: roundMetricAmount(metricAssetAmount(asset, amountType)),
      rateText: amountType === "gain" ? formatPercent(asset.gainRate) : undefined,
      tone: amountType === "gain" ? metricTone(asset.gainKrw) : undefined
    }));
}

function groupedUnrealizedGainDetailRows(assets: AssetValuation[]): MetricDetailRow[] {
  return groupedUnrealizedGainRows(assets).map((row) => {
    const tickerText = row.ticker ? ` · ${row.ticker}` : "";
    const countText = row.count > 1 ? ` · ${row.count.toLocaleString("ko-KR")}건 합산` : "";

    return {
      id: `unrealized-${row.key}`,
      label: row.label,
      meta: `${row.accountName} · ${assetLabels[row.type]}${tickerText}${countText}`,
      amountKrw: roundMetricAmount(row.amountKrw),
      rateText: formatPercent(row.gainRate),
      tone: metricTone(row.amountKrw)
    };
  });
}

/** Dollars spent on a buy realize only the exchange gain, so there is no sale price or share count to show. */
function cashExchangeDetailRow(row: RealizedGainDetailRow): MetricDetailRow {
  const details: MetricDetailRowDetail[] = [
    { label: "사용일", value: formatDisplayDate(row.transactionDate) },
    { label: "사용한 현금", value: formatNativeAmount(row.sellTotalNative, row.currency) },
    { label: "현금 원가 환율", value: formatNullableFxRate(row.averageBuyFxRateToKrw) },
    { label: "매수 환율", value: formatFxRate(row.sellFxRateToKrw) },
    { label: "환차익/환차손", value: formatSignedKrw(row.gainKrw), tone: metricTone(row.gainKrw), toneValue: row.gainKrw }
  ];
  const display = { amountText: formatSignedKrw(row.gainKrw), rateText: formatPercent(row.gainRate), toneValue: row.gainKrw, details };

  return {
    id: `realized-${row.id}`,
    label: `${row.label} 매수에 쓴 현금`,
    meta: `${formatDisplayDate(row.transactionDate)} · ${row.accountName} · 환차익`,
    currency: row.currency,
    amountKrw: roundMetricAmount(row.gainKrw),
    rateText: display.rateText,
    tone: metricTone(row.gainKrw),
    details,
    displayByCurrency: { krw: display, native: display }
  };
}

function realizedGainMetricDetailRows(transactions: AssetTransaction[]): MetricDetailRow[] {
  return realizedGainDetailRows(transactions).map((row) => {
    if (row.isCashExchange) return cashExchangeDetailRow(row);

    const quantityText = row.quantity !== null ? `${formatQuantity(row.quantity)}주` : "-";
    const tickerText = row.ticker ? ` · ${row.ticker}` : "";
    const isUsd = row.currency === "USD";
    const krwDetails: MetricDetailRowDetail[] = [
      { label: "표시 기준", value: "원화 기준" },
      { label: "매도일", value: formatDisplayDate(row.transactionDate) },
      { label: "매도 수량", value: quantityText },
      { label: "매수 단가", value: formatNullableKrw(row.buyUnitCostKrw) },
      { label: "매도 단가", value: formatNullableKrw(row.sellUnitPriceKrw) },
      { label: "매수 총 금액", value: formatKrw(row.buyTotalKrw) },
      { label: "매도 총 금액", value: formatKrw(row.sellTotalKrw) },
      { label: isUsd ? "가격 차익/차손" : "실현 수익", value: formatSignedKrw(isUsd ? row.priceGainKrw : row.gainKrw), tone: metricTone(isUsd ? row.priceGainKrw : row.gainKrw), toneValue: isUsd ? row.priceGainKrw : row.gainKrw },
      ...(isUsd
        ? [
            {
              label: "환차익/환차손",
              value: row.exchangeBreakdownAvailable ? formatSignedKrw(row.exchangeGainKrw) : "-",
              tone: metricTone(row.exchangeGainKrw),
              toneValue: row.exchangeGainKrw
            },
            { label: "총 실현손익", value: formatSignedKrw(row.gainKrw), tone: metricTone(row.gainKrw), toneValue: row.gainKrw }
          ]
        : []),
      { label: "실현 수익률", value: formatPercent(row.gainRate), tone: metricTone(row.gainKrw), toneValue: row.gainKrw },
      ...(isUsd
        ? [
            { label: "매수 환율", value: formatNullableFxRate(row.averageBuyFxRateToKrw) },
            { label: "매도 환율", value: formatFxRate(row.sellFxRateToKrw) }
          ]
        : [])
    ];
    const nativeDetails: MetricDetailRowDetail[] = isUsd
      ? [
          { label: "표시 기준", value: "달러 기준" },
          { label: "매도일", value: formatDisplayDate(row.transactionDate) },
          { label: "매도 수량", value: quantityText },
          { label: "매수 단가", value: formatNullableUsd(row.buyUnitCostNative) },
          { label: "매도 단가", value: formatNullableUsd(row.sellUnitPriceNative) },
          { label: "매수 총 금액", value: formatUsd(row.buyTotalNative) },
          { label: "매도 총 금액", value: formatUsd(row.sellTotalNative) },
          { label: "실현 수익", value: formatSignedUsd(row.gainNative), tone: metricTone(row.gainNative), toneValue: row.gainNative },
          { label: "실현 수익률", value: formatPercent(row.nativeGainRate), tone: metricTone(row.gainNative), toneValue: row.gainNative }
        ]
      : krwDetails;

    return {
      id: `realized-${row.id}`,
      label: row.label,
      meta: `${formatDisplayDate(row.transactionDate)} · ${row.accountName}${tickerText} · ${row.currency} 매도 ${quantityText}`,
      currency: row.currency,
      amountKrw: roundMetricAmount(row.gainKrw),
      rateText: formatPercent(row.gainRate),
      tone: metricTone(row.gainKrw),
      details: krwDetails,
      displayByCurrency: {
        krw: {
          amountText: formatSignedKrw(row.gainKrw),
          rateText: formatPercent(row.gainRate),
          toneValue: row.gainKrw,
          details: krwDetails
        },
        native: {
          amountText: isUsd ? formatSignedUsd(row.gainNative) : formatSignedKrw(row.gainKrw),
          rateText: formatPercent(isUsd ? row.nativeGainRate : row.gainRate),
          toneValue: isUsd ? row.gainNative : row.gainKrw,
          details: nativeDetails
        }
      }
    };
  });
}

function groupedDividendIncomeDetailRows(transactions: AssetTransaction[], assets: AssetValuation[]): MetricDetailRow[] {
  return groupedDividendIncomeRows(transactions, assets).map((row) => ({
    id: `dividend-${row.key}`,
    label: row.label,
    meta: `${row.accountName} · ${row.count.toLocaleString("ko-KR")}건 · ${formatMetricDateRange(row.firstDate, row.lastDate)}`,
    amountKrw: roundMetricAmount(row.amountKrw),
    tone: metricTone(row.amountKrw)
  }));
}

function formatMetricDateRange(firstDate: string, lastDate: string) {
  return firstDate === lastDate ? formatDisplayDate(firstDate) : `${formatDisplayDate(firstDate)}~${formatDisplayDate(lastDate)}`;
}

function simulationAssetDetailRows(assets: SimulationAssetRow[]): MetricDetailRow[] {
  return [...assets]
    .sort((a, b) => b.valueKrw - a.valueKrw)
    .map((asset) => ({
      id: `simulation-asset-${asset.id}`,
      label: asset.name,
      meta: `${asset.accountName} · ${asset.availableFrom ? `${asset.availableFrom}부터 가능` : "현금화 불가"}`,
      amountKrw: roundMetricAmount(asset.valueKrw)
    }));
}

function simulationLockedDetailRows(items: SimulationLockedItem[], reasonLabel: string): MetricDetailRow[] {
  return items.map((item) => ({
    id: `${reasonLabel}-${item.key}`,
    label: item.name,
    meta: `${reasonLabel} · ${simulationLockedItemMeta(item)}`,
    amountKrw: roundMetricAmount(item.amountKrw),
    tone: "warning" as const
  }));
}

function simulationIncomeDetailRows(events: SimulationIncomeEvent[]): MetricDetailRow[] {
  const grouped = events.reduce<Map<string, { name: string; accountName: string | null; amountKrw: number; count: number; firstDate: string; lastDate: string }>>(
    (acc, event) => {
      const key = `${event.name}:${event.accountName ?? ""}`;
      const current =
        acc.get(key) ??
        {
          name: event.name,
          accountName: event.accountName,
          amountKrw: 0,
          count: 0,
          firstDate: event.date,
          lastDate: event.date
        };
      current.amountKrw += event.amountKrw;
      current.count += 1;
      if (event.date < current.firstDate) current.firstDate = event.date;
      if (event.date > current.lastDate) current.lastDate = event.date;
      acc.set(key, current);
      return acc;
    },
    new Map()
  );

  return Array.from(grouped.entries())
    .map(([key, row]) => ({
      id: `simulation-income-${key}`,
      label: row.name,
      meta: `${row.accountName ? `${row.accountName} · ` : ""}${row.count.toLocaleString("ko-KR")}회 · ${formatDisplayDate(row.firstDate)}~${formatDisplayDate(row.lastDate)}`,
      amountKrw: roundMetricAmount(row.amountKrw)
    }))
    .sort((a, b) => b.amountKrw - a.amountKrw);
}

function metricAssetAmount(asset: AssetValuation, amountType: "value" | "cost" | "gain") {
  if (amountType === "cost") return asset.costKrw;
  if (amountType === "gain") return asset.gainKrw;
  return asset.valueKrw;
}

function baseAssetMeta(asset: AssetValuation) {
  const tickerText = asset.ticker ? ` · ${asset.ticker}` : "";
  return `${asset.accountName} · ${assetLabels[asset.type]}${tickerText}`;
}

function lockedAssetMeta(asset: AssetValuation) {
  if (asset.liquidityBlockReason === "account") {
    return `${asset.accountName} · 계좌 제한${asset.accountLiquidityUnlockDate ? ` · ${asset.accountLiquidityUnlockDate} 이후` : ""}`;
  }
  return `${asset.accountName} · 자산 제한 · ${asset.effectiveLiquidFrom} 이후`;
}

function metricTone(value: number): MetricDetailRow["tone"] {
  if (value > 0) return "positive";
  if (value < 0) return "negative";
  return "neutral";
}

export function metricDetailRowClass(row: MetricDetailRow, format: MetricDetailFormat) {
  if (row.tone === "warning") return "gain warning";
  if (format === "signed" || row.tone === "positive" || row.tone === "negative") return gainClass(row.amountKrw);
  return "";
}

export function formatMetricDetailAmount(value: number, format: MetricDetailFormat) {
  return format === "signed" ? formatSignedKrw(value) : formatKrw(value);
}

function roundMetricAmount(value: number) {
  return Math.round(value);
}
