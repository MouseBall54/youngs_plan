import type { AssetMarket, AssetType } from "./types";

type AssetIdentityInput = {
  id: string;
  accountId: string;
  accountName: string;
  type: AssetType;
  name: string;
  market: AssetMarket;
  ticker: string | null;
  currency: string;
  maturityDate: string | null;
};

export type UnrealizedGainAssetInput = AssetIdentityInput & {
  id: string;
  costKrw: number;
  gainKrw: number;
};

export type DividendTransactionInput = {
  id: string;
  assetId: string | null;
  positionKey: string | null;
  accountId: string;
  accountName: string;
  transactionDate: string;
  dividendIncomeKrw: number;
  currency: string;
  fxRateToKrw: number;
  assetName: string | null;
  ticker: string | null;
};

export type RealizedGainTransactionInput = {
  id: string;
  transactionType?: string;
  accountName: string;
  transactionDate: string;
  quantity: number | null;
  price: number | null;
  amount: number | null;
  fee?: number;
  currency: string;
  fxRateToKrw: number;
  realizedGainKrw: number;
  assetName: string | null;
  ticker: string | null;
  lots?: RealizedGainLotInput[];
};

export type RealizedGainLotInput = {
  quantity: number;
  averageCost: number | null;
  purchaseFxRateToKrw: number;
  realizedGainKrw: number;
};

export type GroupedUnrealizedGainRow<T = UnrealizedGainAssetInput> = {
  key: string;
  label: string;
  accountName: string;
  type: AssetType;
  ticker: string | null;
  amountKrw: number;
  costKrw: number;
  gainRate: number | null;
  count: number;
  assets: T[];
};

export type GroupedDividendIncomeRow = {
  key: string;
  label: string;
  accountName: string;
  ticker: string | null;
  amountKrw: number;
  /** Dollars received, when paid in dollars. */
  amountUsd: number | null;
  count: number;
  firstDate: string;
  lastDate: string;
};

export type RealizedGainDetailRow = {
  id: string;
  /** Exchange gain on foreign cash spent in a buy, not a sale. */
  isCashExchange: boolean;
  label: string;
  accountName: string;
  ticker: string | null;
  transactionDate: string;
  currency: string;
  quantity: number | null;
  buyUnitCostNative: number | null;
  sellUnitPriceNative: number | null;
  buyUnitCostKrw: number | null;
  sellUnitPriceKrw: number | null;
  buyTotalNative: number;
  sellTotalNative: number;
  buyTotalKrw: number;
  sellTotalKrw: number;
  gainNative: number;
  gainKrw: number;
  priceGainKrw: number;
  exchangeGainKrw: number;
  averageBuyFxRateToKrw: number | null;
  sellFxRateToKrw: number;
  gainRate: number | null;
  nativeGainRate: number | null;
  exchangeBreakdownAvailable: boolean;
};

export function groupedUnrealizedGainRows<T extends UnrealizedGainAssetInput>(assets: T[]): GroupedUnrealizedGainRow<T>[] {
  const grouped = assets.reduce<Map<string, GroupedUnrealizedGainRow<T>>>((acc, asset) => {
    const key = assetMetricGroupKey(asset);
    const existing =
      acc.get(key) ??
      {
        key,
        label: asset.name,
        accountName: asset.accountName,
        type: asset.type,
        ticker: asset.ticker,
        amountKrw: 0,
        costKrw: 0,
        gainRate: null,
        count: 0,
        assets: []
      };

    existing.amountKrw += asset.gainKrw;
    existing.costKrw += asset.costKrw;
    existing.assets.push(asset);
    existing.count += 1;
    existing.gainRate = existing.costKrw > 0 ? roundRate((existing.amountKrw / existing.costKrw) * 100) : null;
    acc.set(key, existing);
    return acc;
  }, new Map());

  return Array.from(grouped.values())
    .filter((row) => row.amountKrw !== 0)
    .sort((a, b) => Math.abs(b.amountKrw) - Math.abs(a.amountKrw));
}

export function realizedGainDetailRows(transactions: RealizedGainTransactionInput[]): RealizedGainDetailRow[] {
  return [...transactions]
    .filter((transaction) => transaction.realizedGainKrw !== 0)
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || Math.abs(b.realizedGainKrw) - Math.abs(a.realizedGainKrw))
    .map(realizedGainDetailRow);
}

