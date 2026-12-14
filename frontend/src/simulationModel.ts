import {
  addMonths,
  groupSimulationPointsByMonth,
  monthlyDates,
  simulationAssetAvailability,
  simulationAssetState,
  simulationMaturity
} from "./simulation";
import type { Account, AssetValuation, SimulationIncome, SimulationIncomeInput, SimulationIncomeType } from "./types";
import type {
  SimulationAssetRow,
  SimulationIncomeEvent,
  SimulationIncomeForm,
  SimulationLockedItem,
  SimulationPoint,
  SimulationRange,
  SimulationResult
} from "./model";
import { assetAggregationKey } from "./assetRows";
import { maxDate, minDate } from "./format";

export function buildSimulation(
  assets: AssetValuation[],
  incomes: SimulationIncome[],
  accounts: Account[],
  startDate: string,
  endDate: string
): SimulationResult {
  const safeEndDate = endDate < startDate ? startDate : endDate;
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const incomeEvents = expandSimulationIncomeEvents(incomes, accountById, startDate, safeEndDate);
  const assetRows = assets
    .filter((asset) => asset.valueKrw > 0)
    .map((asset) => {
      const availability = simulationAssetAvailability(asset);
      const maturity = simulationMaturity(asset);
      const state = simulationAssetState(availability.availableFrom, startDate, safeEndDate);

      return {
        id: asset.id,
        groupKey: assetAggregationKey(asset),
        accountId: asset.accountId,
        name: asset.name,
        accountName: asset.accountName,
        valueKrw: Math.round(asset.valueKrw),
        maturity,
        availableFrom: availability.availableFrom,
        blockReason: availability.blockReason,
        restrictionText: availability.restrictionText,
        state
      };
    })
    .sort((a, b) => b.valueKrw - a.valueKrw);
  const startingAssetsKrw = assetRows.reduce((sum, asset) => sum + asset.valueKrw, 0);
  const dates = simulationDates(startDate, safeEndDate, assetRows, incomeEvents);
  const rawPoints = dates.map((date) => {
    const datedAssetRows = assetRows.map((asset) =>
      asset.maturity && asset.maturity.date <= date ? { ...asset, valueKrw: asset.maturity.valueKrw } : asset
    );
    const incomeToDate = incomeEvents.filter((event) => event.date <= date);
    const lockedAssets = datedAssetRows.filter((asset) => asset.availableFrom === null || asset.availableFrom > date);
    const lockedIncomes = incomeToDate.filter((event) => event.availableFrom === null || event.availableFrom > date);
    const cumulativeIncomeKrw = incomeToDate.reduce((sum, event) => sum + event.amountKrw, 0);
    const liquidAssetKrw = datedAssetRows
      .filter((asset) => asset.availableFrom !== null && asset.availableFrom <= date)
      .reduce((sum, asset) => sum + asset.valueKrw, 0);
    const liquidIncomeKrw = incomeToDate
      .filter((event) => event.availableFrom !== null && event.availableFrom <= date)
      .reduce((sum, event) => sum + event.amountKrw, 0);
    const totalValueKrw = datedAssetRows.reduce((sum, asset) => sum + asset.valueKrw, 0) + cumulativeIncomeKrw;
    const liquidValueKrw = liquidAssetKrw + liquidIncomeKrw;
    const accountLockedValueKrw =
      lockedAssets
        .filter((asset) => asset.blockReason === "account")
        .reduce((sum, asset) => sum + asset.valueKrw, 0) +
      lockedIncomes
        .filter((event) => event.blockReason === "account")
        .reduce((sum, event) => sum + event.amountKrw, 0);
    const assetLockedValueKrw =
      lockedAssets
        .filter((asset) => asset.blockReason !== "account")
        .reduce((sum, asset) => sum + asset.valueKrw, 0) +
      lockedIncomes
        .filter((event) => event.blockReason !== "account")
        .reduce((sum, event) => sum + event.amountKrw, 0);
    const newIncomes = incomeEvents.filter((event) => event.date === date);
    const releasedAssets = datedAssetRows.filter((asset) => asset.availableFrom === date && date > startDate);
    const releasedIncomes = incomeEvents.filter((event) => event.availableFrom === date && event.date < date);
    const accountLockedItems = aggregateSimulationLockedItems([
      ...lockedAssets
        .filter((asset) => asset.blockReason === "account")
        .map((asset) => ({
          id: asset.groupKey,
          name: asset.name,
          accountName: asset.accountName,
          amountKrw: asset.valueKrw,
          availableFrom: asset.availableFrom,
          reason: "account" as const
        })),
      ...lockedIncomes
        .filter((event) => event.blockReason === "account")
        .map((event) => ({
          id: event.id,
          name: event.name,
          accountName: event.accountName,
          amountKrw: event.amountKrw,
          availableFrom: event.availableFrom,
          reason: "account" as const
        }))
    ]);
    const assetLockedItems = aggregateSimulationLockedItems([
      ...lockedAssets
        .filter((asset) => asset.blockReason !== "account")
        .map((asset) => ({
          id: asset.groupKey,
          name: asset.name,
          accountName: asset.accountName,
          amountKrw: asset.valueKrw,
          availableFrom: asset.availableFrom,
          reason: "asset" as const
        })),
      ...lockedIncomes
        .filter((event) => event.blockReason !== "account")
        .map((event) => ({
          id: event.id,
          name: event.name,
          accountName: event.accountName,
          amountKrw: event.amountKrw,
          availableFrom: event.availableFrom,
          reason: "asset" as const
        }))
    ]);

    return {
      date,
      totalValueKrw,
      liquidValueKrw,
      lockedValueKrw: Math.max(0, totalValueKrw - liquidValueKrw),
      accountLockedValueKrw,
      assetLockedValueKrw,
      cumulativeIncomeKrw,
      incomeKrw: newIncomes.reduce((sum, event) => sum + event.amountKrw, 0),
      detail: {
        newIncomes,
        releasedAssets,
        releasedIncomes,
        accountLockedItems,
        assetLockedItems
      }
    };
  });

  const points = monthlySimulationPoints(rawPoints);
  const finalPoint =
    points.at(-1) ?? {
      date: safeEndDate,
      periodStartDate: safeEndDate,
      periodEndDate: safeEndDate,
      totalValueKrw: startingAssetsKrw,
      liquidValueKrw: assetRows
        .filter((asset) => asset.availableFrom !== null && asset.availableFrom <= safeEndDate)
        .reduce((sum, asset) => sum + asset.valueKrw, 0),
      lockedValueKrw: 0,
      accountLockedValueKrw: 0,
      assetLockedValueKrw: 0,
      cumulativeIncomeKrw: 0,
      incomeKrw: 0,
      detail: {
        newIncomes: [],
        releasedAssets: [],
        releasedIncomes: [],
        accountLockedItems: [],
        assetLockedItems: []
      }
    };
  finalPoint.lockedValueKrw = Math.max(0, finalPoint.totalValueKrw - finalPoint.liquidValueKrw);

  return {
    points,
    finalPoint,
    startingAssetsKrw,
    cumulativeIncomeKrw: finalPoint.cumulativeIncomeKrw,
    assetRows
  };
}

