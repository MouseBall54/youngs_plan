import type { OverseasTaxPosition } from "./types";

/** Deducted once a year from the gains of one person. */
export const taxDeductionKrw = 2_500_000;
/** Income tax 20% and local income tax 2%. */
const taxRate = 0.22;

export function taxOn(gainKrw: number) {
  const taxableKrw = Math.max(0, gainKrw - taxDeductionKrw);
  return { taxableKrw, taxKrw: Math.round(taxableKrw * taxRate) };
}

export function heldQuantity(position: OverseasTaxPosition) {
  return Number(position.lots.reduce((total, lot) => total + lot.quantity, 0).toFixed(6));
}

/** Taxable gain of selling this many shares at the current price and rate. */
export function gainIfSold(position: OverseasTaxPosition, quantity: number) {
  let left = quantity;
  let gain = quantity * position.priceKrw;
  for (const lot of position.lots) {
    const used = Math.min(left, lot.quantity);
    gain -= (lot.costKrw * used) / lot.quantity;
    left -= used;
  }
  return gain;
}

/** The fewest whole shares that lose at least this much, or the number that loses most. Zero when no sale makes a loss. */
export function sharesToLose(position: OverseasTaxPosition, neededKrw: number) {
  const held = heldQuantity(position);
  let best = 0;
  for (let count = 1; count < held + 1; count += 1) {
    const quantity = Math.min(count, held);
    const gain = gainIfSold(position, quantity);
    if (gain < gainIfSold(position, best)) best = quantity;
    if (-gain >= neededKrw) break;
  }
  return best;
}

/** Holdings that can be sold at a loss, the deepest loss first: they take the smallest sale. */
export function lossPositions(positions: OverseasTaxPosition[]) {
  const lossRate = (position: OverseasTaxPosition) => {
    const quantity = sharesToLose(position, Infinity);
    return quantity === 0 ? 0 : gainIfSold(position, quantity) / (quantity * position.priceKrw);
  };
  return positions
    .map((position) => ({ position, rate: lossRate(position) }))
    .filter((item) => item.rate < 0)
    .sort((a, b) => a.rate - b.rate)
    .map((item) => item.position);
}

/** Shares to sell of each holding until the taxable gain is gone. */
export function planLosses(positions: OverseasTaxPosition[], taxableKrw: number): Record<string, number> {
  let needed = taxableKrw;
  const plan: Record<string, number> = {};
  for (const position of lossPositions(positions)) {
    if (needed <= 0) break;
    plan[position.key] = sharesToLose(position, needed);
    needed += gainIfSold(position, plan[position.key]);
  }
  return plan;
}
