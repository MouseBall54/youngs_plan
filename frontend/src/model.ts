import { ReactNode } from "react";
import {
  BriefcaseBusiness,
  Building2,
  ChartNoAxesCombined,
  CircleDollarSign,
  CreditCard,
  Globe2,
  Landmark,
  LockKeyhole,
  PiggyBank,
  Vault,
  Wallet
} from "lucide-react";
import { buildOverviewCurrencyBreakdown, buildRealizedCurrencyBreakdown, type CurrencyAmounts } from "./currencySummary";
import type { Account, AssetMarket, AssetType, AssetValuation, DashboardData, SimulationAvailability } from "./types";
import { today } from "./format";
import { roundNumber } from "./assetRows";

export const accountIconOptions = [
  { key: "bank", label: "은행", Icon: Building2 },
  { key: "brokerage", label: "증권", Icon: Landmark },
  { key: "wallet", label: "지갑", Icon: Wallet },
  { key: "cash", label: "현금", Icon: CircleDollarSign },
  { key: "savings", label: "저축", Icon: PiggyBank },
  { key: "pension", label: "연금", Icon: BriefcaseBusiness },
  { key: "global", label: "해외", Icon: Globe2 },
  { key: "card", label: "카드", Icon: CreditCard },
  { key: "vault", label: "금고", Icon: Vault },
  { key: "growth", label: "성장", Icon: ChartNoAxesCombined },
  { key: "locked", label: "제한", Icon: LockKeyhole }
] as const;

const defaultAccountIconKey = "bank";

export type Tab = "overview" | "insights" | "assets" | "simulation" | "accounts";

export type TransactionMode = "buy" | "sell" | "dividend";

export type SimulationRange = "6m" | "1y" | "3y" | "custom";

type AccountIconKey = (typeof accountIconOptions)[number]["key"];

export type SimulationIncomeForm = {
  accountId: string;
  name: string;
  amount: string;
  startDate: string;
  endDate: string;
  repeatsIndefinitely: boolean;
  availability: SimulationAvailability;
  unlockDate: string;
  note: string;
};

export type AccountForm = {
  name: string;
  institution: string;
  iconKey: AccountIconKey;
  cashKrw: string;
  cashUsd: string;
  liquidityRestricted: boolean;
  liquidityUnlockDate: string;
  liquidityRestrictionReason: string;
};

export type AccountCashSummary = {
  cashKrw: number;
  cashUsd: number;
  cashUsdFxRateToKrw: number | null;
};

export type SimulationIncomeEvent = {
  id: string;
  name: string;
  date: string;
  amountKrw: number;
  accountName: string | null;
  availableFrom: string | null;
  blockReason: "account" | "asset";
};

export type SimulationAssetRow = {
  id: string;
  groupKey: string;
  accountId: string;
  name: string;
  accountName: string;
  valueKrw: number;
  maturity: { date: string; valueKrw: number } | null;
  availableFrom: string | null;
  blockReason: "asset" | "account" | "unavailable";
  restrictionText: string;
  state: "liquid" | "scheduled" | "unavailable";
};

export type SimulationLockedItem = {
  key: string;
  id: string;
  name: string;
  accountName: string | null;
  amountKrw: number;
  availableFrom: string | null;
  reason: "account" | "asset";
};

type SimulationPointDetail = {
  newIncomes: SimulationIncomeEvent[];
  releasedAssets: SimulationAssetRow[];
  releasedIncomes: SimulationIncomeEvent[];
  accountLockedItems: SimulationLockedItem[];
  assetLockedItems: SimulationLockedItem[];
};

export type SimulationPoint = {
  date: string;
  periodStartDate?: string;
  periodEndDate?: string;
  totalValueKrw: number;
  liquidValueKrw: number;
  lockedValueKrw: number;
  accountLockedValueKrw: number;
  assetLockedValueKrw: number;
  cumulativeIncomeKrw: number;
  incomeKrw: number;
  detail: SimulationPointDetail;
};

