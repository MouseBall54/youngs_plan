import type {
  AssetPriceHistory,
  AssetQuantityHistory,
  AssetValueHistory,
  CashValueHistory,
  AssetWithAccount,
  AssetValuation,
  BreakdownItem,
  DayChange,
  FxRateHistory,
  HistoryPoint,
  HoldingHistories,
  HoldingHistory
} from "./types.js";

export type HistoricalValuationData = {
  prices?: AssetPriceHistory[];
  fxRates?: FxRateHistory[];
  quantities?: AssetQuantityHistory[];
  cashValues?: CashValueHistory[];
  /** Values entered by hand for assets without a market price. */
  manualValues?: AssetValueHistory[];
  /** From this date on, assets are valued with their own current price, quantity and cash balance. */
  currentFrom?: string;
};

export function estimateAssetValueKrw(
  asset: Pick<AssetWithAccount, "type" | "currentValue" | "quantity" | "averageCost" | "fxRateToKrw">
): number {
  const baseValue = estimateBaseValue(asset);

  return roundKrw(baseValue * asset.fxRateToKrw);
}

export function estimateAssetCostKrw(
  asset: Pick<AssetWithAccount, "type" | "currentValue" | "quantity" | "averageCost" | "purchaseFxRateToKrw">
): number {
  if (asset.quantity !== null && asset.averageCost !== null) {
    return roundKrw(asset.quantity * asset.averageCost * asset.purchaseFxRateToKrw);
  }

  if (asset.type === "cash" || asset.type === "real_estate" || asset.type === "savings" || asset.type === "bond" || asset.type === "dividend") {
    return roundKrw((asset.currentValue ?? 0) * asset.purchaseFxRateToKrw);
  }

  return 0;
}

export function effectiveLiquidFrom(
  asset: Pick<AssetWithAccount, "liquidFrom" | "accountLiquidityRestricted" | "accountLiquidityUnlockDate">
): string {
  if (!asset.accountLiquidityRestricted || !asset.accountLiquidityUnlockDate) return asset.liquidFrom;
  return maxDate([asset.liquidFrom, asset.accountLiquidityUnlockDate]);
}

export function liquidityBlockReason(
  asset: Pick<AssetWithAccount, "liquidFrom" | "accountLiquidityRestricted" | "accountLiquidityUnlockDate">,
  targetDate: string
): "liquid" | "asset" | "account" {
  const effectiveDate = effectiveLiquidFrom(asset);
  if (effectiveDate <= targetDate) return "liquid";
  if (asset.accountLiquidityRestricted && asset.accountLiquidityUnlockDate && asset.accountLiquidityUnlockDate >= asset.liquidFrom) {
    return "account";
  }
  return "asset";
}

export function isLiquidBy(
  asset: Pick<AssetWithAccount, "liquidFrom" | "accountLiquidityRestricted" | "accountLiquidityUnlockDate">,
  targetDate: string
): boolean {
  return effectiveLiquidFrom(asset) <= targetDate;
}

