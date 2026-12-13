import type { AssetMarket, AssetTransaction, AssetType, AssetValuation, PriceSource, TransactionType } from "./types";
import type { TransactionMode } from "./model";
import { roundNumber } from "./assetRows";

export const assetLabels: Record<AssetType, string> = {
  stock: "주식",
  real_estate: "부동산",
  cash: "현금",
  bond: "채권",
  dividend: "배당주",
  savings: "예금·적금"
};

/** Property and savings are held whole and barely move. */
export function isFixedType(type: AssetType) {
  return type === "real_estate" || type === "savings";
}

/** Ready-made picks of asset types; an empty list means everything. */
export const assetScopes: Record<"all" | "financial" | "stock" | "fixed", { label: string; title: string; types: AssetType[] }> = {
  all: { label: "통합", title: "총자산", types: [] },
  financial: { label: "금융", title: "금융 자산", types: ["stock", "dividend", "bond", "cash"] },
  stock: { label: "주식", title: "주식·배당주", types: ["stock", "dividend"] },
  fixed: { label: "고정", title: "고정 자산", types: ["real_estate", "savings"] }
};

/** The ready-made pick that shows the same as these types, given what is held. */
export function scopeKey(types: AssetType[], held: AssetType[]) {
  const shown = (picked: AssetType[]) => (picked.length === 0 ? held : held.filter((type) => picked.includes(type))).join();
  return (Object.keys(assetScopes) as Array<keyof typeof assetScopes>).find((key) => shown(assetScopes[key].types) === shown(types)) ?? null;
}

export function scopeTitle(types: AssetType[], held: AssetType[]) {
  const key = scopeKey(types, held);
  return key ? assetScopes[key].title : types.map((type) => assetLabels[type]).join("·");
}

export const marketLabels: Record<AssetMarket, string> = {
  domestic: "국내",
  us: "미국",
  other: "기타"
};

export const rangeLabels: Record<string, string> = {
  "1w": "1주",
  "1m": "1개월",
  "3m": "3개월",
  "6m": "6개월",
  "1y": "1년",
  "2y": "2년",
  "3y": "3년",
  "5y": "5년",
  all: "전체"
};

/** Whether one stock held in several accounts is one row or one per account. */
export const mergeViews = ["merged", "split"] as const;

export type MergeView = (typeof mergeViews)[number];

export const mergeViewLabels: Record<MergeView, string> = { merged: "종목 합산", split: "계좌 구분" };

export const defaultHistoryRange = "1y";

export const historyCacheKey = (date: string, range: string) => `${date}:${range}`;

export const dashboardStorageKey = "youngs-plan-dashboard";

export const dashboardStorageVersion = 2;

export const dashboardStorageHistoryRange = "1y";

export const dashboardStorageTransactionLimit = 200;

export const transactionListPageSize = 40;

export const transactionLabels: Record<TransactionType, string> = {
  buy: "매수",
  sell: "매도",
  dividend: "배당",
  maturity: "만기",
  deposit: "입금"
};

export const priceSourceLabels: Record<PriceSource, string> = {
  manual: "수동 입력",
  yahoo: "Yahoo 시세",
  stooq: "Stooq 시세"
};

export const allocationColors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];

export const editableTransactionLabels: Record<TransactionMode, string> = {
  buy: "매수",
  sell: "매도",
  dividend: "배당"
};

export const tradeTabLabels = { ...editableTransactionLabels, cash: "입출금" };

export const today = localDateString();

export function summaryAssetNames(assets: AssetValuation[]) {
  const names = assets.slice(0, 2).map((asset) => asset.name);
  const restCount = Math.max(0, assets.length - names.length);
  return `${names.join(", ")}${restCount ? ` 외 ${restCount}개` : ""}`;
}

export function historyRangeDays(range: string) {
  switch (range) {
    case "1w":
      return 7;
    case "3m":
      return 90;
    case "6m":
      return 180;
    case "1y":
      return 365;
    case "2y":
      return 365 * 2;
    case "3y":
      return 365 * 3;
    case "5y":
      return 365 * 5;
    case "1m":
    default:
      return 30;
  }
}