function monthlySimulationPoints(points: SimulationPoint[]) {
  return groupSimulationPointsByMonth(points).map(({ periodStartDate, periodEndDate, representative, points: periodPoints }) => {
    const newIncomes = periodPoints.flatMap((point) => point.detail.newIncomes);
    const releasedAssets = periodPoints.flatMap((point) => point.detail.releasedAssets);
    const releasedIncomes = periodPoints.flatMap((point) => point.detail.releasedIncomes);

    return {
      ...representative,
      periodStartDate,
      periodEndDate,
      incomeKrw: periodPoints.reduce((sum, point) => sum + point.incomeKrw, 0),
      detail: {
        ...representative.detail,
        newIncomes,
        releasedAssets,
        releasedIncomes
      }
    };
  });
}

export function simulationIncomeInputFromForm(
  type: SimulationIncomeType,
  form: SimulationIncomeForm,
  amountKrw: number
): SimulationIncomeInput {
  return {
    accountId: form.accountId || null,
    type,
    name: form.name.trim(),
    amountKrw,
    startDate: form.startDate,
    endDate: type === "monthly" && !form.repeatsIndefinitely ? form.endDate : null,
    repeatsIndefinitely: type === "monthly" ? form.repeatsIndefinitely : false,
    availability: form.availability,
    unlockDate: form.availability === "unlock_date" ? form.unlockDate : null,
    note: form.note.trim()
  };
}

export function simulationIncomeInputFromIncome(income: SimulationIncome): SimulationIncomeInput {
  return {
    accountId: income.accountId,
    type: income.type,
    name: income.name,
    amountKrw: income.amountKrw,
    startDate: income.startDate,
    endDate: income.endDate,
    repeatsIndefinitely: income.repeatsIndefinitely,
    availability: income.availability,
    unlockDate: income.unlockDate,
    note: income.note
  };
}