export function valueAssetsForDate(
  assets: AssetWithAccount[],
  targetDate: string,
  historicalData: HistoricalValuationData = {}
): AssetValuation[] {
  const { prices, fxRates, quantities, cashValues, manualValues } = historicalLookups(historicalData);
  const usesCurrentValues = historicalData.currentFrom !== undefined && targetDate >= historicalData.currentFrom;

  return assets.map((asset) => {
    const historicalFxRate =
      asset.currency.toUpperCase() === "USD" || asset.market === "us"
        ? latestOnOrBefore(fxRates.get("USD:KRW") ?? [], targetDate)?.rate ?? asset.fxRateToKrw
        : asset.fxRateToKrw;
    const historicalPrice =
      asset.ticker && !usesCurrentValues
        ? latestOnOrBefore(prices.get(`${asset.market}:${asset.ticker.toUpperCase()}`) ?? [], targetDate)?.closePrice
        : undefined;
    const historicalQuantity = usesCurrentValues
      ? undefined
      : latestOnOrBefore(quantities.get(asset.id) ?? [], targetDate)?.quantity;
    const historicalCash = usesCurrentValues ? undefined : latestOnOrBefore(cashValues.get(asset.id) ?? [], targetDate)?.value;
    const ownValues = usesCurrentValues ? [] : manualValues.get(asset.id) ?? [];
    const historicalValue = (latestOnOrBefore(ownValues, targetDate) ?? ownValues[0])?.value;
    const valuedAsset = {
      ...asset,
      quantity: historicalQuantity ?? asset.quantity,
      currentValue: historicalPrice ?? historicalCash ?? historicalValue ?? asset.currentValue,
      fxRateToKrw: historicalFxRate
    };
    const isHeldByDate = targetDate >= asset.valuationDate;
    const valueKrw = isHeldByDate ? estimateAssetValueKrw(valuedAsset) : 0;
    const costKrw = isHeldByDate ? estimateAssetCostKrw(valuedAsset) : 0;
    const gainKrw = roundKrw(valueKrw - costKrw);
    const assetEffectiveLiquidFrom = effectiveLiquidFrom(asset);

    return {
      ...valuedAsset,
      valueKrw,
      costKrw,
      gainKrw,
      gainRate: costKrw > 0 ? roundRate((gainKrw / costKrw) * 100) : null,
      isLiquidByDate: assetEffectiveLiquidFrom <= targetDate,
      effectiveLiquidFrom: assetEffectiveLiquidFrom,
      liquidityBlockReason: liquidityBlockReason(asset, targetDate)
    };
  });
}

function isHeldOn(asset: AssetValuation, targetDate: string): boolean {
  if (asset.valuationDate > targetDate) return false;
  return asset.quantity !== null ? asset.quantity > 0 : (asset.currentValue ?? 0) > 0;
}

export function summarizeByDate(
  assets: AssetWithAccount[],
  targetDate: string,
  income: { realizedGainKrw?: number; dividendIncomeKrw?: number } = {},
  historicalData: HistoricalValuationData = {}
) {
  const valued = valueAssetsForDate(assets, targetDate, historicalData).filter((asset) => isHeldOn(asset, targetDate));
  const liquidAssets = valued.filter((asset) => asset.isLiquidByDate);
  const totalValueKrw = roundKrw(valued.reduce((sum, asset) => sum + asset.valueKrw, 0));
  const totalCostKrw = roundKrw(valued.reduce((sum, asset) => sum + asset.costKrw, 0));
  const unrealizedGainKrw = roundKrw(totalValueKrw - totalCostKrw);
  const realizedGainKrw = roundKrw(income.realizedGainKrw ?? 0);
  const dividendIncomeKrw = roundKrw(income.dividendIncomeKrw ?? 0);
  const totalGainKrw = roundKrw(unrealizedGainKrw + realizedGainKrw + dividendIncomeKrw);
  const liquidValueKrw = roundKrw(liquidAssets.reduce((sum, asset) => sum + asset.valueKrw, 0));
  const accountLockedValueKrw = roundKrw(
    valued.reduce((sum, asset) => sum + (asset.liquidityBlockReason === "account" ? asset.valueKrw : 0), 0)
  );
  const assetLockedValueKrw = roundKrw(
    valued.reduce((sum, asset) => sum + (asset.liquidityBlockReason === "asset" ? asset.valueKrw : 0), 0)
  );

  return {
    date: targetDate,
    totalValueKrw,
    totalCostKrw,
    totalGainKrw,
    totalGainRate: totalCostKrw > 0 ? roundRate((unrealizedGainKrw / totalCostKrw) * 100) : null,
    unrealizedGainKrw,
    realizedGainKrw,
    dividendIncomeKrw,
    totalIncomeKrw: totalGainKrw,
    liquidValueKrw,
    lockedValueKrw: roundKrw(totalValueKrw - liquidValueKrw),
    accountLockedValueKrw,
    assetLockedValueKrw,
    liquidRatio: totalValueKrw > 0 ? roundRate((liquidValueKrw / totalValueKrw) * 100) : 0,
    byType: groupSum(valued, (asset) => asset.type),
    byAccount: groupSum(valued, (asset) => asset.accountName),
    liquidByType: groupSum(liquidAssets, (asset) => asset.type),
    liquidByAccount: groupSum(liquidAssets, (asset) => asset.accountName),
    byTypeDetails: groupBreakdown(valued, (asset) => asset.type, (asset) => asset.type, totalValueKrw),
    byAccountDetails: groupBreakdown(valued, (asset) => asset.accountName, (asset) => asset.accountName, totalValueKrw),
    assets: valued
  };
}

