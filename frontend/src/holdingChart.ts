import { normalizeAssetName } from "./assetRows";
import { isSale } from "./stockTrades";
import type { AssetTransaction, AssetType, HoldingHistories, HoldingHistory } from "./types";

export type HoldingPoint = { date: string; value: number; cost: number };
export type TradeKind = "buy" | "sell" | "dividend";
export type DayMarker = { index: number; kind: TradeKind; trades: AssetTransaction[] };

const stockKey = (ticker: string | null, type: AssetType | null, name: string | null) => ticker?.trim().toUpperCase() || `${type}:${normalizeAssetName(name ?? "")}`;
export const holdingKey = (holding: HoldingHistory) => stockKey(holding.ticker, holding.type, holding.name);
export const tradeKey = (trade: AssetTransaction) => stockKey(trade.ticker, trade.assetType, trade.assetName);

/** One entry per stock across accounts, the largest first; those sold off come last. */
export function holdingOptions(holdings: HoldingHistory[]) {
  const options = new Map<string, { key: string; name: string; valueKrw: number }>();
  for (const holding of holdings) {
    const key = holdingKey(holding);
    const option = options.get(key) ?? { key, name: holding.name, valueKrw: 0 };
    option.valueKrw += holding.valuesKrw.at(-1) ?? 0;
    options.set(key, option);
  }
  return [...options.values()].sort((a, b) => b.valueKrw - a.valueKrw || a.name.localeCompare(b.name, "ko-KR"));
}

/** The holdings added up by day, from the first day anything was held until the day after the last. */
export function holdingPoints(dates: string[], holdings: HoldingHistory[], isNative: boolean): HoldingPoint[] {
  const points = dates.map((date, index) => ({
    date,
    value: holdings.reduce((sum, holding) => sum + (isNative ? holding.values : holding.valuesKrw)[index], 0),
    cost: holdings.reduce((sum, holding) => sum + (isNative ? holding.costs : holding.costsKrw)[index], 0)
  }));
  const isHeld = (point: HoldingPoint) => point.value > 0 || point.cost > 0;
  const first = points.findIndex(isHeld);
  return first < 0 ? [] : points.slice(first, points.findLastIndex(isHeld) + 2);
}

/** Buys, sales and dividends on the days of a chart, one mark per day and kind. */
export function dayMarkers(trades: AssetTransaction[], dates: string[]): DayMarker[] {
  const indexes = new Map(dates.map((date, index) => [date, index]));
  const markers = new Map<string, DayMarker>();
  for (const trade of trades) {
    const index = indexes.get(trade.transactionDate);
    const kind = isSale(trade) ? "sell" : trade.transactionType === "buy" || trade.transactionType === "dividend" ? trade.transactionType : null;
    if (index === undefined || kind === null || trade.quantity === 0) continue;
    const marker = markers.get(`${index}:${kind}`) ?? { index, kind, trades: [] };
    marker.trades.push(trade);
    markers.set(`${index}:${kind}`, marker);
  }
  return [...markers.values()];
}