/** Cash that changed currency or account: nothing came in from outside. */
export function isInternalCashMove(transaction: AssetTransaction) {
  return /^(exchange|transfer)-/.test(transaction.id);
}

export function transactionLabel(transaction: AssetTransaction) {
  if (isInternalCashMove(transaction)) return transaction.id.startsWith("transfer-") ? "이체" : "환전";
  return transaction.transactionType === "deposit" && (transaction.amount ?? 0) < 0 ? "출금" : transactionLabels[transaction.transactionType];
}

export function isZeroQuantityTrade(transaction: AssetTransaction) {
  return (transaction.transactionType === "buy" || transaction.transactionType === "sell") && transaction.quantity === 0;
}

export function nativeTransactionAmount(transaction: AssetTransaction) {
  if (transaction.amount !== null && transaction.amount !== undefined) return transaction.amount;
  if (transaction.quantity !== null && transaction.price !== null) return transaction.quantity * transaction.price;
  return 0;
}

export function daysUntil(dateValue: string | null) {
  if (!dateValue) return null;
  const target = Date.parse(`${dateValue}T00:00:00.000Z`);
  const now = Date.parse(`${today}T00:00:00.000Z`);
  return Math.ceil((target - now) / 86_400_000);
}

export function toNumberOrNull(value: string) {
  return value.trim() === "" ? null : Number(value);
}

export function formatKrw(value: number) {
  return new Intl.NumberFormat("ko-KR", {
    style: "currency",
    currency: "KRW",
    maximumFractionDigits: 0
  }).format(value);
}

export function formatNullableKrw(value: number | null) {
  return value === null ? "-" : formatKrw(Math.round(value));
}

export function formatNullableUsd(value: number | null) {
  return value === null ? "-" : formatUsd(value);
}

export function formatFxRate(value: number) {
  return `₩${value.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}`;
}

export function formatNullableFxRate(value: number | null) {
  return value === null ? "-" : formatFxRate(value);
}

export function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

export function formatSignedUsd(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatUsd(value)}`;
}

export function compactKrw(value: number) {
  if (Math.abs(value) >= 100_000_000) {
    return `${(value / 100_000_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}억`;
  }
  if (Math.abs(value) >= 10_000) {
    return `${(value / 10_000).toLocaleString("ko-KR", { maximumFractionDigits: 0 })}만`;
  }
  return value.toLocaleString("ko-KR");
}

export function formatAxisKrw(value: number) {
  if (value === 0) return "0";
  if (value < 100_000_000) return compactKrw(Math.round(value));
  // Neighbouring ticks can differ by less than 0.1억.
  return `${(value / 100_000_000).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}억`;
}

export function compactSignedKrw(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${compactKrw(value)}`;
}

export function formatSignedKrw(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatKrw(value)}`;
}

export function formatPercent(value: number | null | undefined) {
  if (value === null || value === undefined) return "-";
  // "|| 0" turns the -0 of a tiny loss into 0.
  return `${(Math.round(value * 10) / 10 || 0).toLocaleString("ko-KR")}%`;
}

export function formatSignedPercent(value: number | null | undefined) {
  return `${value && value >= 0.05 ? "+" : ""}${formatPercent(value)}`;
}

export function formatQuantity(value: number) {
  return value.toLocaleString("ko-KR", { maximumFractionDigits: 6 });
}

export function quantityInputValue(value: number) {
  return roundNumber(value, 6).toString();
}

export function formatDisplayDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${year}.${month}.${day}`;
}

export function priceAgeText(value: string, now: number) {
  const minutes = Math.floor((now - Date.parse(value)) / 60_000);
  if (minutes < 1) return "방금 갱신";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`;
  return `${Math.floor(minutes / (60 * 24))}일 전`;
}

export function formatDisplayMonth(value: string) {
  const [year, month] = value.split("-");
  return `${year}.${month}`;
}

export function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function minDate(first: string, second: string) {
  return first < second ? first : second;
}

export function maxDate(dates: string[]) {
  return dates.reduce((max, date) => (date > max ? date : max));
}

export function gainClass(value: number) {
  if (value > 0) return "gain positive";
  if (value < 0) return "gain negative";
  return "gain";
}

export function localDateString() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}