/** What the assets held on a date gained since the trading day before, split into price and exchange rate. */
export function dayChange(valued: AssetValuation[], targetDate: string, historicalData: HistoricalValuationData): DayChange | null {
  const { prices, fxRates } = historicalLookups(historicalData);
  const key = (asset: AssetValuation) => `${asset.market}:${asset.ticker!.toUpperCase()}`;
  const sessions = new Map(
    valued
      .filter((asset) => asset.ticker)
      .map((asset) => {
        const rows = prices.get(key(asset)) ?? [];
        const latest = latestOnOrBefore(rows, targetDate);
        return [key(asset), { latest, previous: latest && rows[rows.indexOf(latest) - 1] }] as const;
      })
  );
  const latestDates = [...sessions.values()].flatMap(({ latest }) => (latest ? [latest.priceDate] : []));
  if (latestDates.length === 0) return null;

  // Markets close on different days. One that has not traded for days would repeat an old move, so it counts as unchanged.
  const staleBefore = shiftDays(maxDate(latestDates), -4);
  for (const [ticker, { latest, previous }] of sessions) {
    if (!latest || !previous || latest.priceDate < staleBefore) sessions.delete(ticker);
  }
  if (sessions.size === 0) return null;

  const since = maxDate([...sessions.values()].map(({ previous }) => previous!.priceDate));
  const previousUsdRate = latestOnOrBefore(fxRates.get("USD:KRW") ?? [], since)?.rate;
  const movers = new Map<string, { name: string; changeKrw: number; baseKrw: number }>();
  let fxKrw = 0;

  for (const asset of valued) {
    const fxRate = asset.fxRateToKrw;
    const usesUsd = asset.currency.toUpperCase() === "USD" || asset.market === "us";
    const previous = asset.ticker ? sessions.get(key(asset))?.previous : undefined;
    const value = estimateBaseValue(asset);
    let baseValue = value;

    if (previous && asset.quantity !== null) {
      // Bought since then: only the move after the purchase is a gain.
      const basePrice = asset.valuationDate > previous.priceDate ? asset.averageCost ?? previous.closePrice : previous.closePrice;
      baseValue = basePrice * asset.quantity;
      const mover = movers.get(key(asset)) ?? { name: asset.name, changeKrw: 0, baseKrw: 0 };
      mover.changeKrw += (value - baseValue) * fxRate;
      mover.baseKrw += baseValue * fxRate;
      movers.set(key(asset), mover);
    }
    if (usesUsd) {
      const baseRate = asset.valuationDate > since ? asset.purchaseFxRateToKrw : previousUsdRate ?? fxRate;
      fxKrw += baseValue * (fxRate - baseRate);
    }
  }

  return {
    since,
    priceKrw: roundKrw([...movers.values()].reduce((sum, mover) => sum + mover.changeKrw, 0)),
    fxKrw: roundKrw(fxKrw),
    movers: [...movers.entries()]
      .map(([ticker, mover]) => ({
        key: ticker,
        name: mover.name,
        changeKrw: roundKrw(mover.changeKrw),
        rate: mover.baseKrw > 0 ? roundRate((mover.changeKrw / mover.baseKrw) * 100) : 0
      }))
      .filter((mover) => mover.changeKrw !== 0)
      .sort((a, b) => Math.abs(b.changeKrw) - Math.abs(a.changeKrw))
  };
}