export function realizedGainDetailRow(transaction: RealizedGainTransactionInput): RealizedGainDetailRow {
  const currency = transaction.currency.toUpperCase();
  const isCashExchange = transaction.transactionType === "buy" || transaction.transactionType === "deposit";
  const fee = transaction.fee ?? 0;
  const quantity = !isCashExchange && transaction.quantity !== null && transaction.quantity > 0 ? transaction.quantity : null;
  const sellTotalNative = Math.abs(nativeTransactionAmount(transaction)) - (isCashExchange ? 0 : fee);
  const sellTotalKrw = roundKrw(sellTotalNative * transaction.fxRateToKrw);
  const gainKrw = roundKrw(transaction.realizedGainKrw);
  const lotTotals = realizedGainLotTotals(transaction);
  const buyTotalKrw = lotTotals.hasCost ? roundKrw(lotTotals.buyTotalKrw) : roundKrw(sellTotalKrw - gainKrw);
  const buyTotalNative = isCashExchange
    ? sellTotalNative + fee
    : lotTotals.hasCost
    ? lotTotals.buyTotalNative
    : currency === "KRW"
      ? buyTotalKrw
      : buyTotalKrw / transaction.fxRateToKrw;
  const gainNative = sellTotalNative - buyTotalNative;
  const isForeignCurrency = currency !== "KRW";
  const priceGainKrw = isForeignCurrency ? roundKrw(gainNative * transaction.fxRateToKrw) : gainKrw;
  const exchangeBreakdownAvailable = isForeignCurrency && (lotTotals.hasCost || isCashExchange);
  const exchangeGainKrw = exchangeBreakdownAvailable ? roundKrw(gainKrw - priceGainKrw) : 0;

  return {
    id: transaction.id,
    isCashExchange,
    label: transaction.assetName ?? "자산",
    accountName: transaction.accountName,
    ticker: transaction.ticker,
    transactionDate: transaction.transactionDate,
    currency,
    quantity,
    buyUnitCostNative: quantity !== null ? buyTotalNative / quantity : null,
    sellUnitPriceNative: quantity !== null ? sellTotalNative / quantity : null,
    buyUnitCostKrw: quantity !== null ? buyTotalKrw / quantity : null,
    sellUnitPriceKrw: quantity !== null ? sellTotalKrw / quantity : null,
    buyTotalNative,
    sellTotalNative,
    buyTotalKrw,
    sellTotalKrw,
    gainNative,
    gainKrw,
    priceGainKrw,
    exchangeGainKrw,
    averageBuyFxRateToKrw: buyTotalNative > 0 ? buyTotalKrw / buyTotalNative : null,
    sellFxRateToKrw: transaction.fxRateToKrw,
    gainRate: buyTotalKrw > 0 ? roundRate((gainKrw / buyTotalKrw) * 100) : null,
    nativeGainRate: buyTotalNative > 0 ? roundRate((gainNative / buyTotalNative) * 100) : null,
    exchangeBreakdownAvailable
  };
}

export function groupedDividendIncomeRows(
  transactions: DividendTransactionInput[],
  assets: AssetIdentityInput[]
): GroupedDividendIncomeRow[] {
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const grouped = transactions.reduce<Map<string, GroupedDividendIncomeRow>>((acc, transaction) => {
    const linkedAsset = transaction.assetId ? assetById.get(transaction.assetId) ?? null : null;
    const key = dividendMetricGroupKey(transaction, linkedAsset);
    const existing =
      acc.get(key) ??
      {
        key,
        label: linkedAsset?.name ?? transaction.assetName ?? "자산",
        accountName: transaction.accountName,
        ticker: transaction.ticker,
        amountKrw: 0,
        amountUsd: transaction.currency.toUpperCase() === "USD" ? 0 : null,
        count: 0,
        firstDate: transaction.transactionDate,
        lastDate: transaction.transactionDate
      };

    existing.amountKrw += transaction.dividendIncomeKrw;
    if (existing.amountUsd !== null) existing.amountUsd += transaction.dividendIncomeKrw / transaction.fxRateToKrw;
    existing.count += 1;
    if (transaction.transactionDate < existing.firstDate) existing.firstDate = transaction.transactionDate;
    if (transaction.transactionDate > existing.lastDate) existing.lastDate = transaction.transactionDate;
    acc.set(key, existing);
    return acc;
  }, new Map());

  return Array.from(grouped.values())
    .filter((row) => row.amountKrw !== 0)
    .sort((a, b) => Math.abs(b.amountKrw) - Math.abs(a.amountKrw));
}

function dividendMetricGroupKey(transaction: DividendTransactionInput, linkedAsset: AssetIdentityInput | null) {
  if (linkedAsset) return assetMetricGroupKey(linkedAsset);
  if (transaction.positionKey) {
    return transaction.positionKey.startsWith(`${transaction.accountId}:`)
      ? transaction.positionKey
      : `${transaction.accountId}:${transaction.positionKey}`;
  }

  const ticker = transaction.ticker?.trim().toUpperCase();
  const fallbackIdentity = ticker ? `ticker:${ticker}` : `name:${normalizeMetricAssetName(transaction.assetName ?? "자산")}`;
  return `${transaction.accountId}:fallback:${fallbackIdentity}`;
}

function assetMetricGroupKey(asset: AssetIdentityInput) {
  return `${asset.accountId}:${assetMetricIdentity(asset)}`;
}

function assetMetricIdentity(asset: AssetIdentityInput) {
  const maturityPart = asset.type === "bond" && asset.maturityDate ? `:maturity:${asset.maturityDate}` : "";
  if (asset.ticker?.trim()) {
    return `ticker:${asset.market}:${asset.ticker.trim().toUpperCase()}${maturityPart}`;
  }

  return `name:${asset.type}:${asset.market}:${asset.currency}:${normalizeMetricAssetName(asset.name)}${maturityPart}`;
}

function normalizeMetricAssetName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ko-KR");
}

function nativeTransactionAmount(transaction: RealizedGainTransactionInput) {
  if (transaction.amount !== null && transaction.amount !== undefined) return transaction.amount;
  if (transaction.quantity !== null && transaction.price !== null) return transaction.quantity * transaction.price;
  return 0;
}

function realizedGainLotTotals(transaction: RealizedGainTransactionInput) {
  return (transaction.lots ?? []).reduce(
    (totals, lot) => {
      if (lot.averageCost === null || lot.quantity <= 0) return totals;

      totals.hasCost = true;
      totals.buyTotalNative += lot.quantity * lot.averageCost;
      totals.buyTotalKrw += lot.quantity * lot.averageCost * lot.purchaseFxRateToKrw;
      return totals;
    },
    { hasCost: false, buyTotalNative: 0, buyTotalKrw: 0 }
  );
}

function roundKrw(value: number) {
  return Math.round(value);
}

function roundRate(value: number) {
  return Math.round(value * 10) / 10;
}
