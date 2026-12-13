import { realizedGainDetailRows, type RealizedGainTransactionInput } from "./metricDetailGroups";
import type { AssetValuation } from "./types";
import { compactKrw, compactSignedKrw, formatKrw, formatSignedKrw, formatSignedUsd, formatUsd } from "./format";

/** An amount in each currency, not converted. A currency that plays no part is left out. */
export type CurrencyAmounts = { usd?: number; krw?: number };

/** "isExact" writes won in full instead of 만 and 억. */
export type CurrencyAmountFormat = { signed?: boolean; isExact?: boolean };

export type CurrencyAssetInput = Pick<
  AssetValuation,
  "currency" | "quantity" | "currentValue" | "averageCost" | "valueKrw" | "costKrw" | "gainKrw" | "fxRateToKrw"
>;

export type CurrencyValueBucket = {
  valueKrw: number;
  costKrw: number;
  gainKrw: number;
  gainRate: number | null;
};

export type UsdCurrencyValueBucket = CurrencyValueBucket & {
  valueNative: number;
  costNative: number;
  gainNative: number;
  gainRateNative: number | null;
  priceGainKrw: number;
  exchangeGainKrw: number;
};

export type OverviewCurrencyBreakdown = {
  krw: CurrencyValueBucket;
  usd: UsdCurrencyValueBucket;
  total: CurrencyValueBucket & {
    assetValueKrw: number;
    isValueAligned: boolean;
  };
};

export type RealizedCurrencyBreakdown = {
  totalGainKrw: number;
  krwGainKrw: number;
  usdGainKrw: number;
  usdGainNative: number;
  usdCostNative: number;
  usdGainRateNative: number | null;
  usdPriceGainKrw: number;
  usdExchangeGainKrw: number;
  /** The part of the exchange gain that came from spending dollars: won with no dollar gain beside it. */
  usdSpentGainKrw: number;
};

export function currencyParts(amounts: CurrencyAmounts, { signed = false, isExact = false }: CurrencyAmountFormat = {}) {
  const krwText = isExact ? (signed ? formatSignedKrw : formatKrw) : signed ? compactSignedKrw : compactKrw;
  const parts = [
    ...(amounts.usd === undefined ? [] : [{ currency: "usd", value: amounts.usd, text: (signed ? formatSignedUsd : formatUsd)(amounts.usd) }]),
    ...(amounts.krw === undefined ? [] : [{ currency: "krw", value: amounts.krw, text: krwText(amounts.krw) }])
  ];
  const filled = parts.filter((part) => Math.abs(part.value) >= (part.currency === "usd" ? 0.005 : 0.5));
  if (filled.length > 0) return filled;
  return parts.length > 0 ? parts.slice(0, 1) : [{ currency: "krw", value: 0, text: krwText(0) }];
}

export function currencyText(amounts: CurrencyAmounts, format?: CurrencyAmountFormat) {
  return currencyParts(amounts, format)
    .map((part) => part.text)
    .join(" · ");
}

export function addAmounts(items: CurrencyAmounts[]): CurrencyAmounts {
  return items.reduce<CurrencyAmounts>((sum, item) => {
    if (item.usd !== undefined) sum.usd = roundNative((sum.usd ?? 0) + item.usd);
    if (item.krw !== undefined) sum.krw = (sum.krw ?? 0) + item.krw;
    return sum;
  }, {});
}

export function breakdownAmounts({ usd, krw }: OverviewCurrencyBreakdown, figure: "value" | "cost" | "gain"): CurrencyAmounts {
  const isHeld = (bucket: CurrencyValueBucket) => bucket.valueKrw !== 0 || bucket.costKrw !== 0;
  return {
    ...(isHeld(usd) && { usd: usd[`${figure}Native`] }),
    ...(isHeld(krw) && { krw: krw[`${figure}Krw`] })
  };
}

export function assetAmounts(assets: CurrencyAssetInput[], figure: "value" | "cost" | "gain") {
  return breakdownAmounts(buildOverviewCurrencyBreakdown(assets), figure);
}

/** Realized gains by currency, and the exchange gain on sales that neither amount contains. */
export function realizedAmounts(breakdown: RealizedCurrencyBreakdown): { amounts: CurrencyAmounts; exchangeGainKrw: number } {
  const krw = breakdown.krwGainKrw + breakdown.usdSpentGainKrw;
  return {
    amounts: { ...(breakdown.usdGainNative !== 0 && { usd: breakdown.usdGainNative }), ...(krw !== 0 && { krw }) },
    exchangeGainKrw: breakdown.usdExchangeGainKrw - breakdown.usdSpentGainKrw
  };
}