export function buildProjectionHistory(
  assets: AssetWithAccount[],
  endDate: string,
  days: number,
  incomesByDate: Record<string, { realizedGainKrw: number; dividendIncomeKrw: number }> = {},
  initialIncome: { realizedGainKrw?: number; dividendIncomeKrw?: number } = {},
  historicalData: HistoricalValuationData = {}
): HistoryPoint[] {
  let realizedGainKrw = initialIncome.realizedGainKrw ?? 0;
  let dividendIncomeKrw = initialIncome.dividendIncomeKrw ?? 0;
  let fxGainKrw = 0;
  let heldUsd: Array<{ value: number; fxRate: number }> = [];
  return eachDate(endDate, days).map((date) => {
    realizedGainKrw += incomesByDate[date]?.realizedGainKrw ?? 0;
    dividendIncomeKrw += incomesByDate[date]?.dividendIncomeKrw ?? 0;
    const summary = summarizeByDate(assets, date, { realizedGainKrw, dividendIncomeKrw }, historicalData);
    const usdRate = latestOnOrBefore(historicalLookups(historicalData).fxRates.get("USD:KRW") ?? [], date)?.rate;
    // What the dollars held the day before gained from the rate alone, whatever happened to them today.
    if (usdRate !== undefined) fxGainKrw += heldUsd.reduce((sum, asset) => sum + asset.value * (usdRate - asset.fxRate), 0);
    heldUsd = summary.assets
      .filter((asset) => asset.currency.toUpperCase() === "USD" || asset.market === "us")
      .map((asset) => ({ value: estimateBaseValue(asset), fxRate: asset.fxRateToKrw }));
    return {
      date,
      totalValueKrw: summary.totalValueKrw,
      liquidValueKrw: summary.liquidValueKrw,
      lockedValueKrw: summary.lockedValueKrw,
      totalCostKrw: summary.totalCostKrw,
      gainKrw: summary.totalGainKrw,
      gainRate: summary.totalGainRate,
      realizedGainKrw: summary.realizedGainKrw,
      dividendIncomeKrw: summary.dividendIncomeKrw,
      totalIncomeKrw: summary.totalIncomeKrw,
      fxGainKrw: roundKrw(fxGainKrw),
      byType: summary.byType
    };
  });
}

/** Value and cost of every stock and bond by day, lots of one stock in one account together. */
export function buildHoldingHistories(assets: AssetWithAccount[], endDate: string, days: number, historicalData: HistoricalValuationData = {}): HoldingHistories {
  const traded = assets.filter((asset) => asset.type === "stock" || asset.type === "dividend" || asset.type === "bond");
  const dates = eachDate(endDate, days);
  const holdings = new Map<string, HoldingHistory>();
  const zeros = () => dates.map(() => 0);
  dates.forEach((date, index) => {
    for (const asset of valueAssetsForDate(traded, date, historicalData)) {
      if (!isHeldOn(asset, date)) continue;
      const ticker = asset.ticker?.trim().toUpperCase() || null;
      const key = [asset.accountId, asset.currency, ticker ?? `${asset.type}:${asset.name}`].join(":");
      const holding = holdings.get(key) ?? {
        accountId: asset.accountId, type: asset.type, name: asset.name, ticker, currency: asset.currency,
        valuesKrw: zeros(), costsKrw: zeros(), values: zeros(), costs: zeros()
      };
      const value = estimateBaseValue(asset);
      holding.valuesKrw[index] += asset.valueKrw;
      holding.costsKrw[index] += asset.costKrw;
      holding.values[index] += value;
      holding.costs[index] += asset.quantity !== null && asset.averageCost !== null ? asset.quantity * asset.averageCost : value;
      holdings.set(key, holding);
    }
  });
  return { dates, holdings: [...holdings.values()] };
}

function estimateBaseValue(asset: Pick<AssetWithAccount, "type" | "currentValue" | "quantity" | "averageCost">): number {
  if (asset.currentValue !== null && asset.quantity !== null) {
    return asset.currentValue * asset.quantity;
  }

  if (asset.quantity !== null && asset.averageCost !== null) {
    return asset.quantity * asset.averageCost;
  }

  return asset.currentValue ?? 0;
}

