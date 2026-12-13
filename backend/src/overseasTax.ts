import type { AssetTransaction, AssetWithAccount, OverseasTax, OverseasTaxPerson } from "./types.js";

export type BaseRate = { date: string; rate: number };

const epsilon = 0.000001;

/** Brokers that work out the taxable gain from the average cost. The others sell the oldest shares first. */
const averageCostBrokers = /토스|한국투자|삼성|대신/;

function nextWeekday(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  do next.setUTCDate(next.getUTCDate() + 1);
  while (next.getUTCDay() % 6 === 0);
  return next.toISOString().slice(0, 10);
}

/**
 * A US trade settles in Korea two business days later: one in the US, and one more for the time difference.
 * Days with a published rate are the Korean business days; after the last of them, weekdays stand in.
 * ponytail: US-only holidays are not known, so a trade just before one settles a day early here.
 */
export function settlementDate(tradeDate: string, rates: BaseRate[]) {
  const published = rates.filter((item) => item.date > tradeDate).slice(0, 2);
  let date = published.at(-1)?.date ?? tradeDate;
  for (let count = published.length; count < 2; count += 1) date = nextWeekday(date);
  return date;
}

/** The last US trading day that still settles within the year. */
export function lastTradeDate(year: number, rates: BaseRate[]) {
  let last = `${year}-12-20`;
  for (let date = last; settlementDate(date, rates) <= `${year}-12-31`; date = nextWeekday(date)) last = date;
  return last;
}

/**
 * Taxable gains on US-listed stocks and ETFs, by person. They differ from the realized gains elsewhere: both sides use
 * the published base rate of the settlement date, and some brokers average the cost.
 * Bonds held directly have no ticker and are left out, as their gains are not taxed.
 */
export function buildOverseasTax(
  year: number,
  today: string,
  transactions: AssetTransaction[],
  assets: AssetWithAccount[],
  rates: BaseRate[]
): Omit<OverseasTax, "isOfficialRate"> {
  const latest = rates.at(-1);
  if (!latest) throw new Error("양도소득세 계산에 쓸 환율이 없습니다.");
  const rateOn = (date: string) => rates.filter((item) => item.date <= date).at(-1)?.rate ?? rates[0].rate;
  const tradeDeadline = lastTradeDate(year, rates);
  const canStillSell = year === Number(today.slice(0, 4)) && today <= tradeDeadline;

  const groups = new Map<string, AssetTransaction[]>();
  for (const item of transactions) {
    if (item.assetMarket !== "us" || !item.ticker?.trim() || !item.quantity || item.price === null) continue;
    if (item.transactionType !== "buy" && item.transactionType !== "sell") continue;
    const key = `${item.accountId}|${item.ticker.trim().toUpperCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const people = new Map<string, OverseasTaxPerson>();
  for (const [key, trades] of groups) {
    const { accountName, institution, assetName, ticker } = trades[0];
    // ponytail: accounts have no owner, so the first word of the account name is the person ("영문 KB").
    const name = accountName.trim().split(/\s+/)[0];
    const person = people.get(name) ?? { name, sales: [], positions: [] };
    people.set(name, person);
    const isAverageCost = averageCostBrokers.test(institution ?? accountName);
    const stock = { key, accountName, name: assetName ?? ticker!, ticker: ticker!.trim().toUpperCase(), isAverageCost };

    trades.sort(
      (a, b) =>
        a.transactionDate.localeCompare(b.transactionDate) ||
        a.transactionType.localeCompare(b.transactionType) ||
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const lots: Array<{ quantity: number; costKrw: number }> = [];
    for (const trade of trades) {
      const quantity = trade.quantity!;
      const settledOn = settlementDate(trade.transactionDate, rates);
      const rate = rateOn(settledOn);
      if (trade.transactionType === "buy") {
        const lot = { quantity, costKrw: (quantity * trade.price! + trade.fee) * rate };
        if (isAverageCost && lots.length > 0) {
          lots[0].quantity += lot.quantity;
          lots[0].costKrw += lot.costKrw;
        } else {
          lots.push(lot);
        }
        continue;
      }
      let needed = quantity;
      let costKrw = 0;
      while (needed > epsilon && lots.length > 0) {
        const lot = lots[0];
        const used = Math.min(needed, lot.quantity);
        const usedCost = (lot.costKrw * used) / lot.quantity;
        costKrw += usedCost;
        needed -= used;
        lot.quantity -= used;
        lot.costKrw -= usedCost;
        if (lot.quantity <= epsilon) lots.shift();
      }
      if (needed > epsilon) throw new Error(`${accountName} ${stock.name}의 매수 기록이 매도 수량보다 적어 세금을 계산할 수 없습니다.`);
      if (Number(settledOn.slice(0, 4)) === year) {
        const proceedsKrw = (quantity * trade.price! - trade.fee) * rate;
        person.sales.push({ ...stock, id: trade.id, tradeDate: trade.transactionDate, settledOn, quantity, gainKrw: Math.round(proceedsKrw - costKrw) });
      }
    }

    const priceUsd = assets.find((asset) => asset.accountId === trades[0].accountId && asset.ticker?.trim().toUpperCase() === stock.ticker)?.currentValue;
    if (canStillSell && lots.length > 0 && priceUsd != null) person.positions.push({ ...stock, priceKrw: priceUsd * latest.rate, lots });
  }

  return {
    year,
    tradeDeadline,
    canStillSell,
    rate: latest.rate,
    rateDate: latest.date,
    people: [...people.values()]
      .filter((person) => person.sales.length > 0 || person.positions.length > 0)
      .map((person) => ({ ...person, sales: person.sales.sort((a, b) => b.tradeDate.localeCompare(a.tradeDate)) }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"))
  };
}
