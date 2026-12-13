import type {
  Account,
  AssetPosition,
  AssetTransaction,
  AssetType,
  DashboardData,
  FxRateResponse,
  HistoryPoint,
  HistoryResponse,
  HoldingHistories,
  OverseasTax,
  PriceRefreshResponse,
  SimulationIncome,
  SimulationIncomeInput,
  StockDetail,
  StockPrice,
  Summary,
  ThemeReport,
  TickerSearchResponse,
  YearReview
} from "./types";

const configuredApiBase = import.meta.env.VITE_API_BASE;
const apiBase = configuredApiBase && configuredApiBase !== "auto" ? configuredApiBase : "";

export class CashShortageError extends Error {}

export async function fetchAccounts(): Promise<Account[]> {
  return request("/api/accounts");
}

export async function fetchDashboard(date: string): Promise<DashboardData> {
  return request(`/api/dashboard?date=${encodeURIComponent(date)}`);
}

export async function fetchScope(date: string, types: AssetType[]): Promise<{ summary: Summary; history: HistoryPoint[] }> {
  return request(`/api/scope?date=${encodeURIComponent(date)}&types=${types.join(",")}`);
}

export async function fetchHoldingHistories(date: string): Promise<HoldingHistories> {
  return request(`/api/holdings/history?date=${encodeURIComponent(date)}`);
}

export async function fetchOverseasTax(year: string): Promise<OverseasTax> {
  return request(`/api/tax/overseas?year=${year}`);
}

export async function fetchYearReview(year: number): Promise<YearReview> {
  return request(`/api/review?year=${year}`);
}

export async function fetchThemeReports(): Promise<ThemeReport[]> {
  return request("/api/theme-reports");
}

export async function fetchStockDetail(ticker: string): Promise<StockDetail> {
  return request(`/api/stocks/${encodeURIComponent(ticker)}`);
}

export async function fetchStockPrices(ticker: string): Promise<StockPrice[]> {
  return request(`/api/prices?ticker=${encodeURIComponent(ticker)}`);
}

export async function fetchDashboardSnapshot(date: string): Promise<DashboardData | null> {
  return (await request(`/api/dashboard/snapshot?date=${encodeURIComponent(date)}`)) ?? null;
}

export async function createAccount(input: {
  name: string;
  institution?: string;
  iconKey?: string | null;
  liquidityRestricted?: boolean;
  liquidityUnlockDate?: string | null;
  liquidityRestrictionReason?: string | null;
  cashKrw?: number | null;
  cashUsd?: number | null;
  cashUsdFxRateToKrw?: number | null;
}): Promise<Account> {
  return request("/api/accounts", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function updateAccount(id: string, input: {
  name: string;
  institution?: string;
  iconKey?: string | null;
  liquidityRestricted?: boolean;
  liquidityUnlockDate?: string | null;
  liquidityRestrictionReason?: string | null;
  cashKrw?: number | null;
  cashUsd?: number | null;
  cashUsdFxRateToKrw?: number | null;
}): Promise<Account> {
  return request(`/api/accounts/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export async function setAccountArchived(id: string, archived: boolean): Promise<Account> {
  return request(`/api/accounts/${encodeURIComponent(id)}/archive`, {
    method: "PUT",
    body: JSON.stringify({ archived })
  });
}

export async function deleteAccount(id: string): Promise<void> {
  await request(`/api/accounts/${encodeURIComponent(id)}`, {
    method: "DELETE"
  });
}

export async function fetchSummary(date: string): Promise<Summary> {
  return request(`/api/summary?date=${encodeURIComponent(date)}`);
}

export async function fetchPositions(date: string): Promise<AssetPosition[]> {
  return request(`/api/positions?date=${encodeURIComponent(date)}`);
}

export async function fetchHistory(date: string, range: string): Promise<HistoryResponse> {
  return request(`/api/history?date=${encodeURIComponent(date)}&range=${encodeURIComponent(range)}`);
}

export async function createAsset(input: Record<string, unknown>) {
  return request("/api/assets", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function updateAsset(id: string, input: Record<string, unknown>) {
  return request(`/api/assets/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

/** All or nothing: purchases shown as one asset stay together. */
export async function updateAssets(assets: Array<Record<string, unknown>>) {
  return request("/api/assets", {
    method: "PUT",
    body: JSON.stringify({ assets })
  });
}

export async function createCashFlow(input: Record<string, unknown>): Promise<void> {
  await request("/api/cash-flows", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function deleteAsset(id: string): Promise<void> {
  await request(`/api/assets/${encodeURIComponent(id)}`, {
    method: "DELETE"
  });
}

export async function fetchTransactions(): Promise<AssetTransaction[]> {
  return request("/api/transactions");
}

export async function createTransaction(input: Record<string, unknown>): Promise<AssetTransaction> {
  return request("/api/transactions", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function updateTransaction(id: string, input: Record<string, unknown>): Promise<AssetTransaction> {
  return request(`/api/transactions/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export async function deleteTransaction(id: string, externalDeposit = false): Promise<void> {
  await request(`/api/transactions/${encodeURIComponent(id)}${externalDeposit ? "?externalDeposit=true" : ""}`, {
    method: "DELETE"
  });
}

export async function fetchSimulationIncomes(): Promise<SimulationIncome[]> {
  return request("/api/simulation/incomes");
}

export async function createSimulationIncome(input: SimulationIncomeInput): Promise<SimulationIncome> {
  return request("/api/simulation/incomes", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function updateSimulationIncome(id: string, input: SimulationIncomeInput): Promise<SimulationIncome> {
  return request(`/api/simulation/incomes/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export async function deleteSimulationIncome(id: string): Promise<void> {
  await request(`/api/simulation/incomes/${encodeURIComponent(id)}`, {
    method: "DELETE"
  });
}

export async function refreshPrices(): Promise<PriceRefreshResponse> {
  return request("/api/prices/refresh", {
    method: "POST"
  });
}

export async function searchTickers(query: string): Promise<TickerSearchResponse> {
  return request(`/api/tickers/search?q=${encodeURIComponent(query)}`);
}

export async function fetchUsdKrwRate(date?: string): Promise<FxRateResponse> {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return request(`/api/fx/usd-krw${query}`);
}

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
      ...options.headers
    },
    ...options
  }).catch(() => {
    throw new Error("서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (body.code === "cash_shortage") throw new CashShortageError(body.message);
    throw new Error(body.message ?? "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }

  if (response.status === 204) {
    return undefined;
  }

  return response.json();
}