export function formFromSimulationIncome(income: SimulationIncome): SimulationIncomeForm {
  return {
    accountId: income.accountId ?? "",
    name: income.name,
    amount: income.amountKrw.toString(),
    startDate: income.startDate,
    endDate: income.endDate ?? "",
    repeatsIndefinitely: income.type === "monthly" ? income.repeatsIndefinitely : false,
    availability: income.availability,
    unlockDate: income.unlockDate ?? "",
    note: income.note
  };
}

export function expandSimulationIncomeEvents(
  incomes: SimulationIncome[],
  accountById: Map<string, Account>,
  startDate: string,
  endDate: string
): SimulationIncomeEvent[] {
  return incomes.flatMap((income) => {
    if (income.amountKrw <= 0) return [];

    if (income.type === "one_time") {
      if (income.startDate < startDate || income.startDate > endDate) return [];
      return [
        {
          id: `${income.id}:${income.startDate}`,
          name: income.name,
          date: income.startDate,
          amountKrw: income.amountKrw,
          accountName: income.accountName,
          availableFrom: simulationIncomeAvailableFrom(income, accountById, income.startDate),
          blockReason: simulationIncomeBlockReason(income, accountById, income.startDate)
        }
      ];
    }

    const events: SimulationIncomeEvent[] = [];
    const recurringEndDate = income.endDate && !income.repeatsIndefinitely ? minDate(income.endDate, endDate) : endDate;
    for (const cursor of monthlyDates(income.startDate, recurringEndDate)) {
      if (cursor >= startDate) {
        events.push({
          id: `${income.id}:${cursor}`,
          name: income.name,
          date: cursor,
          amountKrw: income.amountKrw,
          accountName: income.accountName,
          availableFrom: simulationIncomeAvailableFrom(income, accountById, cursor),
          blockReason: simulationIncomeBlockReason(income, accountById, cursor)
        });
      }
    }

    return events;
  });
}

function simulationDates(
  startDate: string,
  endDate: string,
  assetRows: SimulationResult["assetRows"],
  incomeEvents: Array<{ date: string; availableFrom: string | null }>
) {
  const dates = new Set<string>([endDate, ...monthlyDates(startDate, endDate)]);

  assetRows.forEach((asset) => {
    if (asset.maturity && asset.maturity.date >= startDate && asset.maturity.date <= endDate) dates.add(asset.maturity.date);
    if (asset.availableFrom && asset.availableFrom >= startDate && asset.availableFrom <= endDate) dates.add(asset.availableFrom);
  });
  incomeEvents.forEach((event) => {
    dates.add(event.date);
    if (event.availableFrom && event.availableFrom >= startDate && event.availableFrom <= endDate) dates.add(event.availableFrom);
  });

  return Array.from(dates).sort();
}

function simulationIncomeAvailableFrom(income: SimulationIncome, accountById: Map<string, Account>, incomeDate: string) {
  if (income.availability === "unavailable") return null;
  const incomeUnlockDate = income.availability === "unlock_date" ? income.unlockDate ?? null : incomeDate;
  const account = income.accountId ? accountById.get(income.accountId) : null;
  if (!account?.liquidityRestricted || !account.liquidityUnlockDate) return incomeUnlockDate;
  if (!incomeUnlockDate) return account.liquidityUnlockDate;
  return maxDate([incomeUnlockDate, account.liquidityUnlockDate]);
}

function simulationIncomeBlockReason(
  income: SimulationIncome,
  accountById: Map<string, Account>,
  incomeDate: string
): "account" | "asset" {
  if (income.availability === "unavailable") return "asset";
  const account = income.accountId ? accountById.get(income.accountId) : null;
  const accountUnlockDate = account?.liquidityRestricted ? account.liquidityUnlockDate : null;
  const incomeUnlockDate = income.availability === "unlock_date" ? income.unlockDate ?? null : incomeDate;
  return accountUnlockDate && (!incomeUnlockDate || accountUnlockDate >= incomeUnlockDate) ? "account" : "asset";
}

export function simulationEndDateForRange(range: SimulationRange, startDate: string) {
  if (range === "6m") return addMonths(startDate, 6);
  if (range === "1y") return addMonths(startDate, 12);
  if (range === "3y") return addMonths(startDate, 36);
  return addMonths(startDate, 12);
}