export type SimulationResult = {
  points: SimulationPoint[];
  finalPoint: SimulationPoint;
  startingAssetsKrw: number;
  cumulativeIncomeKrw: number;
  assetRows: SimulationAssetRow[];
};

export type DashboardLoadOptions = {
  refreshLatest?: boolean;
  allowCachedData?: boolean;
};

export type DashboardStorageEnvelope = {
  version?: number;
  savedAt?: string;
  data: DashboardData;
};

export type MetricDetailFormat = "money" | "signed";

export type RealizedGainCurrencyView = "krw" | "native";

export type OverviewCurrencyBreakdown = ReturnType<typeof buildOverviewCurrencyBreakdown>;

export type RealizedCurrencyBreakdown = ReturnType<typeof buildRealizedCurrencyBreakdown>;

/** What a row shows when dollars stay dollars. */
type MetricDetailNative = {
  amounts: CurrencyAmounts;
  /** Puts dollar and won rows in one order of size; rows without it keep theirs. */
  orderKrw?: number;
  rateText?: string;
  details?: MetricDetailRowDetail[];
};

export type MetricDetailRowDetail = {
  label: string;
  value: string;
  tone?: "neutral" | "positive" | "negative" | "warning";
  toneValue?: number;
};

export type MetricDetailRow = {
  id: string;
  label: string;
  /** Opens its price chart. */
  ticker?: string | null;
  meta: string;
  amountKrw: number;
  rateText?: string;
  tone?: "neutral" | "positive" | "negative" | "warning";
  details?: MetricDetailRowDetail[];
  native?: MetricDetailNative;
};

export type MetricDetail = {
  key: string;
  title: string;
  totalKrw: number;
  basisDate: string;
  format: MetricDetailFormat;
  rows: MetricDetailRow[];
  emptyText: string;
  note?: string;
  summaryItems?: MetricDetailRowDetail[];
  groupRowsByTone?: boolean;
  /** The total by currency, when adding up rounded rows could be a cent off. */
  totalAmounts?: CurrencyAmounts;
  /** Exchange gain that the amounts by currency leave out. */
  exchangeGainKrw?: number;
};

export type MetricTone = "neutral" | "positive" | "negative" | "warning";

export type MetricTile = {
  key: string;
  detailKey?: string;
  /** Details opened from this tile, when it has more than one: key and tab label. */
  detailViews?: Record<string, string>;
  title: string;
  value: ReactNode;
  detail?: string;
  icon: ReactNode;
  tone?: MetricTone;
  disabled?: boolean;
};

export type AssetForm = {
  accountId: string;
  type: AssetType;
  name: string;
  market: AssetMarket;
  ticker: string;
  currency: string;
  quantity: string;
  averageCost: string;
  currentValue: string;
  fee: string;
  valuationDate: string;
  purchaseFxRateToKrw: string;
  fxRateToKrw: string;
  isSaleRestricted: boolean;
  liquidFrom: string;
  maturityDate: string;
  maturityAmount: string;
  maturityCurrency: string;
  maturityFxRateToKrw: string;
  autoConvertOnMaturity: boolean;
  maturedAt: string | null;
  notes: string;
  creditCash: boolean;
  assetId: string;
  positionKey: string;
};

export const emptyAssetForm: AssetForm = {
  accountId: "",
  type: "stock",
  name: "",
  market: "domestic",
  ticker: "",
  currency: "KRW",
  quantity: "",
  averageCost: "",
  currentValue: "",
  fee: "",
  valuationDate: today,
  purchaseFxRateToKrw: "1",
  fxRateToKrw: "1",
  isSaleRestricted: false,
  liquidFrom: today,
  maturityDate: "",
  maturityAmount: "",
  maturityCurrency: "KRW",
  maturityFxRateToKrw: "1",
  autoConvertOnMaturity: true,
  maturedAt: null,
  notes: "",
  creditCash: true,
  assetId: "",
  positionKey: ""
};