function groupBreakdown(
  items: AssetValuation[],
  keyFn: (item: AssetValuation) => string,
  labelFn: (item: AssetValuation) => string,
  totalValueKrw: number
): BreakdownItem[] {
  const groups = items.reduce<Record<string, BreakdownItem>>((acc, item) => {
    const key = keyFn(item);
    const current = acc[key] ?? {
      key,
      label: labelFn(item),
      valueKrw: 0,
      costKrw: 0,
      gainKrw: 0,
      gainRate: null,
      share: 0,
      liquidValueKrw: 0
    };

    current.valueKrw = roundKrw(current.valueKrw + item.valueKrw);
    current.costKrw = roundKrw(current.costKrw + item.costKrw);
    current.gainKrw = roundKrw(current.gainKrw + item.gainKrw);
    current.liquidValueKrw = roundKrw(current.liquidValueKrw + (item.isLiquidByDate ? item.valueKrw : 0));
    acc[key] = current;
    return acc;
  }, {});

  return Object.values(groups)
    .map((item) => ({
      ...item,
      gainRate: item.costKrw > 0 ? roundRate((item.gainKrw / item.costKrw) * 100) : null,
      share: totalValueKrw > 0 ? roundRate((item.valueKrw / totalValueKrw) * 100) : 0
    }))
    .sort((a, b) => b.valueKrw - a.valueKrw);
}

function groupSum<T>(items: T[], keyFn: (item: T) => string): Record<string, number> {
  return items.reduce<Record<string, number>>((groups, item) => {
    const key = keyFn(item);
    const value = (item as T & { valueKrw: number }).valueKrw;
    groups[key] = roundKrw((groups[key] ?? 0) + value);
    return groups;
  }, {});
}

type DatedRow = { priceDate?: string; rateDate?: string; date?: string };

// Projections value the same history for every day of a chart, so index it once per data set.
const lookupCache = new WeakMap<HistoricalValuationData, ReturnType<typeof buildLookups>>();

function historicalLookups(data: HistoricalValuationData) {
  const cached = lookupCache.get(data);
  if (cached) return cached;
  const lookups = buildLookups(data);
  lookupCache.set(data, lookups);
  return lookups;
}

function buildLookups(data: HistoricalValuationData) {
  return {
    prices: groupByKeySorted(data.prices ?? [], (item) => `${item.market}:${item.ticker.toUpperCase()}`),
    fxRates: groupByKeySorted(
      data.fxRates ?? [],
      (item) => `${item.baseCurrency.toUpperCase()}:${item.quoteCurrency.toUpperCase()}`
    ),
    quantities: groupByKeySorted(data.quantities ?? [], (item) => item.assetId),
    cashValues: groupByKeySorted(data.cashValues ?? [], (item) => item.assetId),
    manualValues: groupByKeySorted(data.manualValues ?? [], (item) => item.assetId)
  };
}

function groupByKeySorted<T extends DatedRow>(rows: T[], keyFn: (item: T) => string): Map<string, T[]> {
  const byKey = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFn(row);
    const group = byKey.get(key);
    if (group) group.push(row);
    else byKey.set(key, [row]);
  }
  for (const group of byKey.values()) {
    group.sort((a, b) => rowDate(a).localeCompare(rowDate(b)));
  }
  return byKey;
}

function latestOnOrBefore<T extends DatedRow>(rows: T[], targetDate: string): T | undefined {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (rowDate(rows[middle]) <= targetDate) low = middle + 1;
    else high = middle;
  }
  return rows[low - 1];
}

function rowDate(row: { priceDate?: string; rateDate?: string; date?: string }) {
  return row.priceDate ?? row.rateDate ?? row.date ?? "";
}

function maxDate(dates: string[]) {
  return dates.reduce((max, date) => (date > max ? date : max));
}

function shiftDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function roundKrw(value: number): number {
  return Math.round(value);
}

function roundRate(value: number): number {
  return Math.round(value * 10) / 10;
}

function eachDate(endDate: string, days: number): string[] {
  const end = new Date(`${endDate}T00:00:00.000Z`);
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (days - 1 - index));
    return date.toISOString().slice(0, 10);
  });
}