export function simulationAssetStateText(asset: SimulationResult["assetRows"][number]) {
  if (asset.state === "liquid") return "즉시 현금화 가능";
  if (asset.state === "scheduled" && asset.availableFrom) return `${asset.availableFrom} 이후 가능`;
  return "시뮬레이션 기간 내 현금화 불가";
}

export function simulationIncomeMeta(income: SimulationIncome, accountById: Map<string, Account>) {
  const typeText = income.type === "monthly" ? "월 반복" : "일회성";
  const dateText =
    income.type === "monthly"
      ? `${income.startDate}${income.endDate ? `~${income.endDate}` : "부터 계속"}`
      : income.startDate;
  const availableFrom = simulationIncomeAvailableFrom(income, accountById, income.startDate);
  const availabilityText = availableFrom ? `${availableFrom} 이후 현금화` : "기간 내 현금화 불가";
  const accountText = income.accountName ? ` · ${income.accountName}` : "";

  return `${typeText} · ${dateText} · ${availabilityText}${accountText}`;
}

export function simulationIncomeEventMeta(event: SimulationIncomeEvent) {
  const accountText = event.accountName ? `${event.accountName} · ` : "";
  if (!event.availableFrom) return `${accountText}기간 내 현금화 불가`;
  if (event.availableFrom === event.date) return `${accountText}입금 즉시 현금화`;
  return `${accountText}${event.availableFrom} 이후 현금화`;
}

export function simulationLockedItemMeta(item: SimulationLockedItem) {
  const accountText = item.accountName ? `${item.accountName} · ` : "";
  return `${accountText}${item.availableFrom ? `${item.availableFrom} 이후 가능` : "기간 내 현금화 불가"}`;
}

function aggregateSimulationLockedItems(items: Array<Omit<SimulationLockedItem, "key">>) {
  const grouped = items.reduce<Map<string, SimulationLockedItem>>((acc, item) => {
    const key = `${item.reason}:${item.id}:${item.availableFrom ?? "unavailable"}`;
    const existing = acc.get(key);
    if (!existing) {
      acc.set(key, { ...item, key });
      return acc;
    }

    existing.amountKrw += item.amountKrw;
    if (existing.accountName !== item.accountName) {
      existing.accountName = existing.accountName && item.accountName ? "여러 계좌" : existing.accountName ?? item.accountName;
    }
    return acc;
  }, new Map());

  return Array.from(grouped.values()).sort((a, b) => b.amountKrw - a.amountKrw);
}

/** The months worth a look: the first, the last, and any that differ from the usual month or free something locked. */
export function keySimulationPoints(points: SimulationPoint[]) {
  const changes = points.map((point, index) => (index === 0 ? null : point.totalValueKrw - points[index - 1].totalValueKrw));
  const counts = new Map<number | null, number>();
  for (const change of changes.slice(1)) counts.set(change, (counts.get(change) ?? 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return points.filter(
    ({ detail }, index) => index === 0 || index === points.length - 1 || changes[index] !== usual || detail.releasedAssets.length + detail.releasedIncomes.length > 0
  );
}

/** One-time money of the same name and day that only differs in when it can be used is one payment. */
export function groupSimulationIncomes(incomes: SimulationIncome[]): SimulationIncome[][] {
  const groups = new Map<string, SimulationIncome[]>();
  for (const income of incomes) {
    const key = income.type === "one_time" ? `${income.startDate}:${income.name}` : income.id;
    groups.set(key, [...(groups.get(key) ?? []), income]);
  }
  return [...groups.values()];
}

export function buildSimulationAssumptionGroups(assets: SimulationAssetRow[]) {
  return [
    { key: "liquid", label: "즉시 현금화 가능", assets: assets.filter((asset) => asset.state === "liquid") },
    { key: "scheduled", label: "해제 예정", assets: assets.filter((asset) => asset.state === "scheduled") },
    { key: "unavailable", label: "기간 내 현금화 불가", assets: assets.filter((asset) => asset.state === "unavailable") },
    {
      key: "account",
      label: "계좌 제한",
      assets: assets.filter((asset) => asset.state !== "liquid" && asset.blockReason === "account")
    },
    {
      key: "asset",
      label: "자산 제한",
      assets: assets.filter((asset) => asset.state !== "liquid" && asset.blockReason !== "account")
    }
  ]
    .filter((group) => group.assets.length > 0)
    .map((group) => ({
      ...group,
      valueKrw: group.assets.reduce((sum, asset) => sum + asset.valueKrw, 0)
    }));
}