export function buildOverviewCurrencyBreakdown(
  assets: CurrencyAssetInput[],
  expectedTotalValueKrw?: number,
  expectedTotalCostKrw?: number
): OverviewCurrencyBreakdown {
  const krwTotals = { valueKrw: 0, costKrw: 0, gainKrw: 0 };
  const usdTotals = {
    valueKrw: 0,
    costKrw: 0,
    gainKrw: 0,
    valueNative: 0,
    costNative: 0,
    gainNative: 0,
    priceGainKrw: 0,
    exchangeGainKrw: 0
  };

  assets.forEach((asset) => {
    const valueKrw = Math.round(asset.valueKrw);
    const costKrw = Math.round(asset.costKrw);
    const gainKrw = Math.round(asset.gainKrw);

    if (asset.currency.toUpperCase() === "USD") {
      const valueNative = estimateAssetNativeValue(asset);
      const costNative = estimateAssetNativeCost(asset);
      const gainNative = valueNative - costNative;
      const priceGainKrw = Math.round(gainNative * asset.fxRateToKrw);

      usdTotals.valueKrw += valueKrw;
      usdTotals.costKrw += costKrw;
      usdTotals.gainKrw += gainKrw;
      usdTotals.valueNative += valueNative;
      usdTotals.costNative += costNative;
      usdTotals.gainNative += gainNative;
      usdTotals.priceGainKrw += priceGainKrw;
      usdTotals.exchangeGainKrw += gainKrw - priceGainKrw;
      return;
    }

    krwTotals.valueKrw += valueKrw;
    krwTotals.costKrw += costKrw;
    krwTotals.gainKrw += gainKrw;
  });

  const assetValueKrw = Math.round(krwTotals.valueKrw + usdTotals.valueKrw);
  const totalValueKrw = Math.round(expectedTotalValueKrw ?? assetValueKrw);
  const totalCostKrw = Math.round(expectedTotalCostKrw ?? krwTotals.costKrw + usdTotals.costKrw);
  const totalGainKrw = Math.round(krwTotals.gainKrw + usdTotals.gainKrw);

  return {
    krw: {
      ...krwTotals,
      gainRate: gainRate(krwTotals.gainKrw, krwTotals.costKrw)
    },
    usd: {
      ...usdTotals,
      gainNative: roundNative(usdTotals.gainNative),
      valueNative: roundNative(usdTotals.valueNative),
      costNative: roundNative(usdTotals.costNative),
      gainRate: gainRate(usdTotals.gainKrw, usdTotals.costKrw),
      gainRateNative: gainRate(usdTotals.gainNative, usdTotals.costNative)
    },
    total: {
      valueKrw: totalValueKrw,
      costKrw: totalCostKrw,
      gainKrw: totalGainKrw,
      gainRate: gainRate(totalGainKrw, totalCostKrw),
      assetValueKrw,
      isValueAligned: Math.abs(assetValueKrw - totalValueKrw) <= 1
    }
  };
}

export function buildRealizedCurrencyBreakdown(
  transactions: RealizedGainTransactionInput[],
  basisDate?: string
): RealizedCurrencyBreakdown {
  const rows = realizedGainDetailRows(transactions.filter((transaction) => !basisDate || transaction.transactionDate <= basisDate));

  const totals = rows.reduce(
    (acc, row) => {
      if (row.currency === "USD") {
        acc.usdGainKrw += row.gainKrw;
        acc.usdGainNative += row.gainNative;
        if (row.isCashExchange) acc.usdSpentGainKrw += row.exchangeGainKrw;
        else acc.usdCostNative += row.buyTotalNative;
        acc.usdPriceGainKrw += row.priceGainKrw;
        acc.usdExchangeGainKrw += row.exchangeGainKrw;
      } else {
        acc.krwGainKrw += row.gainKrw;
      }

      acc.totalGainKrw += row.gainKrw;
      return acc;
    },
    {
      totalGainKrw: 0,
      krwGainKrw: 0,
      usdGainKrw: 0,
      usdGainNative: 0,
      usdCostNative: 0,
      usdPriceGainKrw: 0,
      usdExchangeGainKrw: 0,
      usdSpentGainKrw: 0
    }
  );

  return {
    ...totals,
    usdGainNative: roundNative(totals.usdGainNative),
    usdCostNative: roundNative(totals.usdCostNative),
    usdGainRateNative: gainRate(totals.usdGainNative, totals.usdCostNative)
  };
}

function estimateAssetNativeValue(asset: CurrencyAssetInput) {
  if (asset.quantity !== null) {
    if (asset.currentValue !== null) return asset.currentValue * asset.quantity;
    if (asset.averageCost !== null) return asset.averageCost * asset.quantity;
  }

  return asset.currentValue ?? 0;
}

function estimateAssetNativeCost(asset: CurrencyAssetInput) {
  if (asset.quantity !== null && asset.averageCost !== null) {
    return asset.quantity * asset.averageCost;
  }

  return estimateAssetNativeValue(asset);
}

function gainRate(gain: number, cost: number) {
  return cost > 0 ? Math.round((gain / cost) * 1000) / 10 : null;
}

function roundNative(value: number) {
  return Math.round(value * 100) / 100;
}
