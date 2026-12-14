import type { AssetType, AssetValuation, PriceSource } from "./types";
import {
  assetLabels,
  daysUntil,
  formatDisplayDate,
  formatKrw,
  formatSignedKrw,
  formatSignedUsd,
  formatUsd,
  marketLabels,
  priceSourceLabels,
  toNumberOrNull
} from "./format";
import { buildOverviewCurrencyBreakdown } from "./currencySummary";
import type { AssetForm, OverviewCurrencyBreakdown } from "./model";

export function aggregateAssetRows(assets: AssetValuation[]): AssetValuation[] {
  const groups = assets.reduce<Map<string, AssetValuation[]>>((acc, asset) => {
    const key = assetAggregationKey(asset);
    acc.set(key, [...(acc.get(key) ?? []), asset]);
    return acc;
  }, new Map());

  return Array.from(groups.values())
    .map((group) => aggregateAssetGroup(group))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export const assetSortLabels = {
  value: "금액 큰 순",
  gain: "이익 큰 순",
  loss: "손실 큰 순",
  rate: "수익률 높은 순",
  rateLow: "수익률 낮은 순"
};

export type AssetSort = keyof typeof assetSortLabels;

export function sortAssetRows<T extends AssetValuation>(assets: T[], sort: AssetSort): T[] {
  const compare: Record<AssetSort, (a: AssetValuation, b: AssetValuation) => number> = {
    value: (a, b) => b.valueKrw - a.valueKrw,
    gain: (a, b) => b.gainKrw - a.gainKrw,
    loss: (a, b) => a.gainKrw - b.gainKrw,
    rate: (a, b) => (b.gainRate ?? -Infinity) - (a.gainRate ?? -Infinity),
    rateLow: (a, b) => (a.gainRate ?? Infinity) - (b.gainRate ?? Infinity)
  };
  return [...assets].sort(compare[sort]);
}

export function filterAssetRows(assets: AssetValuation[], query: string, accountId: string, types: AssetType[]) {
  const normalizedQuery = normalizeAssetName(query);

  return assets.filter((asset) => {
    const matchesQuery =
      !normalizedQuery ||
      [asset.name, asset.accountName, asset.ticker ?? "", assetLabels[asset.type], marketLabels[asset.market]]
        .map(normalizeAssetName)
        .some((value) => value.includes(normalizedQuery));
    const matchesAccount = accountId === "all" || asset.accountId === accountId;
    const matchesType = types.length === 0 || types.includes(asset.type);

    return matchesQuery && matchesAccount && matchesType;
  });
}

export function aggregateAssetGroup(group: AssetValuation[]): AssetValuation {
  if (group.length === 1) {
    return { ...group[0], lotCount: 1, lotIds: [group[0].id] };
  }

  const sortedByDate = [...group].sort((a, b) => a.valuationDate.localeCompare(b.valuationDate));
  const latest = [...group].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const totalQuantity = sumNullable(group.map((asset) => asset.quantity));
  const nativeCost = group.reduce((sum, asset) => sum + estimateAssetNativeCost(asset), 0);
  const nativeValue = group.reduce((sum, asset) => sum + estimateAssetNativeValue(asset), 0);
  const totalValueKrw = roundNumber(group.reduce((sum, asset) => sum + asset.valueKrw, 0), 0);
  const totalCostKrw = roundNumber(group.reduce((sum, asset) => sum + asset.costKrw, 0), 0);
  const gainKrw = totalValueKrw - totalCostKrw;

  return {
    ...latest,
    id: `group:${group.map((asset) => asset.id).sort().join(":")}`,
    quantity: totalQuantity,
    averageCost: totalQuantity !== null && totalQuantity > 0 && nativeCost > 0 ? roundNumber(nativeCost / totalQuantity, 4) : null,
    currentValue:
      totalQuantity !== null && totalQuantity > 0 && nativeValue > 0
        ? roundNumber(nativeValue / totalQuantity, 4)
        : roundNumber(nativeValue, 4),
    purchaseFxRateToKrw: nativeCost > 0 ? roundNumber(totalCostKrw / nativeCost, 4) : latest.purchaseFxRateToKrw,
    fxRateToKrw: nativeValue > 0 ? roundNumber(totalValueKrw / nativeValue, 4) : latest.fxRateToKrw,
    maturityDate: latestNonNull(group.map((asset) => asset.maturityDate)),
    maturityAmount: sumNullable(group.map((asset) => asset.maturityAmount)),
    maturityCurrency: latest.maturityCurrency,
    maturityFxRateToKrw: latest.maturityFxRateToKrw,
    autoConvertOnMaturity: group.some((asset) => asset.autoConvertOnMaturity),
    maturedAt: latestNonNull(group.map((asset) => asset.maturedAt)),
    valuationDate: sortedByDate[0].valuationDate,
    liquidFrom: group.reduce((maxDate, asset) => (asset.liquidFrom > maxDate ? asset.liquidFrom : maxDate), group[0].liquidFrom),
    priceSource: aggregatePriceSource(group),
    lastPriceAt: latestNonNull(group.map((asset) => asset.lastPriceAt)),
    lastPriceError: group.find((asset) => asset.lastPriceError)?.lastPriceError ?? null,
    createdAt: latest.createdAt,
    valueKrw: totalValueKrw,
    costKrw: totalCostKrw,
    gainKrw,
    gainRate: totalCostKrw > 0 ? roundNumber((gainKrw / totalCostKrw) * 100, 1) : null,
    isLiquidByDate: group.every((asset) => asset.isLiquidByDate),
    effectiveLiquidFrom: group.reduce(
      (maxDate, asset) => (asset.effectiveLiquidFrom > maxDate ? asset.effectiveLiquidFrom : maxDate),
      group[0].effectiveLiquidFrom
    ),
    liquidityBlockReason: group.every((asset) => asset.isLiquidByDate)
      ? "liquid"
      : group.some((asset) => asset.liquidityBlockReason === "account")
        ? "account"
        : "asset",
    lotCount: group.length,
    lotIds: group.map((asset) => asset.id),
    firstValuationDate: sortedByDate[0].valuationDate,
    latestValuationDate: sortedByDate[sortedByDate.length - 1].valuationDate
  };
}

export function assetAggregationKey(asset: AssetValuation) {
  return `${asset.accountId}:${assetAggregationIdentity(asset)}`;
}

export type CompanyRow = AssetValuation & { positions: AssetValuation[] };

/** One row per company: the same stock in several accounts, and its share classes (GOOGL and GOOG), belong together. */
export function companyRows(assets: AssetValuation[]): CompanyRow[] {
  // The same ticker may have been saved under different names.
  const firstByTicker = new Map<string, AssetValuation>();
  for (const asset of assets) {
    const ticker = tickerOf(asset);
    if (ticker && !firstByTicker.has(ticker)) firstByTicker.set(ticker, asset);
  }
  const groups = new Map<string, AssetValuation[]>();
  for (const asset of assets) {
    const named = firstByTicker.get(tickerOf(asset)) ?? asset;
    const maturity = asset.type === "bond" ? asset.maturityDate ?? "" : "";
    const key = [named.type, asset.market, asset.currency, normalizeAssetName(companyName(named)), maturity].join(":");
    groups.set(key, [...(groups.get(key) ?? []), asset]);
  }
  return [...groups.values()].map((positions) => {
    const name = assetTickers(positions).length > 1 ? companyName(positions[0]) : positions[0].name;
    return { ...aggregateAssetGroup(positions), name, positions };
  });
}

export type AssetDetailItem = {
  key: string;
  name: string;
  tickers: string[];
  accounts: Array<{ id: string; name: string }>;
  costKrw: number;
  valueKrw: number;
  gainKrw: number;
  gainRate: number | null;
  groupShare: number | null;
  totalShare: number | null;
  currencyBreakdown: OverviewCurrencyBreakdown;
};

/** One item per company, or per position when the accounts are kept apart. */
export function assetDetailItems(assets: AssetValuation[], groupValueKrw: number, totalValueKrw: number, isMerged = true) {
  const rows = isMerged ? companyRows(assets) : aggregateAssetRows(assets).map((asset) => ({ ...asset, positions: assets.filter((lot) => asset.lotIds!.includes(lot.id)) }));
  return rows
    .map((asset) => {
      const group = asset.positions;
      const currencyBreakdown = buildOverviewCurrencyBreakdown(group, asset.valueKrw, asset.costKrw);
      return {
        key: asset.id,
        name: asset.name,
        tickers: assetTickers(group),
        accounts: [...new Map(group.map((lot) => [lot.accountId, lot.accountName]))].map(([id, name]) => ({ id, name })),
        costKrw: asset.costKrw,
        valueKrw: asset.valueKrw,
        gainKrw: asset.gainKrw,
        gainRate: asset.gainRate,
        groupShare: groupValueKrw > 0 ? roundNumber((asset.valueKrw / groupValueKrw) * 100, 1) : null,
        totalShare: totalValueKrw > 0 ? roundNumber((asset.valueKrw / totalValueKrw) * 100, 1) : null,
        currencyBreakdown
      };
    })
    .sort((a, b) => b.valueKrw - a.valueKrw);
}

export function assetTickers(assets: AssetValuation[]) {
  return [...new Set(assets.map(tickerOf).filter(Boolean))];
}

function tickerOf(asset: AssetValuation) {
  return asset.ticker?.trim().toUpperCase() ?? "";
}

/** "알파벳 A" and "알파벳 C" are two classes of one US company. Elsewhere a last letter can tell funds apart. */
function companyName(asset: AssetValuation) {
  return asset.market === "us" && asset.ticker ? asset.name.trim().replace(/\s+(class\s+)?[A-C]$/i, "") : asset.name;
}

function assetAggregationIdentity(asset: AssetValuation) {
  const maturityPart = asset.type === "bond" && asset.maturityDate ? `:maturity:${asset.maturityDate}` : "";
  const identity = asset.ticker?.trim()
    ? `ticker:${asset.market}:${asset.ticker.trim().toUpperCase()}${maturityPart}`
    : `name:${asset.type}:${asset.market}:${asset.currency}:${normalizeAssetName(asset.name)}${maturityPart}`;

  return identity;
}

export function normalizeAssetName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ko-KR");
}

