export type SaleLot = {
  id: string;
  valuationDate: string;
  createdAt: string | Date;
  quantity: number;
  averageCost: number | null;
  purchaseFxRateToKrw: number;
};

export type Sale = { id: string; date: string; quantity: number; price: number; fee: number; fxRateToKrw: number };

export type SaleMatch = { assetId: string; quantity: number; realizedGainKrw: number };

const epsilon = 0.000001;

/** Matches every sale of a position to its purchases, oldest first. Sales must already be in the order they happened. */
export function matchSalesFifo(lots: SaleLot[], sales: Sale[]): { matches: Map<string, SaleMatch[]>; remaining: Map<string, number> } {
  const ordered = [...lots].sort(
    (a, b) => a.valuationDate.localeCompare(b.valuationDate) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const remaining = new Map(ordered.map((lot) => [lot.id, lot.quantity]));
  const matches = new Map<string, SaleMatch[]>();

  for (const sale of sales) {
    let needed = sale.quantity;
    const netPrice = sale.price - sale.fee / sale.quantity;
    const matched: SaleMatch[] = [];
    for (const lot of ordered) {
      if (needed <= epsilon || lot.valuationDate > sale.date) break;
      const quantity = Math.min(remaining.get(lot.id)!, needed);
      if (quantity <= 0) continue;
      needed -= quantity;
      const left = remaining.get(lot.id)! - quantity;
      remaining.set(lot.id, left < epsilon ? 0 : Number(left.toFixed(8)));
      matched.push({
        assetId: lot.id,
        quantity,
        realizedGainKrw: Math.round(quantity * netPrice * sale.fxRateToKrw - quantity * (lot.averageCost ?? 0) * lot.purchaseFxRateToKrw)
      });
    }
    if (needed > epsilon) {
      const isOversold = sum(sales) > sum(lots) + epsilon;
      throw new Error(
        isOversold
          ? "보유 수량보다 많이 매도할 수 없습니다."
          : "매도일까지 매수한 수량보다 많이 매도할 수 없습니다. 매도일을 확인해 주세요."
      );
    }
    matches.set(sale.id, matched);
  }
  return { matches, remaining };
}

function sum(items: Array<{ quantity: number }>) {
  return items.reduce((total, item) => total + item.quantity, 0);
}
