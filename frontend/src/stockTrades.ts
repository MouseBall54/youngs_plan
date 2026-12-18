import { realizedGainDetailRow } from "./metricDetailGroups";
import type { AssetTransaction } from "./types";

export type TradeMarker = { index: number; side: "buy" | "sell"; price: number; trades: AssetTransaction[] };

/** Where trades sit on a price chart: one mark per day and side, at the average price paid. */
export function tradeMarkers(trades: AssetTransaction[], dates: string[]): TradeMarker[] {
  const markers = new Map<string, TradeMarker>();
  for (const trade of trades) {
    if (trade.transactionDate < (dates[0] ?? "9999")) continue;
    // A trade can be dated on a day the market was closed.
    const index = dates.findLastIndex((date) => date <= trade.transactionDate);
    const side = trade.transactionType === "sell" ? "sell" : "buy";
    const marker = markers.get(`${index}:${side}`) ?? { index, side, price: 0, trades: [] };
    marker.trades.push(trade);
    markers.set(`${index}:${side}`, marker);
  }
  return [...markers.values()].map((marker) => {
    const quantity = marker.trades.reduce((sum, trade) => sum + (trade.quantity ?? 0), 0);
    return { ...marker, price: marker.trades.reduce((sum, trade) => sum + (trade.quantity ?? 0) * (trade.price ?? 0), 0) / quantity };
  });
}

/**
 * The shares still held at the end of each date and the average price paid for them. Sales take the oldest shares first,
 * as the ledger does, so a sale can move the average too. null while nothing is held.
 */
export function averageCostSteps(trades: AssetTransaction[], dates: string[]): ({ quantity: number; averageCost: number } | null)[] {
  const ordered = [...trades].sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || (a.transactionType === "buy" ? -1 : 1) - (b.transactionType === "buy" ? -1 : 1));
  const lots: { quantity: number; price: number }[] = [];
  let next = 0;
  return dates.map((date) => {
    for (; next < ordered.length && ordered[next].transactionDate <= date; next++) {
      const trade = ordered[next];
      if (trade.transactionType === "buy") {
        lots.push({ quantity: trade.quantity ?? 0, price: trade.price ?? 0 });
        continue;
      }
      let left = trade.quantity ?? 0;
      while (left > 1e-9 && lots.length > 0) {
        const used = Math.min(left, lots[0].quantity);
        lots[0].quantity -= used;
        left -= used;
        if (lots[0].quantity <= 1e-9) lots.shift();
      }
    }
    const quantity = lots.reduce((sum, lot) => sum + lot.quantity, 0);
    return quantity > 1e-9 ? { quantity, averageCost: lots.reduce((sum, lot) => sum + lot.quantity * lot.price, 0) / quantity } : null;
  });
}

export type SaleTotals = {
  quantity: number;
  proceedsNative: number;
  gainNative: number;
  gainRateNative: number | null;
  gainKrw: number;
  gainRateKrw: number | null;
  /** The part of the won gain that came from the exchange rate. */
  exchangeGainKrw: number;
};

/** What sales of one currency brought in, after fees. */
export function saleTotals(sales: AssetTransaction[]): SaleTotals {
  const rows = sales.map(realizedGainDetailRow);
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const rate = (gain: number, cost: number) => (cost > 0 ? (gain / cost) * 100 : null);
  const gainNative = sum((row) => row.gainNative);
  const gainKrw = sum((row) => row.gainKrw);
  return {
    quantity: sum((row) => row.quantity ?? 0),
    proceedsNative: sum((row) => row.sellTotalNative),
    gainNative,
    gainRateNative: rate(gainNative, sum((row) => row.buyTotalNative)),
    gainKrw,
    gainRateKrw: rate(gainKrw, sum((row) => row.buyTotalKrw)),
    exchangeGainKrw: sum((row) => row.exchangeGainKrw)
  };
}

export type SoldRow = SaleTotals & { key: string; name: string; ticker: string | null; currency: string; sales: AssetTransaction[] };

export function isSale(transaction: AssetTransaction) {
  return transaction.transactionType === "sell" || transaction.transactionType === "maturity";
}

/** Everything sold or matured, one row per asset across accounts, the latest sale first. */
export function soldRows(transactions: AssetTransaction[]): SoldRow[] {
  const groups = new Map<string, AssetTransaction[]>();
  for (const sale of transactions.filter(isSale).sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))) {
    const key = [sale.ticker?.trim().toUpperCase() || `${sale.assetType}:${sale.assetName}`, sale.currency].join(":");
    groups.set(key, [...(groups.get(key) ?? []), sale]);
  }
  return [...groups].map(([key, sales]) => ({
    key,
    name: sales[0].assetName ?? "자산",
    ticker: sales[0].ticker?.trim().toUpperCase() || null,
    currency: sales[0].currency,
    sales,
    ...saleTotals(sales)
  }));
}
