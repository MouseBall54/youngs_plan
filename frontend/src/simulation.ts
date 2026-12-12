import type { AssetType } from "./types";

type SimulationAssetAvailabilityInput = {
  type: AssetType;
  valuationDate: string;
  liquidFrom: string;
  maturityDate: string | null;
  autoConvertOnMaturity?: boolean;
  accountLiquidityRestricted: boolean;
  accountLiquidityUnlockDate: string | null;
  accountLiquidityRestrictionReason: string | null;
};

type SimulationAssetRestriction = {
  date: string;
  blockReason: "asset" | "account";
  restrictionText: string;
};

export type SimulationAssetAvailability = {
  availableFrom: string | null;
  blockReason: "asset" | "account" | "unavailable";
  restrictionText: string;
};

export function simulationAssetAvailability(asset: SimulationAssetAvailabilityInput): SimulationAssetAvailability {
  const restrictions: SimulationAssetRestriction[] = [
    {
      // A matured bond is cash, even if its sale restriction was set to a later day.
      date: maturesAutomatically(asset) && asset.maturityDate! < asset.liquidFrom ? asset.maturityDate! : asset.liquidFrom || asset.valuationDate,
      blockReason: "asset",
      restrictionText: "자산 제한"
    }
  ];

  if (asset.accountLiquidityRestricted) {
    if (!asset.accountLiquidityUnlockDate) {
      return {
        availableFrom: null,
        blockReason: "account",
        restrictionText: asset.accountLiquidityRestrictionReason || "계좌 제한"
      };
    }

    restrictions.push({
      date: asset.accountLiquidityUnlockDate,
      blockReason: "account",
      restrictionText: asset.accountLiquidityRestrictionReason || "계좌 제한"
    });
  }

  const latest = restrictions.reduce((currentLatest, restriction) => {
    if (restriction.date > currentLatest.date) return restriction;
    if (restriction.date === currentLatest.date && restriction.blockReason === "account") return restriction;
    return currentLatest;
  }, restrictions[0]);

  return {
    availableFrom: latest.date,
    blockReason: latest.blockReason,
    restrictionText: latest.date <= asset.valuationDate ? "제한 없음" : latest.restrictionText
  };
}

function maturesAutomatically(asset: { type: AssetType; maturityDate: string | null; autoConvertOnMaturity?: boolean }) {
  return asset.type === "bond" && asset.maturityDate !== null && asset.autoConvertOnMaturity === true;
}

/** What a bond pays out at maturity, at today's exchange rate; null when it does not convert to cash. */
export function simulationMaturity(asset: {
  type: AssetType;
  maturityDate: string | null;
  autoConvertOnMaturity: boolean;
  maturityAmount: number | null;
  maturityCurrency: string | null;
  maturityFxRateToKrw: number | null;
  currency: string;
  fxRateToKrw: number;
}) {
  if (!maturesAutomatically(asset) || asset.maturityAmount === null) return null;
  const currency = asset.maturityCurrency ?? asset.currency;
  const fxRateToKrw = currency === "KRW" ? 1 : currency === asset.currency ? asset.fxRateToKrw : asset.maturityFxRateToKrw ?? 1;
  return { date: asset.maturityDate!, valueKrw: Math.round(asset.maturityAmount * fxRateToKrw) };
}

/** Counted from the first date, so a payment on the 31st returns to the 31st after a short month. */
export function monthlyDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  for (let index = 0; ; index += 1) {
    const date = addMonths(startDate, index);
    if (date > endDate) return dates;
    dates.push(date);
  }
}

export function addMonths(value: string, months: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

export function simulationAssetState(
  availableFrom: string | null,
  startDate: string,
  endDate: string
): "liquid" | "scheduled" | "unavailable" {
  if (!availableFrom) return "unavailable";
  if (availableFrom <= startDate) return "liquid";
  return availableFrom <= endDate ? "scheduled" : "unavailable";
}

export function isSimulationAssetAvailableOnDate(availableFrom: string | null, date: string) {
  return availableFrom !== null && availableFrom <= date;
}

export type MonthlySimulationPointGroup<T extends { date: string }> = {
  monthKey: string;
  periodStartDate: string;
  periodEndDate: string;
  representative: T;
  points: T[];
};

export function groupSimulationPointsByMonth<T extends { date: string }>(points: T[]): MonthlySimulationPointGroup<T>[] {
  const groups = new Map<string, T[]>();

  [...points]
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((point) => {
      const monthKey = point.date.slice(0, 7);
      groups.set(monthKey, [...(groups.get(monthKey) ?? []), point]);
    });

  return Array.from(groups.entries()).map(([monthKey, groupPoints]) => {
    const representative = groupPoints[groupPoints.length - 1];

    return {
      monthKey,
      periodStartDate: groupPoints[0].date,
      periodEndDate: representative.date,
      representative,
      points: groupPoints
    };
  });
}