export const simulationRangeLabels: Record<SimulationRange, string> = {
  "6m": "6개월",
  "1y": "1년",
  "3y": "3년",
  custom: "직접"
};

export const emptyMonthlyIncomeForm = (): SimulationIncomeForm => ({
  accountId: "",
  name: "",
  amount: "",
  startDate: today,
  endDate: "",
  repeatsIndefinitely: true,
  availability: "immediate",
  unlockDate: "",
  note: ""
});

export const emptyOneTimeIncomeForm = (): SimulationIncomeForm => ({
  accountId: "",
  name: "",
  amount: "",
  startDate: today,
  endDate: "",
  repeatsIndefinitely: false,
  availability: "immediate",
  unlockDate: "",
  note: ""
});

export const emptyAccountForm = (): AccountForm => ({
  name: "",
  institution: "",
  iconKey: defaultAccountIconKey,
  cashKrw: "",
  cashUsd: "",
  liquidityRestricted: false,
  liquidityUnlockDate: "",
  liquidityRestrictionReason: ""
});

export function accountInputFromForm(form: AccountForm, cashKrw: number, cashUsd: number, cashUsdFxRateToKrw: number | null) {
  return {
    name: form.name.trim(),
    institution: form.institution.trim() || undefined,
    iconKey: form.iconKey,
    cashKrw,
    cashUsd,
    cashUsdFxRateToKrw: cashUsd > 0 ? cashUsdFxRateToKrw ?? 1 : null,
    liquidityRestricted: form.liquidityRestricted,
    liquidityUnlockDate: form.liquidityRestricted ? form.liquidityUnlockDate : null,
    liquidityRestrictionReason: form.liquidityRestricted ? form.liquidityRestrictionReason.trim() || null : null
  };
}

export function parseAccountCashAmount(value: string): { ok: true; value: number } | { ok: false; value: 0 } {
  if (value.trim() === "") return { ok: true, value: 0 };
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, value: 0 };
  return { ok: true, value: amount };
}

export function cashInputValue(value: number) {
  return roundNumber(value, 4).toString();
}

export function buildAccountCashSummaries(assets: AssetValuation[]) {
  const summaries = new Map<string, AccountCashSummary>();

  for (const asset of assets) {
    if (asset.type !== "cash") continue;

    const summary = summaries.get(asset.accountId) ?? { cashKrw: 0, cashUsd: 0, cashUsdFxRateToKrw: null };
    const value = asset.currentValue ?? 0;
    const currency = asset.currency.toUpperCase();

    if (currency === "KRW") {
      summary.cashKrw += value;
    } else if (currency === "USD") {
      const nextUsd = summary.cashUsd + value;
      summary.cashUsdFxRateToKrw =
        nextUsd > 0
          ? (summary.cashUsd * (summary.cashUsdFxRateToKrw ?? asset.fxRateToKrw) + value * asset.fxRateToKrw) / nextUsd
          : summary.cashUsdFxRateToKrw ?? asset.fxRateToKrw;
      summary.cashUsd = nextUsd;
    }

    summaries.set(asset.accountId, summary);
  }

  return summaries;
}

export function latestUsdFxRateFromAssets(assets: AssetValuation[]) {
  return assets.find((asset) => asset.currency.toUpperCase() === "USD" || asset.market === "us")?.fxRateToKrw ?? null;
}

export function accountIconOptionFor(iconKey: string | null | undefined) {
  return accountIconOptions.find((option) => option.key === iconKey) ?? accountIconOptions[0];
}

export function chooseAccountId(accounts: Account[], preferredAccountId?: string) {
  if (preferredAccountId && accounts.some((account) => account.id === preferredAccountId)) {
    return preferredAccountId;
  }

  return accounts[0]?.id ?? "";
}