function sumNullable(values: Array<number | null>) {
  const numbers = values.filter((value): value is number => value !== null);
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) : null;
}

function latestNonNull(values: Array<string | null>) {
  return values.filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
}

function aggregatePriceSource(group: Array<Pick<AssetValuation, "priceSource">>): PriceSource {
  if (group.some((asset) => asset.priceSource === "yahoo")) return "yahoo";
  if (group.some((asset) => asset.priceSource === "stooq")) return "stooq";
  return "manual";
}

export function priceSourceLabel(source: PriceSource) {
  return priceSourceLabels[source];
}

export function roundNumber(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatAssetPurchaseDates(asset: AssetValuation) {
  const first = formatDisplayDate(asset.firstValuationDate ?? asset.valuationDate);
  const latest = formatDisplayDate(asset.latestValuationDate ?? asset.valuationDate);
  return first === latest ? first : `${first} ~ ${latest}`;
}

export function formatNativeAmount(value: number, currency: string) {
  if (currency === "USD") {
    return formatUsd(value);
  }

  if (currency === "KRW") {
    return formatKrw(value);
  }

  return `${value.toLocaleString("ko-KR", { maximumFractionDigits: 4 })} ${currency}`;
}

export function assetDisplayValue(asset: AssetValuation, showKrwForUsd: boolean) {
  if (asset.currency !== "USD" || showKrwForUsd) {
    return {
      value: formatKrw(asset.valueKrw),
      gain: formatSignedKrw(asset.gainKrw),
      gainValue: asset.gainKrw,
      gainRate: asset.gainRate
    };
  }

  const value = estimateAssetNativeValue(asset);
  const cost = estimateAssetNativeCost(asset);
  const gain = value - cost;

  return {
    value: formatUsd(value),
    gain: formatSignedUsd(gain),
    gainValue: gain,
    gainRate: cost > 0 ? Math.round((gain / cost) * 1000) / 10 : null
  };
}

function estimateAssetNativeValue(asset: AssetValuation) {
  if (asset.quantity !== null) {
    if (asset.currentValue !== null) return asset.currentValue * asset.quantity;
    if (asset.averageCost !== null) return asset.averageCost * asset.quantity;
  }

  return asset.currentValue ?? 0;
}

function estimateAssetNativeCost(asset: AssetValuation) {
  if (asset.quantity !== null && asset.averageCost !== null) {
    return asset.quantity * asset.averageCost;
  }

  return estimateAssetNativeValue(asset);
}

export function estimateMaturityGain(form: AssetForm) {
  const maturityAmount = toNumberOrNull(form.maturityAmount) ?? 0;
  const maturityCurrency = form.maturityCurrency || form.currency;
  const maturityFxRate = maturityCurrency === "KRW" ? 1 : Number(form.maturityFxRateToKrw || form.fxRateToKrw || 1);
  const quantity = toNumberOrNull(form.quantity) ?? 0;
  const averageCost = toNumberOrNull(form.averageCost) ?? 0;
  const purchaseFxRate = form.currency === "KRW" ? 1 : Number(form.purchaseFxRateToKrw || 1);
  const costKrw =
    quantity > 0 && averageCost > 0
      ? quantity * averageCost * purchaseFxRate
      : (toNumberOrNull(form.currentValue) ?? 0) * purchaseFxRate;
  return Math.round(maturityAmount * maturityFxRate - costKrw);
}

export function formatBondMaturityMeta(asset: AssetValuation) {
  const amount = formatNativeAmount(asset.maturityAmount ?? 0, asset.maturityCurrency ?? asset.currency);
  const gain = formatSignedKrw(estimateAssetMaturityGain(asset));
  const days = daysUntil(asset.maturityDate);
  const dayText = days === null ? "" : days < 0 ? " · 만기 도래" : ` · D-${days}`;
  const status = asset.maturedAt ? " · 만기 상환 완료" : "";
  return `${formatDisplayDate(asset.maturityDate!)} · 상환 ${amount} · 확정손익 ${gain}${dayText}${status}`;
}

function estimateAssetMaturityGain(asset: AssetValuation) {
  const amount = asset.maturityAmount ?? 0;
  const fxRate = asset.maturityCurrency === "KRW" ? 1 : asset.maturityFxRateToKrw ?? asset.fxRateToKrw;
  return Math.round(amount * fxRate - asset.costKrw);
}
