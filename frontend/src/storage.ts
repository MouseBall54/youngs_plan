import type { AssetType, DashboardData, SimulationIncome, Summary } from "./types";
import {
  assetLabels,
  dashboardStorageHistoryRange,
  dashboardStorageKey,
  dashboardStorageTransactionLimit,
  dashboardStorageVersion,
  today
} from "./format";
import { type DashboardStorageEnvelope, type SimulationRange, simulationRangeLabels } from "./model";
import { historyPointsForRange } from "./TimelineChart";
import { simulationEndDateForRange } from "./simulationModel";

const scopeStorageKey = "youngs-plan-scope";

export function readScopeStorage(): AssetType[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(scopeStorageKey) ?? "[]") as unknown;
    return Array.isArray(stored) ? stored.filter((type): type is AssetType => type in assetLabels) : [];
  } catch {
    return [];
  }
}

export function writeScopeStorage(types: AssetType[]) {
  try {
    window.localStorage.setItem(scopeStorageKey, JSON.stringify(types));
  } catch {
    // Only a remembered choice: the screen still changes.
  }
}

/** A remembered either-or choice, such as the currency view. The first option is the default. */
export function readChoice<T extends string>(key: string, options: readonly [T, T]): T {
  try {
    const stored = window.localStorage.getItem(`youngs-plan-${key}`);
    return options.find((option) => option === stored) ?? options[0];
  } catch {
    return options[0];
  }
}

export function writeChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(`youngs-plan-${key}`, value);
  } catch {
    // Only a remembered choice: the screen still changes.
  }
}

export function readDashboardStorage(targetDate: string): DashboardData | null {
  if (typeof window === "undefined") return null;

  try {
    const stored = window.localStorage.getItem(dashboardStorageKey);
    if (!stored) return null;

    const parsed = JSON.parse(stored) as unknown;
    const data =
      isDashboardData(parsed)
        ? parsed
        : isDashboardStorageEnvelope(parsed)
          ? parsed.data
          : null;
    if (!data || data.date !== targetDate) return null;

    return {
      ...data,
      isSnapshot: true
    };
  } catch {
    return null;
  }
}

export function writeDashboardStorage(data: DashboardData) {
  if (typeof window === "undefined") return;

  try {
    const compactData = compactDashboardDataForStorage(data);
    window.localStorage.setItem(
      dashboardStorageKey,
      JSON.stringify({
        version: dashboardStorageVersion,
        savedAt: new Date().toISOString(),
        data: compactData
      })
    );
  } catch {
    // 캐시 저장 실패는 화면 데이터 표시를 막지 않습니다.
  }
}

function compactDashboardDataForStorage(data: DashboardData): DashboardData {
  return {
    ...data,
    history: historyPointsForRange(data.history, data.date, dashboardStorageHistoryRange),
    transactions: data.transactions.slice(0, dashboardStorageTransactionLimit)
  };
}

function isDashboardStorageEnvelope(value: unknown): value is DashboardStorageEnvelope {
  return (
    isObjectRecord(value) &&
    (value.version === undefined || typeof value.version === "number") &&
    (value.savedAt === undefined || typeof value.savedAt === "string") &&
    isDashboardData(value.data)
  );
}

function isDashboardData(value: unknown): value is DashboardData {
  if (!isObjectRecord(value)) return false;
  const data = value as Partial<DashboardData>;
  // Saved before trades had fees: the rest of their shape is old too.
  if (Array.isArray(data.transactions) && data.transactions.some((item) => item.fee === undefined)) return false;
  if (Array.isArray(data.history) && data.history.some((point) => point.byType === undefined)) return false;

  return (
    typeof data.date === "string" &&
    Array.isArray(data.accounts) &&
    isDashboardSummary(data.summary) &&
    Array.isArray(data.positions) &&
    Array.isArray(data.currentAssets) &&
    Array.isArray(data.currentPositions) &&
    Array.isArray(data.history) &&
    Array.isArray(data.transactions) &&
    typeof data.syncedAt === "string" &&
    typeof data.isSnapshot === "boolean"
  );
}

function isDashboardSummary(value: unknown): value is Summary {
  if (!isObjectRecord(value)) return false;
  const summary = value as Partial<Summary>;

  return (
    typeof summary.date === "string" &&
    typeof summary.totalValueKrw === "number" &&
    typeof summary.totalCostKrw === "number" &&
    typeof summary.totalGainKrw === "number" &&
    typeof summary.unrealizedGainKrw === "number" &&
    typeof summary.realizedGainKrw === "number" &&
    typeof summary.dividendIncomeKrw === "number" &&
    typeof summary.totalIncomeKrw === "number" &&
    typeof summary.liquidValueKrw === "number" &&
    typeof summary.lockedValueKrw === "number" &&
    typeof summary.liquidRatio === "number" &&
    Array.isArray(summary.byTypeDetails) &&
    Array.isArray(summary.byAccountDetails) &&
    Array.isArray(summary.assets)
  );
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readSimulationStorage() {
  const fallback = { range: "1y" as SimulationRange, endDate: simulationEndDateForRange("1y", today), incomes: [] as SimulationIncome[] };
  if (typeof window === "undefined") return fallback;

  try {
    const stored = window.localStorage.getItem("youngs-plan-simulation");
    if (!stored) return fallback;
    const parsed = JSON.parse(stored) as Partial<typeof fallback>;
    const range = parsed.range && parsed.range in simulationRangeLabels ? parsed.range : fallback.range;
    const endDate = typeof parsed.endDate === "string" && parsed.endDate >= today ? parsed.endDate : simulationEndDateForRange(range, today);
    const incomes = Array.isArray(parsed.incomes)
      ? parsed.incomes.filter(isSimulationIncome).map((income) => ({
          ...income,
          accountId: income.accountId ?? null,
          accountName: income.accountName ?? null
        }))
      : [];
    return { range, endDate, incomes };
  } catch {
    return fallback;
  }
}

export function writeSimulationStorage(value: { range: SimulationRange; endDate: string; incomes: SimulationIncome[] }) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("youngs-plan-simulation", JSON.stringify(value));
}

function isSimulationIncome(value: unknown): value is SimulationIncome {
  if (!value || typeof value !== "object") return false;
  const income = value as SimulationIncome;
  return (
    typeof income.id === "string" &&
    (income.type === "monthly" || income.type === "one_time") &&
    typeof income.name === "string" &&
    typeof income.amountKrw === "number" &&
    typeof income.startDate === "string" &&
    (income.endDate === null || typeof income.endDate === "string") &&
    typeof income.repeatsIndefinitely === "boolean" &&
    (income.availability === "immediate" || income.availability === "unlock_date" || income.availability === "unavailable") &&
    (income.accountId === undefined || income.accountId === null || typeof income.accountId === "string") &&
    (income.accountName === undefined || income.accountName === null || typeof income.accountName === "string") &&
    (income.unlockDate === null || typeof income.unlockDate === "string") &&
    typeof income.note === "string"
  );
}
