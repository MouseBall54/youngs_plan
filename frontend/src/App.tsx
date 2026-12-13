import { Button } from "@astryxdesign/core/Button";
import { AccountsView } from "./AccountsView";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Activity,
  BarChart3,
  CircleDollarSign,
  LineChart,
  Plus,
  RefreshCw,
  Search,
  Target,
  WalletCards
} from "lucide-react";
import {
  CashShortageError,
  createAccount,
  createSimulationIncome,
  createTransaction,
  deleteAccount,
  deleteAsset,
  deleteSimulationIncome,
  deleteTransaction,
  fetchDashboard,
  fetchDashboardSnapshot,
  fetchScope,
  fetchSimulationIncomes,
  fetchUsdKrwRate,
  refreshPrices,
  searchTickers,
  setAccountArchived,
  updateAccount,
  updateAsset,
  updateAssets,
  updateSimulationIncome,
  updateTransaction
} from "./api";
import { type FieldErrors, hasSaleRestrictionFormChanged, normalizeNumberFields, type OriginalFx, originalFxRate } from "./assetFormState";
import { addAmounts, assetAmounts, breakdownAmounts, buildOverviewCurrencyBreakdown, buildRealizedCurrencyBreakdown, currencyText, realizedAmounts } from "./currencySummary";
import { CurrencyAmount } from "./CurrencyAmount";
import type {
  Account,
  AssetPosition,
  AssetTransaction,
  AssetType,
  AssetValuation,
  DashboardData,
  HistoryPoint,
  SimulationIncome,
  SimulationIncomeType,
  Summary,
  TickerSearchResult
} from "./types";
import {
  assetLabels,
  assetScopes,
  compactKrw,
  compactSignedKrw,
  defaultHistoryRange,
  formatDisplayDate,
  formatKrw,
  formatPercent,
  formatSignedKrw,
  formatSignedPercent,
  formatSignedUsd,
  gainClass,
  historyCacheKey,
  isZeroQuantityTrade,
  type MergeView,
  mergeViewLabels,
  mergeViews,
  isFixedType,
  scopeTitle,
  localDateString,
  priceAgeText,
  rangeLabels,
  today,
  tradeTabLabels,
  transactionLabel,
  transactionLabels
} from "./format";
import {
  type AccountForm,
  accountIconOptionFor,
  accountInputFromForm,
  type AssetForm,
  buildAccountCashSummaries,
  cashInputValue,
  type DashboardLoadOptions,
  emptyAccountForm,
  emptyAssetForm,
  emptyMonthlyIncomeForm,
  emptyOneTimeIncomeForm,
  latestUsdFxRateFromAssets,
  type MetricDetail,
  type MetricTile,
  parseAccountCashAmount,
  type RealizedGainCurrencyView,
  type SimulationIncomeForm,
  type SimulationRange,
  type Tab,
  type TransactionMode
} from "./model";
import { DateField, labelOptions, Notice, Segmented, TabButton } from "./ui";
import { ComparisonDashboardView } from "./InsightsView";
import { SimulationView } from "./SimulationView";
import { LiquidityReleaseTable } from "./LiquidityReleaseTable";
import { AssetFormView } from "./AssetFormView";
import { CashFlowForm } from "./CashFlowForm";
import { ScopeControl } from "./ScopeControl";
import { StockButton, StockProvider } from "./StockChart";
import { isSale, soldRows } from "./stockTrades";
import { AssetList, SoldList, TransactionList } from "./AssetLists";
import { historyPointsForRange, TimelineChart } from "./TimelineChart";
import { AccountBreakdownList, AllocationAnalysis, CurrencyComposition } from "./Allocation";
import {
  buildSummaryMetricDetails,
  overviewTotalIncomeDetail
} from "./metricDetails";
import { assetChange, investmentReturnRate, investmentTypes, mergedMovers, overviewTodos } from "./insights";
import { MetricGrid } from "./MetricGrid";
import {
  buildSimulation,
  formFromSimulationIncome,
  simulationEndDateForRange,
  simulationIncomeInputFromForm,
  simulationIncomeInputFromIncome
} from "./simulationModel";
import { readChoice, readDashboardStorage, readScopeStorage, readSimulationStorage, writeChoice, writeDashboardStorage, writeScopeStorage, writeSimulationStorage } from "./storage";
import { aggregateAssetRows, type AssetSort, assetSortLabels, companyRows, filterAssetRows, normalizeAssetName, sortAssetRows } from "./assetRows";
import {
  assetLinkagePayload,
  assetPayload,
  buyTransactionPayload,
  checkAssetForm,
  dividendTransactionPayload,
  formForHeldAsset,
  formFromAsset,
  formFromTransaction,
  sellTransactionPayload
} from "./assetPayload";

type ScopeView = { types: AssetType[]; summary: Summary; history: HistoryPoint[] };

export function App() {
  const [initialDashboard] = useState(() => readDashboardStorage(today));
  const [tab, setTab] = useState<Tab>("overview");
  const [accounts, setAccounts] = useState<Account[]>(() => initialDashboard?.accounts ?? []);
  const [summary, setSummary] = useState<Summary | null>(() => initialDashboard?.summary ?? null);
  const [positions, setPositions] = useState<AssetPosition[]>(() => initialDashboard?.currentPositions ?? []);
  const [currentAssets, setCurrentAssets] = useState<AssetValuation[]>(() => initialDashboard?.currentAssets ?? []);
  const [history, setHistory] = useState<HistoryPoint[]>(() =>
    initialDashboard ? historyPointsForRange(initialDashboard.history, initialDashboard.date, defaultHistoryRange) : []
  );
  const [comparisonHistory, setComparisonHistory] = useState<HistoryPoint[]>(() => initialDashboard?.history ?? []);
  const [transactions, setTransactions] = useState<AssetTransaction[]>(() => initialDashboard?.transactions ?? []);
  const [targetDate, setTargetDate] = useState(today);
  const [range, setRange] = useState(defaultHistoryRange);
  const [trendView, setTrendView] = useState("total");
  const [scopeTypes, setScopeTypes] = useState<AssetType[]>(readScopeStorage);
  const [scopeViews, setScopeViews] = useState<ScopeView[]>([]);
  const [isHistoryUpdating, setIsHistoryUpdating] = useState(() => !initialDashboard);
  const [status, setStatus] = useState("");
  const [feedback, setFeedback] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [isSavingAsset, setIsSavingAsset] = useState(false);
  const [isSearchingTickers, setIsSearchingTickers] = useState(false);
  const [isLoadingFx, setIsLoadingFx] = useState(false);
  const [transactionMode, setTransactionMode] = useState<TransactionMode>("buy");
  const [overviewCurrencyView, setOverviewCurrencyView] = useState<RealizedGainCurrencyView>(() => readChoice("currency-view", ["krw", "native"]));
  const [mergeView, setMergeView] = useState<MergeView>(() => readChoice("merge-view", mergeViews));
  const showKrwForUsd = overviewCurrencyView === "krw";
  const [isTradePanelOpen, setIsTradePanelOpen] = useState(false);
  const [assetSearchInput, setAssetSearchInput] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [assetSort, setAssetSort] = useState<AssetSort>("value");
  const [assetAccountFilter, setAssetAccountFilter] = useState("all");
  const [assetListView, setAssetListView] = useState("held");
  const [simulationRange, setSimulationRange] = useState<SimulationRange>(() => readSimulationStorage().range);
  const [simulationEndDate, setSimulationEndDate] = useState(() => readSimulationStorage().endDate);
  const [simulationIncomes, setSimulationIncomes] = useState<SimulationIncome[]>(() => readSimulationStorage().incomes);
  const [monthlyIncomeForm, setMonthlyIncomeForm] = useState<SimulationIncomeForm>(() => emptyMonthlyIncomeForm());
  const [oneTimeIncomeForm, setOneTimeIncomeForm] = useState<SimulationIncomeForm>(() => emptyOneTimeIncomeForm());
  const [editingSimulationIncomeId, setEditingSimulationIncomeId] = useState<string | null>(null);
  const [isAccountFormOpen, setIsAccountFormOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editingAssetLotIds, setEditingAssetLotIds] = useState<string[]>([]);
  const [editingTransactionId, setEditingTransactionId] = useState<string | null>(null);
  const [tradePanelFocusRequest, setTradePanelFocusRequest] = useState(0);
  const [activeOverviewMetric, setActiveOverviewMetric] = useState<string | null>(null);
  const [tickerResults, setTickerResults] = useState<TickerSearchResult[] | null>(null);
  const [accountForm, setAccountForm] = useState<AccountForm>(emptyAccountForm());
  const [assetForm, setAssetForm] = useState<AssetForm>(emptyAssetForm);
  const [isCashEntry, setIsCashEntry] = useState(false);
  const isCashDirtyRef = useRef(false);
  const openedFormRef = useRef("");
  const originalFxRef = useRef<OriginalFx | null>(null);
  const originalFx = editingAssetId || editingTransactionId ? originalFxRef.current : null;
  const tradePanelRef = useRef<HTMLElement | null>(null);
  const historyCacheRef = useRef(
    new Map<string, HistoryPoint[]>(
      initialDashboard
        ? [
            [historyCacheKey(initialDashboard.date, "all"), initialDashboard.history],
            [historyCacheKey(initialDashboard.date, defaultHistoryRange), historyPointsForRange(initialDashboard.history, initialDashboard.date, defaultHistoryRange)]
          ]
        : []
    )
  );
  const activeHistoryKeyRef = useRef(historyCacheKey(today, defaultHistoryRange));
  const fullHistoryRef = useRef<HistoryPoint[]>(initialDashboard?.history ?? []);
  const fullHistoryDateRef = useRef(initialDashboard?.date ?? today);
  const isFullHistoryLoadedRef = useRef(Boolean(initialDashboard));
  const historyRequestIdRef = useRef(0);
  const lastPriceAt = useMemo(
    () => currentAssets.reduce<string | null>((latest, asset) => (asset.ticker && (asset.lastPriceAt ?? "") > (latest ?? "") ? asset.lastPriceAt : latest), null),
    [currentAssets]
  );
  const isRefreshInFlightRef = useRef(false);
  const hasCheckedPriceAgeRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (Object.keys(fieldErrors).length === 0) return;
    const target = document.querySelector<HTMLElement>('[aria-invalid="true"], .formError');
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }, [fieldErrors]);

  useEffect(() => {
    if (!feedback) return;

    const timer = window.setTimeout(() => setFeedback(""), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    if (!status) return;

    const timer = window.setTimeout(() => setStatus(""), 8000);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (!tradePanelFocusRequest || tab !== "assets" || !isTradePanelOpen) return;

    const frame = window.requestAnimationFrame(() => {
      const panel = tradePanelRef.current;
      if (!panel) return;

      panel.scrollIntoView({ behavior: "smooth", block: "start" });
      const focusTarget =
        panel.querySelector<HTMLElement>(".assetForm input:not([disabled]), .assetForm select:not([disabled]), .assetForm textarea:not([disabled])") ??
        panel.querySelector<HTMLElement>(".assetForm button:not([disabled])");
      focusTarget?.focus({ preventScroll: true });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isTradePanelOpen, tab, tradePanelFocusRequest]);

  function requestTradePanelFocus() {
    setTradePanelFocusRequest((request) => request + 1);
  }

  function changeMergeView(view: MergeView) {
    setMergeView(view);
    writeChoice("merge-view", view);
  }

  /** The tab being shown glides back to its top; another tab opens at its top. */
  function goToTab(next: Tab) {
    const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: isStill ? "auto" : "smooth" });
      return;
    }
    const show = () => {
      flushSync(() => setTab(next));
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    if (isStill || !document.startViewTransition) return show();
    // A second tap during the motion skips the first one, which rejects.
    document.startViewTransition(show).ready.catch(() => undefined);
  }

  function changeScope(types: AssetType[]) {
    setScopeTypes(types);
    writeScopeStorage(types);
  }

  function toggleOverviewMetric(metricKey: string) {
    setActiveOverviewMetric((current) => (current === metricKey ? null : metricKey));
  }

  async function load(preferredAccountId?: string, options: DashboardLoadOptions = {}) {
    const { refreshLatest = false, allowCachedData = true } = options;
    const requestedDate = targetDate;
    const requestedRange = range;
    const requestedHistoryKey = historyCacheKey(requestedDate, requestedRange);
    const requestId = ++historyRequestIdRef.current;
    const displayedDateBeforeLoad = summary?.date ?? null;
    const isShowingDifferentDateBeforeLoad = displayedDateBeforeLoad !== null && displayedDateBeforeLoad !== requestedDate;
    let retainedDataAvailable = summary !== null;
    let requestedDataApplied = false;
    let savedDataIsCurrent = false;

    try {
      setStatus("");
      setIsHistoryUpdating(true);
      if (!retainedDataAvailable || fullHistoryDateRef.current !== requestedDate) {
        historyCacheRef.current.clear();
        fullHistoryRef.current = [];
        isFullHistoryLoadedRef.current = false;
      }
      activeHistoryKeyRef.current = requestedHistoryKey;

      if (allowCachedData) {
        const cached = readDashboardStorage(requestedDate);
        if (cached) {
          requestedDataApplied = applyDashboardData(cached, preferredAccountId, requestedDate, requestId);
          retainedDataAvailable = requestedDataApplied || retainedDataAvailable;
          if (requestedDataApplied) {
            setStatus("");
            setIsHistoryUpdating(false);
          }
        }

        const snapshot = await fetchDashboardSnapshot(requestedDate).catch(() => null);
        if (snapshot) {
          savedDataIsCurrent = applyDashboardData(snapshot, preferredAccountId, requestedDate, requestId);
          requestedDataApplied = savedDataIsCurrent || requestedDataApplied;
          retainedDataAvailable = requestedDataApplied || retainedDataAvailable;
          if (requestedDataApplied) {
            setStatus("");
            setIsHistoryUpdating(false);
          }
        }
      }

      if (historyRequestIdRef.current !== requestId || !activeHistoryKeyRef.current.startsWith(`${requestedDate}:`)) {
        return;
      }

      if (!refreshLatest && savedDataIsCurrent) {
        return;
      }

      if (!retainedDataAvailable) {
        setStatus("저장된 데이터가 없어 최신 데이터를 불러오는 중입니다.");
      }
      const latestData = await fetchDashboard(requestedDate);
      const latestApplied = applyDashboardData(latestData, preferredAccountId, requestedDate, requestId);
      if (latestApplied) {
        setStatus("");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "데이터를 불러오지 못했습니다.";
      setStatus(
        isShowingDifferentDateBeforeLoad && !requestedDataApplied
          ? `${formatDisplayDate(requestedDate)} 데이터를 불러오지 못했습니다: ${message}. 현재는 ${formatDisplayDate(
              displayedDateBeforeLoad ?? requestedDate
            )} 데이터를 표시 중입니다.`
          : retainedDataAvailable
            ? `최신 데이터 갱신 실패: ${message}`
            : message
      );
    } finally {
      if (historyRequestIdRef.current === requestId && activeHistoryKeyRef.current.startsWith(`${requestedDate}:`)) {
        setIsHistoryUpdating(false);
      }
    }
  }

  function applyDashboardData(data: DashboardData, preferredAccountId: string | undefined, requestedDate: string, requestId: number) {
    if (historyRequestIdRef.current !== requestId || !activeHistoryKeyRef.current.startsWith(`${requestedDate}:`)) {
      return false;
    }

    historyCacheRef.current.clear();
    fullHistoryRef.current = data.history;
    fullHistoryDateRef.current = data.date;
    isFullHistoryLoadedRef.current = true;
    historyCacheRef.current.set(historyCacheKey(data.date, "all"), data.history);
    setAccounts(data.accounts);
    setSummary(data.summary);
    setPositions(data.currentPositions);
    setCurrentAssets(data.currentAssets);
    const activeRange = activeHistoryKeyRef.current.slice(data.date.length + 1);
    setHistory(historyForRange(data.date, activeRange, data.history));
    setComparisonHistory(data.history);
    setTransactions(data.transactions);
    setAssetForm((current) => ({
      ...current,
      accountId: preferredAccountId ?? current.accountId
    }));
    writeDashboardStorage(data);
    return true;
  }

  useEffect(() => {
    void load();
  }, [targetDate]);

  // A refresh outlives the render that started it, so it must reload whatever date is selected by then.
  const loadRef = useRef(load);
  loadRef.current = load;
  const currentAssetsRef = useRef(currentAssets);
  currentAssetsRef.current = currentAssets;

  async function refreshAll() {
    if (isRefreshInFlightRef.current) return;
    isRefreshInFlightRef.current = true;
    setIsRefreshing(true);
    let failure = "";
    try {
      if (currentAssetsRef.current.some((asset) => asset.ticker)) {
        const failedText = summarizePriceRefreshFailures((await refreshPrices()).results);
        if (failedText) failure = `시세를 가져오지 못한 종목이 있습니다${failedText}. 마지막으로 받은 시세를 표시합니다.`;
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : "시세를 가져오지 못했습니다.";
    }
    await loadRef.current(undefined, { refreshLatest: true, allowCachedData: false });
    if (failure) setStatus(failure);
    isRefreshInFlightRef.current = false;
    setNow(Date.now());
    setIsRefreshing(false);
  }

  // Opening the app with old prices refreshes them once, without asking.
  useEffect(() => {
    if (hasCheckedPriceAgeRef.current || isHistoryUpdating || !summary) return;
    hasCheckedPriceAgeRef.current = true;
    if (lastPriceAt && Date.now() - Date.parse(lastPriceAt) > 30 * 60_000) void refreshAll();
  });

  function historyForRange(date: string, nextRange: string, sourceHistory: HistoryPoint[]) {
    const key = historyCacheKey(date, nextRange);
    const cachedHistory = historyCacheRef.current.get(key);
    if (cachedHistory) return cachedHistory;

    const nextHistory = historyPointsForRange(sourceHistory, date, nextRange);
    historyCacheRef.current.set(key, nextHistory);
    return nextHistory;
  }

  function showHistoryRange(nextRange: string) {
    activeHistoryKeyRef.current = historyCacheKey(targetDate, nextRange);
    if (fullHistoryDateRef.current !== targetDate || !isFullHistoryLoadedRef.current) {
      setIsHistoryUpdating(true);
      return;
    }

    setHistory(historyForRange(targetDate, nextRange, fullHistoryRef.current));
    setIsHistoryUpdating(false);
  }

  function changeRange(nextRange: string) {
    if (nextRange === range) return;
    setRange(nextRange);
    showHistoryRange(nextRange);
  }

  function changeTargetDate(nextDate: string) {
    if (!nextDate) return;
    activeHistoryKeyRef.current = historyCacheKey(nextDate, range);
    setIsHistoryUpdating(true);
    setTargetDate(nextDate);
  }

  useEffect(() => {
    if (transactionMode !== "buy" || tab !== "assets" || assetForm.ticker || editingAssetId || editingTransactionId || assetForm.name.trim().length < 2) {
      setTickerResults(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void searchTickerCandidates();
    }, 650);

    return () => window.clearTimeout(timer);
  }, [assetForm.name, assetForm.ticker, editingAssetId, editingTransactionId, tab, transactionMode]);

  useEffect(() => {
    if (transactionMode !== "buy" || tab !== "assets" || assetForm.market !== "us" || assetForm.currency !== "USD") {
      return;
    }

    const storedRate = originalFxRate(originalFx, assetForm.valuationDate);
    setAssetForm((current) => ({ ...current, purchaseFxRateToKrw: storedRate ?? "" }));
    setIsLoadingFx(storedRate === null);

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void syncUsdRates(storedRate !== null, () => cancelled);
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsLoadingFx(false);
    };
  }, [assetForm.market, assetForm.currency, assetForm.valuationDate, tab, transactionMode, editingAssetId, editingTransactionId]);

  useEffect(() => {
    if (
      (transactionMode !== "sell" && transactionMode !== "dividend") ||
      tab !== "assets" ||
      !assetForm.positionKey ||
      assetForm.market !== "us" ||
      assetForm.currency !== "USD"
    ) {
      return;
    }

    const storedRate = originalFxRate(originalFx, assetForm.valuationDate);
    setAssetForm((current) => ({ ...current, fxRateToKrw: storedRate ?? "" }));
    if (storedRate) return;

    setIsLoadingFx(true);

    let cancelled = false;
    const transactionDate = assetForm.valuationDate;
    const positionKey = assetForm.positionKey;
    const timer = window.setTimeout(() => {
      fetchUsdKrwRate(transactionDate)
        .then((rate) => {
          if (cancelled) return;
          setAssetForm((current) => {
            if (
              current.positionKey !== positionKey ||
              current.valuationDate !== transactionDate ||
              current.market !== "us" ||
              current.currency !== "USD"
            ) {
              return current;
            }

            return {
              ...current,
              fxRateToKrw: Math.round(rate.rate * 100) / 100 + ""
            };
          });
        })
        .catch((error) => {
          if (!cancelled) setStatus(error instanceof Error ? error.message : "거래일 환율을 불러오지 못했습니다.");
        })
        .finally(() => {
          if (!cancelled) setIsLoadingFx(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsLoadingFx(false);
    };
  }, [assetForm.positionKey, assetForm.market, assetForm.currency, assetForm.valuationDate, tab, transactionMode, editingTransactionId]);

  const displayedAssets = useMemo(() => aggregateAssetRows(summary?.assets ?? []), [summary]);
  const filteredAssets = useMemo(
    () => {
      const positions = filterAssetRows(displayedAssets, assetSearch, assetAccountFilter, scopeTypes);
      return sortAssetRows(mergeView === "merged" ? companyRows(positions) : positions.map((asset) => ({ ...asset, positions: [asset] })), assetSort);
    },
    [displayedAssets, assetSearch, assetAccountFilter, scopeTypes, assetSort, mergeView]
  );
  const filteredSales = useMemo(() => {
    const keyword = normalizeAssetName(assetSearch);
    return transactions.filter(
      (item) =>
        isSale(item) &&
        item.transactionDate <= targetDate &&
        (assetAccountFilter === "all" || item.accountId === assetAccountFilter) &&
        (scopeTypes.length === 0 || (item.assetType !== null && scopeTypes.includes(item.assetType))) &&
        [item.assetName, item.ticker, item.accountName].some((text) => normalizeAssetName(text ?? "").includes(keyword))
    );
  }, [transactions, targetDate, assetSearch, assetAccountFilter, scopeTypes]);
  const soldAssets = useMemo(() => soldRows(filteredSales), [filteredSales]);
  const soldGain = useMemo(() => {
    const breakdown = buildRealizedCurrencyBreakdown(filteredSales);
    return { totalKrw: breakdown.totalGainKrw, ...realizedAmounts(breakdown) };
  }, [filteredSales]);
  const accountAssetCounts = useMemo(() => {
    const counts = new Map<string, number>();
    (summary?.assets ?? []).forEach((asset) => counts.set(asset.accountId, (counts.get(asset.accountId) ?? 0) + 1));
    return counts;
  }, [summary]);
  const accountValueById = useMemo(() => {
    const values = new Map<string, number>();
    (summary?.assets ?? []).forEach((asset) => values.set(asset.accountId, (values.get(asset.accountId) ?? 0) + asset.valueKrw));
    return values;
  }, [summary]);
  const accountCashById = useMemo(() => buildAccountCashSummaries(currentAssets), [currentAssets]);
  const latestUsdFxRate = useMemo(() => latestUsdFxRateFromAssets(currentAssets), [currentAssets]);
  const heldTypes = useMemo(
    () => [...assetScopes.financial.types, ...assetScopes.fixed.types].filter((type) => summary?.assets.some((asset) => asset.type === type)),
    [summary]
  );

  // One view for the types picked, or both halves of everything for the overview.
  useEffect(() => {
    if (!summary) return;
    let cancelled = false;
    const parts = [assetScopes.financial.types, assetScopes.fixed.types].filter((types) => types.some((type) => heldTypes.includes(type)));
    const wanted = scopeTypes.length > 0 ? [scopeTypes] : parts.length > 1 ? parts : [];
    Promise.all(wanted.map(async (types) => ({ types, ...(await fetchScope(summary.date, types)) })))
      .then((views) => !cancelled && setScopeViews(views))
      .catch((error) => !cancelled && setStatus(error instanceof Error ? error.message : "분류별 자산을 불러오지 못했습니다."));
    return () => {
      cancelled = true;
    };
  }, [summary, scopeTypes]);

  // What the overview and insights show. Until a new pick has loaded, the figures before it stay, under their own title.
  const scopeView = scopeTypes.length > 0 && scopeViews.length === 1 ? scopeViews[0] : null;
  const shownSummary = scopeView?.summary ?? summary;
  const shownTitle = scopeTitle(scopeView?.types ?? [], heldTypes);
  const shownHistory = useMemo(
    () => (scopeView ? historyPointsForRange(scopeView.history, scopeView.summary.date, range) : history),
    [scopeView, history, range]
  );
  const shownTransactions = useMemo(
    () => (scopeView ? transactions.filter((item) => item.assetType !== null && scopeView.types.includes(item.assetType)) : transactions),
    [scopeView, transactions]
  );
  const liquidityRatio = shownSummary?.liquidRatio ?? 0;

  const simulationResult = useMemo(
    () => buildSimulation(currentAssets, simulationIncomes, accounts, today, simulationEndDate),
    [currentAssets, simulationIncomes, accounts, simulationEndDate]
  );
  const overviewCurrencyBreakdown = useMemo(
    () => (shownSummary ? buildOverviewCurrencyBreakdown(shownSummary.assets, shownSummary.totalValueKrw, shownSummary.totalCostKrw) : null),
    [shownSummary]
  );
  const overviewMetricDetails = useMemo(
    () => (shownSummary ? buildSummaryMetricDetails(shownSummary, shownTransactions, targetDate) : new Map<string, MetricDetail>()),
    [shownSummary, shownTransactions, targetDate]
  );
  const activeOverviewDetail = activeOverviewMetric ? overviewMetricDetails.get(activeOverviewMetric) ?? null : null;
  const totalIncomeDetail = overviewMetricDetails.get("total-income");
  const shownAssets = shownSummary?.assets ?? [];
  const isNativeView = !showKrwForUsd && shownSummary !== null;
  const overviewMetrics: MetricTile[] = [
    {
      key: "liquid",
      detailKey: "liquid",
      detailViews: { liquid: "현금화 가능", locked: "제한 자산" },
      title: "현금화 가능",
      value: isNativeView ? <CurrencyAmount amounts={assetAmounts(shownAssets.filter((asset) => asset.isLiquidByDate), "value")} /> : compactKrw(shownSummary?.liquidValueKrw ?? 0),
      detail: `전체의 ${formatPercent(liquidityRatio)} · 제한 ${
        isNativeView ? currencyText(assetAmounts(shownAssets.filter((asset) => !asset.isLiquidByDate), "value")) : compactKrw(shownSummary?.lockedValueKrw ?? 0)
      }`,
      icon: <CircleDollarSign />,
      disabled: !shownSummary
    },
    {
      key: "total-income",
      detailKey: "total-income",
      detailViews: { "total-income": "구성", unrealized: "평가", realized: "실현", dividend: "배당" },
      title: "누적 손익",
      value: isNativeView ? (
        <CurrencyAmount amounts={addAmounts((totalIncomeDetail?.rows ?? []).map((row) => row.native?.amounts ?? {}))} signed />
      ) : (
        compactSignedKrw(shownSummary?.totalIncomeKrw ?? 0)
      ),
      detail: isNativeView
        ? `환율 손익 ${compactSignedKrw(totalIncomeDetail?.exchangeGainKrw ?? 0)} 별도 · 모두 원화로 ${compactSignedKrw(shownSummary.totalIncomeKrw)}`
        : overviewTotalIncomeDetail(shownSummary),
      icon: <LineChart />,
      tone: (shownSummary?.totalIncomeKrw ?? 0) >= 0 ? "positive" : "negative",
      disabled: !shownSummary
    },
    {
      key: "total-cost",
      detailKey: "total-cost",
      title: "원금",
      value: isNativeView ? <CurrencyAmount amounts={assetAmounts(shownAssets, "cost")} /> : compactKrw(shownSummary?.totalCostKrw ?? 0),
      detail: "지금 보유한 자산의 매수 원가",
      icon: <WalletCards />,
      disabled: !shownSummary
    }
  ];
  const dayChange = shownSummary?.dayChange ?? null;
  const dayChangeKrw = dayChange ? dayChange.priceKrw + dayChange.fxKrw : null;
  const movers = mergedMovers(dayChange?.movers ?? [], shownAssets).slice(0, 3);
  const monthChange = shownSummary ? assetChange(shownSummary, scopeView?.history ?? comparisonHistory, "1m") : null;
  const investmentLabels = investmentTypes.filter((type) => shownSummary?.assets.some((asset) => asset.type === type)).map((type) => assetLabels[type]);
  const holdingRate = (shownSummary && (investmentLabels.length > 0 ? investmentReturnRate(shownSummary.assets) : shownSummary.totalGainRate)) ?? null;
  const todos = shownSummary ? overviewTodos(shownSummary.assets, targetDate) : [];
  const editingAssetPurchases = editingAssetId
    ? transactions.filter((item) => item.transactionType === "buy" && item.assetId !== null && editingAssetLotIds.includes(item.assetId))
    : [];
  const isDateTab = tab === "overview" || tab === "insights" || tab === "assets";
  const isRefreshBusy = isRefreshing || isHistoryUpdating;
  const openAccounts = accounts.filter((account) => !account.archivedAt);
  const archivedAccounts = accounts.filter((account) => account.archivedAt);

  useEffect(() => {
    writeSimulationStorage({
      range: simulationRange,
      endDate: simulationEndDate,
      incomes: simulationIncomes
    });
  }, [simulationRange, simulationEndDate, simulationIncomes]);

  useEffect(() => {
    void loadSimulationIncomes();
  }, []);

  useEffect(() => {
    setFieldErrors({});
  }, [tab, isTradePanelOpen, transactionMode, editingAssetId, editingTransactionId, editingAccountId, editingSimulationIncomeId]);

  function changeAccountForm(form: AccountForm) {
    setAccountForm(form);
    setFieldErrors({});
  }

  async function archiveAccount(account: Account, archived: boolean) {
    try {
      setStatus("");
      await setAccountArchived(account.id, archived);
      if (editingAccountId === account.id) resetAccountForm();
      setFeedback(archived ? `계좌 "${account.name}" 보관 완료. 거래 기록과 손익은 그대로 남습니다.` : `계좌 "${account.name}" 보관 해제 완료`);
      await load(undefined, { refreshLatest: true, allowCachedData: false });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "계좌를 보관하지 못했습니다.");
    }
  }

  async function submitAccount(event: FormEvent) {
    event.preventDefault();
    const errors: FieldErrors = {};
    if (!accountForm.name.trim()) errors.accountName = "계좌명을 입력해 주세요.";
    const cashKrw = parseAccountCashAmount(accountForm.cashKrw);
    if (!cashKrw.ok) errors.cashKrw = "0 이상의 숫자로 입력해 주세요.";
    const cashUsd = parseAccountCashAmount(accountForm.cashUsd);
    if (!cashUsd.ok) errors.cashUsd = "0 이상의 숫자로 입력해 주세요.";
    if (accountForm.liquidityRestricted && !accountForm.liquidityUnlockDate) errors.accountUnlockDate = "해지 가능일을 입력해 주세요.";
    setFieldErrors(errors);
    setFeedback("");
    if (!cashKrw.ok || !cashUsd.ok || Object.keys(errors).length > 0) {
      return;
    }
    if (accountForm.liquidityRestricted && !accountForm.liquidityUnlockDate) {
      setFeedback("");
      setStatus("현금화 제한 계좌는 해지 가능일을 입력해 주세요.");
      return;
    }
    try {
      setFeedback("");
      setStatus("");
      setIsSavingAccount(true);
      let cashUsdFxRateToKrw = editingAccountId
        ? accountCashById.get(editingAccountId)?.cashUsdFxRateToKrw ?? latestUsdFxRate
        : latestUsdFxRate;
      if (cashUsd.value > 0 && (!cashUsdFxRateToKrw || cashUsdFxRateToKrw <= 1)) {
        const rate = await fetchUsdKrwRate();
        cashUsdFxRateToKrw = rate.rate;
      }
      const accountInput = accountInputFromForm(accountForm, cashKrw.value, cashUsd.value, cashUsdFxRateToKrw);
      const account = editingAccountId
        ? await updateAccount(editingAccountId, accountInput)
        : await createAccount(accountInput);
      resetAccountForm();
      setFeedback(`계좌 "${account.name}" ${editingAccountId ? "수정" : "등록"} 완료`);
      await load(account.id, { refreshLatest: true, allowCachedData: false });
    } catch (error) {
      setFieldErrors({ accountForm: error instanceof Error ? error.message : "계좌를 저장하지 못했습니다." });
    } finally {
      setIsSavingAccount(false);
    }
  }

  async function submitAsset(event: FormEvent) {
    event.preventDefault();
    const { form: numericForm, errors } = checkAssetForm(transactionMode, assetForm, editingAssetPurchases.length > 0);
    if (isLoadingFx) errors.assetForm = "환율을 조회하고 있습니다. 잠시 후 다시 저장해 주세요.";
    setFieldErrors(errors);
    setFeedback("");
    if (Object.keys(errors).length > 0) return;

    const isNewTrade = !editingTransactionId && !editingAssetId;
    if (isNewTrade && transactions.some((item) => isSameTrade(item, transactionMode, numericForm))) {
      if (!window.confirm("같은 날짜, 같은 금액의 거래가 이미 있습니다. 한 번 더 등록할까요?")) return;
    }

    try {
      setFeedback("");
      setStatus("");
      setIsSavingAsset(true);
      const transactionPayload =
        transactionMode === "buy"
          ? buyTransactionPayload(numericForm)
          : transactionMode === "sell"
            ? sellTransactionPayload(numericForm)
            : dividendTransactionPayload(numericForm);

      if (editingTransactionId) {
        const saved = await withCashConfirmation((externalDeposit) =>
          updateTransaction(editingTransactionId, { ...transactionPayload, externalDeposit })
        );
        if (!saved) return;
      } else if (editingAssetId && transactionMode === "buy") {
        if (editingAssetLotIds.length > 1) {
          await updateAggregateAssetLinkage(numericForm);
        } else {
          const payload = assetPayload(numericForm);
          const saved = await withCashConfirmation((externalDeposit) => updateAsset(editingAssetId, { ...payload, externalDeposit }));
          if (!saved) return;
        }
      } else {
        const saved = await withCashConfirmation((externalDeposit) => createTransaction({ ...transactionPayload, externalDeposit }));
        if (!saved) return;
      }
      setAssetForm(emptyAssetForm);
      setEditingAssetId(null);
      setEditingAssetLotIds([]);
      setEditingTransactionId(null);
      setIsTradePanelOpen(false);
      setFeedback(editingAssetId ? "자산 정보 수정 완료" : `${transactionLabels[transactionMode]} ${editingTransactionId ? "기록 수정" : "등록"} 완료`);
      await load(undefined, { refreshLatest: true, allowCachedData: false });
      // A stock held for the first time still shows the price paid; fetch the real one.
      if (transactionMode === "buy" && numericForm.ticker && !numericForm.currentValue) void refreshAll();
    } catch (error) {
      setFieldErrors({ assetForm: error instanceof Error ? error.message : "자산을 저장하지 못했습니다." });
    } finally {
      setIsSavingAsset(false);
    }
  }

  async function removeAsset(asset: AssetValuation) {
    const purchases = transactions.filter((item) => item.transactionType === "buy" && item.assetId === asset.id);
    const details = [
      purchases.length > 0 ? "매수 기록도 함께 삭제됩니다." : "",
      purchases.some((item) => item.affectsCash) ? "매수에 쓴 현금은 계좌로 돌아갑니다." : ""
    ].filter(Boolean);
    if (!window.confirm([`"${asset.name}" 자산을 삭제할까요?`, ...details].join("\n"))) return;
    try {
      setStatus("");
      await deleteAsset(asset.id);
      setFeedback(`자산 "${asset.name}" 삭제 완료`);
      await load(undefined, { refreshLatest: true, allowCachedData: false });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "자산을 삭제하지 못했습니다.");
    }
  }

  async function removeAccount(account: Account) {
    const accountTransactions = transactions.filter((item) => item.accountId === account.id);
    const incomeKrw = accountTransactions.reduce((sum, item) => sum + item.realizedGainKrw + item.dividendIncomeKrw, 0);
    const assetCount = currentAssets.filter((item) => item.accountId === account.id).length;
    const message = [
      `"${account.name}" 계좌를 완전히 삭제할까요? 되돌릴 수 없습니다.`,
      `함께 삭제: 보유 자산 ${assetCount.toLocaleString("ko-KR")}개, 거래 기록 ${accountTransactions.length.toLocaleString("ko-KR")}건, 실현손익·배당 ${formatSignedKrw(incomeKrw)}`,
      "기록을 남기려면 취소하고 보관을 사용하세요."
    ].join("\n");
    if (!window.confirm(message)) return;
    try {
      setStatus("");
      await deleteAccount(account.id);
      setFeedback(`계좌 "${account.name}" 삭제 완료`);
      if (editingAccountId === account.id) resetAccountForm();
      await load(undefined, { refreshLatest: true, allowCachedData: false });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "계좌를 삭제하지 못했습니다.");
    }
  }

  async function searchTickerCandidates() {
    if (assetForm.name.trim().length < 2) {
      setTickerResults(null);
      return;
    }

    try {
      setIsSearchingTickers(true);
      const result = await searchTickers(assetForm.name);
      setTickerResults(result.results);
    } catch (error) {
      setTickerResults(null);
      setStatus(error instanceof Error ? error.message : "티커를 검색하지 못했습니다.");
    } finally {
      setIsSearchingTickers(false);
    }
  }

  function selectTicker(ticker: TickerSearchResult) {
    // Something already held keeps the name and type it was given before.
    const held = positions.find((position) => position.ticker?.toUpperCase() === ticker.symbol.toUpperCase() && position.market === ticker.market);
    const isKrw = ticker.currency === "KRW";
    setAssetForm((current) => ({
      ...current,
      ticker: ticker.symbol,
      name: held?.name ?? ticker.name,
      type: held?.type ?? (current.type === "cash" || isFixedType(current.type) ? "stock" : current.type),
      currentValue: held?.currentValue?.toString() ?? "",
      market: ticker.market,
      currency: ticker.currency,
      maturityCurrency: ticker.currency,
      purchaseFxRateToKrw: isKrw ? "1" : current.purchaseFxRateToKrw,
      fxRateToKrw: isKrw ? "1" : current.fxRateToKrw,
      maturityFxRateToKrw: isKrw ? "1" : current.maturityFxRateToKrw
    }));
    setTickerResults(null);
  }

  async function syncUsdRates(keepPurchaseRate: boolean, isCancelled: () => boolean) {
    try {
      const [purchaseRate, currentRate] = await Promise.all([
        keepPurchaseRate ? null : fetchUsdKrwRate(assetForm.valuationDate),
        fetchUsdKrwRate()
      ]);
      if (isCancelled()) return;
      setAssetForm((current) => {
        if (current.market !== "us" || current.currency !== "USD") {
          return current;
        }

        return {
          ...current,
          purchaseFxRateToKrw: purchaseRate ? Math.round(purchaseRate.rate * 100) / 100 + "" : current.purchaseFxRateToKrw,
          fxRateToKrw: Math.round(currentRate.rate * 100) / 100 + "",
          maturityFxRateToKrw: current.type === "bond" && !(originalFx && Number(current.maturityFxRateToKrw) > 1) ? Math.round(currentRate.rate * 100) / 100 + "" : current.maturityFxRateToKrw
        };
      });
    } catch (error) {
      if (!isCancelled()) setStatus(error instanceof Error ? error.message : "환율을 불러오지 못했습니다.");
    } finally {
      if (!isCancelled()) setIsLoadingFx(false);
    }
  }

  /** The rates fill themselves in, so they do not count as something typed. */
  function typedForm(form: AssetForm) {
    return JSON.stringify({ ...form, fxRateToKrw: "", purchaseFxRateToKrw: "", maturityFxRateToKrw: "" });
  }

  function confirmDiscard() {
    if (!isTradePanelOpen) return true;
    const isDirty = isCashEntry ? isCashDirtyRef.current : typedForm(assetForm) !== openedFormRef.current;
    return !isDirty || window.confirm("입력하던 내용이 사라집니다. 계속할까요?");
  }

  function openForm(form: AssetForm) {
    openedFormRef.current = typedForm(form);
    isCashDirtyRef.current = false;
    setIsCashEntry(false);
    setAssetForm(form);
    setIsTradePanelOpen(true);
  }

  function startAssetEdit(shownAsset: AssetValuation) {
    if (!confirmDiscard()) return;
    const shownLotIds = shownAsset.lotIds ?? [shownAsset.id];
    const asset = aggregateAssetRows(currentAssets).find((item) => (item.lotIds ?? [item.id]).some((id) => shownLotIds.includes(id)));
    if (!asset) {
      setStatus("지금은 보유하지 않은 자산이라 수정할 수 없습니다. 거래내역에서 확인해 주세요.");
      return;
    }
    const lotIds = asset.lotIds ?? [asset.id];
    const lots = currentAssets.filter((item) => lotIds.includes(item.id));
    originalFxRef.current =
      asset.currency === "USD" ? { date: asset.valuationDate, rate: asset.purchaseFxRateToKrw.toString() } : null;
    setTransactionMode("buy");
    setTickerResults(null);
    setEditingAssetId(asset.id);
    setEditingAssetLotIds(lotIds);
    setEditingTransactionId(null);
    openForm(formFromAsset(asset, lots.length > 0 ? lots : [asset]));
    setTab("assets");
    requestTradePanelFocus();
  }

  async function updateAggregateAssetLinkage(form: AssetForm) {
    const lots = currentAssets.filter((asset) => editingAssetLotIds.includes(asset.id));
    if (lots.length !== editingAssetLotIds.length) {
      throw new Error("합산 자산의 개별 lot 정보를 찾지 못했습니다.");
    }

    const updateSaleRestriction = hasSaleRestrictionFormChanged(lots, form);

    await updateAssets(lots.map((asset) => ({ id: asset.id, ...assetLinkagePayload(asset, form, updateSaleRestriction) })));
  }

  function startTransactionEdit(transaction: AssetTransaction) {
    if (transaction.transactionType === "maturity") {
      setStatus("만기 상환 거래는 삭제로 되돌린 뒤 채권 정보를 수정할 수 있습니다.");
      return;
    }
    if (transaction.transactionType === "deposit") {
      setStatus("입금·출금·이체·환전 기록은 수정할 수 없습니다. 삭제한 뒤 다시 기록해 주세요.");
      return;
    }
    if (!confirmDiscard()) return;
    originalFxRef.current =
      transaction.currency === "USD" ? { date: transaction.transactionDate, rate: transaction.fxRateToKrw.toString() } : null;
    setEditingAssetId(null);
    setEditingAssetLotIds([]);
    setEditingTransactionId(transaction.id);
    setTransactionMode(transaction.transactionType);
    openForm(formFromTransaction(transaction, positions, accounts, currentAssets));
    setTickerResults(null);
    setTab("assets");
    requestTradePanelFocus();
  }

  async function removeTransaction(transaction: AssetTransaction) {
    const message = isZeroQuantityTrade(transaction)
      ? `${transactionLabels[transaction.transactionType]} 0주 거래를 삭제할까요? 삭제 후 요약과 자산 데이터를 다시 불러옵니다.`
      : `${transactionLabel(transaction)} 거래를 삭제할까요?${transaction.affectsCash ? " 계좌 현금도 함께 되돌립니다." : ""}`;
    if (!window.confirm(message)) return;
    try {
      setStatus("");
      const deleted =
        transaction.transactionType === "deposit"
          ? await deleteTransaction(transaction.id).then(() => true)
          : await withCashConfirmation((externalDeposit) => deleteTransaction(transaction.id, externalDeposit));
      if (!deleted) return;
      if (editingTransactionId === transaction.id) {
        setEditingTransactionId(null);
        setAssetForm(emptyAssetForm);
      }
      setFeedback("거래 삭제 완료");
      await load(undefined, { refreshLatest: true, allowCachedData: false });
      // Shares that are held again may carry the price of the day they were sold.
      if (transaction.transactionType === "sell" && transaction.ticker) void refreshAll();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "거래를 삭제하지 못했습니다.");
    }
  }

  function startAccountEdit(account: Account) {
    const cash = accountCashById.get(account.id);
    setEditingAccountId(account.id);
    setAccountForm({
      name: account.name,
      institution: account.institution ?? "",
      iconKey: accountIconOptionFor(account.iconKey).key,
      cashKrw: cashInputValue(cash?.cashKrw ?? 0),
      cashUsd: cashInputValue(cash?.cashUsd ?? 0),
      liquidityRestricted: account.liquidityRestricted,
      liquidityUnlockDate: account.liquidityUnlockDate ?? "",
      liquidityRestrictionReason: account.liquidityRestrictionReason ?? ""
    });
    setIsAccountFormOpen(true);
  }

  function resetAssetForm() {
    setEditingAssetId(null);
    setEditingAssetLotIds([]);
    setEditingTransactionId(null);
    setAssetForm(emptyAssetForm);
  }

  function openNewTrade(mode: TransactionMode = "buy", held?: AssetPosition) {
    if (!confirmDiscard()) return;
    setTransactionMode(mode);
    setEditingAssetId(null);
    setEditingAssetLotIds([]);
    setEditingTransactionId(null);
    // The app may have been open since yesterday.
    const blank = { ...emptyAssetForm, valuationDate: localDateString(), liquidFrom: localDateString() };
    openForm(held ? formForHeldAsset(mode, blank, held) : blank);
    setTickerResults(null);
    requestTradePanelFocus();
  }

  function openTradeFor(mode: TransactionMode, asset: AssetValuation) {
    const lotIds = asset.lotIds ?? [asset.id];
    const held = positions.find((position) => position.lotIds.some((id) => lotIds.includes(id)));
    if (held) openNewTrade(mode, held);
    else setStatus("지금은 보유하지 않은 자산입니다. 거래 등록에서 기록해 주세요.");
  }

  function finishCashFlow(message: string) {
    setFeedback(message);
    void load(undefined, { refreshLatest: true, allowCachedData: false });
  }

  function openNewAccount() {
    resetAccountForm();
    setIsAccountFormOpen(true);
  }

  function resetAccountForm() {
    setIsAccountFormOpen(false);
    setEditingAccountId(null);
    setAccountForm(emptyAccountForm());
  }

  function changeSimulationRange(nextRange: string) {
    const parsedRange = nextRange as SimulationRange;
    setSimulationRange(parsedRange);
    if (parsedRange !== "custom") {
      setSimulationEndDate(simulationEndDateForRange(parsedRange, today));
    }
  }

  async function loadSimulationIncomes() {
    try {
      const stored = readSimulationStorage().incomes;
      const dbIncomes = await fetchSimulationIncomes();
      if (dbIncomes.length > 0) {
        setSimulationIncomes(dbIncomes);
        return;
      }

      if (stored.length === 0) {
        setSimulationIncomes([]);
        return;
      }

      const migrated: SimulationIncome[] = [];
      for (const income of stored) {
        migrated.push(await createSimulationIncome(simulationIncomeInputFromIncome(income)));
      }
      setSimulationIncomes(migrated);
      setFeedback("기존 시뮬레이션 입력값을 DB로 옮겼습니다.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "시뮬레이션 입력값을 불러오지 못했습니다.");
    }
  }

  async function addSimulationIncome(type: SimulationIncomeType, event: FormEvent) {
    event.preventDefault();
    const form = type === "monthly" ? monthlyIncomeForm : oneTimeIncomeForm;
    const editingIncome = editingSimulationIncomeId
      ? simulationIncomes.find((income) => income.id === editingSimulationIncomeId) ?? null
      : null;
    const { form: numericForm, errors: amountErrors } = normalizeNumberFields({ amount: form.amount }, { amount: "금액" });
    const amountKrw = Number(numericForm.amount);
    const errors: FieldErrors = {};
    if (!form.name.trim()) errors[`${type}Name`] = "이름을 입력해 주세요.";
    if (amountErrors.amount || amountKrw <= 0) errors[`${type}Amount`] = amountErrors.amount ?? "0원보다 큰 금액을 입력해 주세요.";
    if (!form.startDate) errors[`${type}StartDate`] = type === "monthly" ? "시작일을 입력해 주세요." : "입금 예정일을 입력해 주세요.";
    if (type === "monthly" && !form.repeatsIndefinitely && (!form.endDate || form.endDate < form.startDate)) {
      errors.monthlyEndDate = form.endDate ? "종료일은 시작일 이후여야 합니다." : "종료일을 입력하거나 계속 반복을 켜 주세요.";
    }
    if (form.availability === "unlock_date" && !form.unlockDate) errors[`${type}UnlockDate`] = "해제일을 입력해 주세요.";
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setStatus("");
    setFeedback("");
    try {
      const input = simulationIncomeInputFromForm(type, form, Math.round(amountKrw));
      const savedIncome = editingIncome
        ? await updateSimulationIncome(editingIncome.id, input)
        : await createSimulationIncome(input);
      setSimulationIncomes((current) =>
        editingIncome
          ? current.map((income) => (income.id === editingIncome.id ? savedIncome : income))
          : [...current, savedIncome]
      );
      if (type === "monthly") {
        setMonthlyIncomeForm(emptyMonthlyIncomeForm());
      } else {
        setOneTimeIncomeForm(emptyOneTimeIncomeForm());
      }
      setEditingSimulationIncomeId(null);
      setFeedback(editingIncome ? "시뮬레이션 수입 수정 완료" : "시뮬레이션 수입 추가 완료");
    } catch (error) {
      setFieldErrors({ simulationForm: error instanceof Error ? error.message : "예상 수입을 저장하지 못했습니다." });
    }
  }

  async function removeSimulationIncome(id: string) {
    const income = simulationIncomes.find((item) => item.id === id) ?? null;
    if (typeof window !== "undefined" && income && !window.confirm(`${income.name} 입력값을 삭제할까요?`)) {
      return;
    }

    try {
      setStatus("");
      await deleteSimulationIncome(id);
      setSimulationIncomes((current) => current.filter((income) => income.id !== id));
      if (editingSimulationIncomeId === id) {
        cancelSimulationIncomeEdit();
      }
      setFeedback("시뮬레이션 수입 삭제 완료");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "시뮬레이션 수입을 삭제하지 못했습니다.");
    }
  }

  function startSimulationIncomeEdit(income: SimulationIncome) {
    setEditingSimulationIncomeId(income.id);
    setStatus("");
    if (income.type === "monthly") {
      setMonthlyIncomeForm(formFromSimulationIncome(income));
    } else {
      setOneTimeIncomeForm(formFromSimulationIncome(income));
    }
  }

  function cancelSimulationIncomeEdit() {
    const editingIncome = editingSimulationIncomeId
      ? simulationIncomes.find((income) => income.id === editingSimulationIncomeId) ?? null
      : null;
    if (editingIncome?.type === "one_time") {
      setOneTimeIncomeForm(emptyOneTimeIncomeForm());
    } else {
      setMonthlyIncomeForm(emptyMonthlyIncomeForm());
    }
    setEditingSimulationIncomeId(null);
  }

  const refreshLabel = isRefreshing ? "갱신 중" : isHistoryUpdating ? "불러오는 중" : "새로고침";
  const priceAge = lastPriceAt ? priceAgeText(lastPriceAt, now) : "";

  return (
    <StockProvider assets={currentAssets} transactions={transactions}>
    <main className="appShell">
      <header className={isDateTab ? "appHeader hasControls" : "appHeader"}>
        <div className="appHeaderBrand">
          <span className="brandMark" aria-hidden="true">
            <Activity size={18} />
          </span>
          <h1>자산 대시보드</h1>
        </div>
        <div className="appHeaderActions">
          {isDateTab && (
            <div className="headerDate">
              <DateField
                label="기준일"
                isLabelHidden
                value={targetDate}
                onChange={changeTargetDate}
              />
            </div>
          )}
          {(tab === "overview" || tab === "assets") && (
            <Segmented
              label="표시 통화 기준"
              layout="hug"
              options={{ native: "통화별", krw: "원화" }}
              value={overviewCurrencyView}
              onChange={(value) => {
                setOverviewCurrencyView(value as RealizedGainCurrencyView);
                writeChoice("currency-view", value);
              }}
            />
          )}
          <Button
            className="headerRefreshButton"
            label={[refreshLabel, priceAge].filter(Boolean).join(" ")}
            variant="secondary"
            isDisabled={isRefreshBusy}
            onClick={() => void refreshAll()}
            icon={<RefreshCw size={18} aria-hidden="true" />}
          >
            <span>
              <b>{refreshLabel}</b> {priceAge && <small>{priceAge}</small>}
            </span>
          </Button>
        </div>
      </header>

      <div className="noticeStack">
        {status && <Notice message={status} onDismiss={() => setStatus("")} />}
        {feedback && <Notice message={feedback} tone="success" onDismiss={() => setFeedback("")} />}
      </div>

      {(tab === "overview" || tab === "insights" || tab === "assets") && heldTypes.length > 1 && (
        <ScopeControl held={heldTypes} value={scopeTypes} onChange={changeScope} />
      )}

      {tab === "overview" && (
        <>
          <section className="heroCard">
            <div className="heroPrimary">
              <div className="heroAssetTotal">
                <span>{shownTitle}</span>
                <strong>{formatKrw(shownSummary?.totalValueKrw ?? 0)}</strong>
                {isNativeView && overviewCurrencyBreakdown && <CurrencyAmount amounts={breakdownAmounts(overviewCurrencyBreakdown, "value")} />}
              </div>
              <dl className="heroReturns">
                <div>
                  <dt>직전 거래일 대비</dt>
                  <dd className={gainClass(dayChangeKrw ?? 0)}>{dayChangeKrw === null ? "-" : compactSignedKrw(dayChangeKrw)}</dd>
                </div>
                <div>
                  <dt>최근 1개월</dt>
                  <dd className={gainClass(monthChange?.profitKrw ?? 0)}>
                    {monthChange ? compactSignedKrw(monthChange.profitKrw) : "-"}
                    {monthChange && <small>{formatSignedPercent(monthChange.profitRate)}</small>}
                  </dd>
                </div>
                <div>
                  <dt>보유 수익률</dt>
                  <dd className={gainClass(holdingRate ?? 0)}>{formatSignedPercent(holdingRate)}</dd>
                </div>
              </dl>
              {!scopeView && scopeViews.length > 1 && (
                <dl className="heroScopes">
                  {scopeViews.map((view) => {
                    const change = assetChange(view.summary, view.history, "1m");
                    return (
                      <div key={view.types.join()}>
                        <dt>{scopeTitle(view.types, heldTypes)}</dt>
                        <dd>
                          {compactKrw(view.summary.totalValueKrw)}
                          {change && <small className={gainClass(change.profitKrw)}>1개월 {formatSignedPercent(change.profitRate)}</small>}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
              <small>{isNativeView && "총자산과 변화, 수익률은 달러 자산을 원화로 환산한 값입니다. "}손익은 환율 변화까지 포함합니다.{investmentLabels.length > 0 && ` 보유 수익률은 ${investmentLabels.join("·")} 기준입니다.`}</small>
            </div>
          </section>

          <div className="overviewHighlights">
            <section className="panel">
              <h2>챙길 일</h2>
              {todos.length === 0 && <span className="emptyText">반년 안에 챙길 일이 없습니다.</span>}
              {todos.map((todo) => (
                <div className={todo.isUrgent ? "riskInsightItem warning" : "riskInsightItem"} key={todo.key}>
                  <strong>{todo.title}</strong>
                  <span>{todo.detail}</span>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>많이 움직인 종목</h2>
              {movers.length === 0 && <span className="emptyText">직전 거래일과 비교할 시세가 없습니다.</span>}
              {movers.map((mover) => (
                <StockButton className="performanceRow" key={mover.key} name={mover.name} tickers={mover.tickers}>
                  <span>
                    <strong>{mover.name}</strong>
                  </span>
                  <span>
                    <b className={gainClass(mover.changeKrw)}>{isNativeView && mover.changeUsd !== null ? formatSignedUsd(mover.changeUsd) : compactSignedKrw(mover.changeKrw)}</b>
                    <em className={gainClass(mover.changeKrw)}>{formatSignedPercent(mover.rate)}</em>
                  </span>
                </StockButton>
              ))}
            </section>
          </div>

          <MetricGrid
            className="metricGrid"
            ariaLabel="자산 지표"
            metrics={overviewMetrics}
            activeMetric={activeOverviewMetric}
            activeDetail={activeOverviewDetail}
            detailPanelIdPrefix="overview-metric-detail"
            currencyView={overviewCurrencyView}
            onToggle={toggleOverviewMetric}
            onClose={() => setActiveOverviewMetric(null)}
          />

          <section className="panel analysisPanel">
            <div className="sectionHeader">
              <div>
                <h2>자산 분석</h2>
                <span>분류를 누르면 세부 종목을 보여 줍니다.</span>
              </div>
            </div>
            {overviewCurrencyBreakdown && <CurrencyComposition breakdown={overviewCurrencyBreakdown} />}
            <AllocationAnalysis
              items={shownSummary?.byTypeDetails ?? []}
              assets={shownSummary?.assets ?? []}
              labels={assetLabels}
              currencyView={overviewCurrencyView}
            />
          </section>

          <section className="panel chartPanel">
            <div className="sectionHeader">
              <div>
                <h2>기간별 추이</h2>
                <span>{isNativeView && "달러 자산은 원화로 환산합니다. "}세로축은 변화가 보이도록 맞춰, 0부터 시작하지 않을 수 있습니다.</span>
              </div>
              <div className="sectionControls trendControls">
                <Segmented label="추이 보기 방식" options={{ total: "평가액", liquid: "현금화 가능", table: "표" }} value={trendView} onChange={setTrendView} />
                <Segmented label="추이 기간" options={rangeLabels} value={range} onChange={changeRange} />
              </div>
            </div>
            {trendView !== "table" ? (
              <TimelineChart points={shownHistory} figure={trendView === "liquid" ? "liquidValueKrw" : "totalValueKrw"} basisDate={targetDate} isUpdating={isHistoryUpdating} />
            ) : (
              <LiquidityReleaseTable assets={shownSummary?.assets ?? []} points={shownHistory} />
            )}
          </section>

          <section className="panel">
            <div className="sectionHeader">
              <div>
                <h2>계좌 구분</h2>
                <span>계좌를 누르면 보유 종목을 보여 줍니다.</span>
              </div>
            </div>
            <AccountBreakdownList items={shownSummary?.byAccountDetails ?? []} assets={shownSummary?.assets ?? []} currencyView={overviewCurrencyView} />
          </section>
        </>
      )}

      {tab === "insights" && (
        <ComparisonDashboardView
          summary={shownSummary}
          history={scopeView?.history ?? comparisonHistory}
          transactions={shownTransactions}
          title={shownTitle}
          mergeView={mergeView}
          onMergeViewChange={changeMergeView}
        />
      )}

      {tab === "assets" && (
        <>
          <section className="assetWorkspace">
            <div className="sectionHeader">
              <div>
                <h2>자산 목록</h2>
                <span>
                  {assetListView === "sold" ? (
                    `${soldAssets.length}개 · 매도·만기 ${filteredSales.length}건`
                  ) : (
                    <>
                      {filteredAssets.length}개
                      {(summary?.assets.length ?? 0) > displayedAssets.length ? ` · 매수 ${summary?.assets.length ?? 0}건` : ""}
                    </>
                  )}
                </span>
              </div>
              <Button label="거래 등록" variant="primary" onClick={() => openNewTrade("buy")} icon={<Plus size={17} />} />
            </div>

            <Segmented label="자산 목록 종류" options={{ held: "보유 중", sold: "매도·실현손익" }} value={assetListView} onChange={setAssetListView} />
            <div className="assetToolbar">
              <TextInput
                label="자산 검색"
                isLabelHidden
                htmlName="assetSearch"
                type="search"
                hasClear
                startIcon={<Search size={16} />}
                placeholder="자산, 계좌, 티커 검색"
                value={assetSearchInput}
                onChange={(value) => {
                  setAssetSearchInput(value);
                  setAssetSearch(value);
                }}
              />
              {assetListView === "held" && (
                <Selector
                  label="정렬"
                  isLabelHidden
                  htmlName="assetSort"
                  value={assetSort}
                  options={labelOptions(assetSortLabels)}
                  onChange={(value) => setAssetSort(value as AssetSort)}
                />
              )}
              <Selector
                label="계좌 필터"
                isLabelHidden
                htmlName="assetAccountFilter"
                value={assetAccountFilter}
                options={[{ value: "all", label: "전체 계좌" }, ...accounts.map((account) => ({ value: account.id, label: account.name }))]}
                onChange={setAssetAccountFilter}
              />
            </div>
            {assetListView === "held" && <Segmented label="여러 계좌에 있는 종목" options={mergeViewLabels} value={mergeView} onChange={(value) => changeMergeView(value as MergeView)} />}
            {isTradePanelOpen && (
              <section className="panel tradeEntryPanel" ref={tradePanelRef}>
                <div className="sectionHeader">
                  <div>
                    <h2>{editingAssetId ? "자산 정보 수정" : editingTransactionId ? `${transactionLabels[transactionMode]} 기록 수정` : "거래 등록"}</h2>
                    <span>
                      {editingAssetId
                        ? "보유 자산의 이름, 분류, 시세 연결, 매도 제한을 고칩니다."
                        : editingTransactionId
                          ? "저장한 거래를 고치면 보유 수량과 계좌 현금도 다시 계산됩니다."
                          : "매수, 매도, 배당, 입출금을 기록합니다."}
                    </span>
                  </div>
                  <Button
                    label="닫기"
                    variant="secondary"
                    onClick={() => {
                      if (!confirmDiscard()) return;
                      resetAssetForm();
                      setIsTradePanelOpen(false);
                    }}
                  />
                </div>
                {!editingAssetId && !editingTransactionId && (
                  <Segmented
                    label="거래 유형"
                    options={tradeTabLabels}
                    value={isCashEntry ? "cash" : transactionMode}
                    onChange={(value) => {
                      if (value === (isCashEntry ? "cash" : transactionMode)) return;
                      if (value !== "cash") return openNewTrade(value as TransactionMode);
                      if (!confirmDiscard()) return;
                      isCashDirtyRef.current = false;
                      setIsCashEntry(true);
                    }}
                  />
                )}
                {isCashEntry ? (
                  <CashFlowForm
                    accounts={accounts}
                    cashByAccount={accountCashById}
                    onDirty={(isDirty) => {
                      isCashDirtyRef.current = isDirty;
                    }}
                    onSaved={(message) => {
                      setIsTradePanelOpen(false);
                      setIsCashEntry(false);
                      finishCashFlow(message);
                    }}
                  />
                ) : (
                  <AssetFormView
                    accounts={accounts}
                    assets={currentAssets}
                    positions={positions}
                    mode={transactionMode}
                    form={assetForm}
                    isSaving={isSavingAsset}
                    isSearchingTickers={isSearchingTickers}
                    isLoadingFx={isLoadingFx}
                    tickerResults={tickerResults}
                    isAssetEdit={editingAssetId !== null}
                    editingTransaction={transactions.find((item) => item.id === editingTransactionId) ?? null}
                    transactions={transactions}
                    cashByAccount={accountCashById}
                    purchases={editingAssetPurchases}
                    errors={fieldErrors}
                    onEditPurchase={startTransactionEdit}
                    onChange={(form) => {
                      setAssetForm(form);
                      setFieldErrors({});
                    }}
                    onSearchTicker={() => void searchTickerCandidates()}
                    onSelectTicker={selectTicker}
                    isAggregateAssetEdit={editingAssetLotIds.length > 1 && transactionMode === "buy"}
                    onSubmit={submitAsset}
                  />
                )}
              </section>
            )}
            {assetListView === "sold" ? (
              <>
                {filteredSales.length > 0 && (
                  <div className="soldTotal">
                    <span>실현손익 합계</span>
                    <b className={showKrwForUsd ? gainClass(soldGain.totalKrw) : ""}>
                      {showKrwForUsd ? formatSignedKrw(soldGain.totalKrw) : <CurrencyAmount amounts={soldGain.amounts} signed isExact />}
                    </b>
                    {!showKrwForUsd && soldGain.exchangeGainKrw !== 0 && (
                      <small>
                        환율 손익 {formatSignedKrw(soldGain.exchangeGainKrw)} 별도 · 모두 원화로 {formatSignedKrw(soldGain.totalKrw)}
                      </small>
                    )}
                  </div>
                )}
                <SoldList rows={soldAssets} accountId={assetAccountFilter === "all" ? undefined : assetAccountFilter} showKrwForUsd={showKrwForUsd} />
              </>
            ) : (
              <AssetList
                assets={filteredAssets}
                totalValueKrw={summary?.totalValueKrw ?? 0}
                showKrwForUsd={showKrwForUsd}
                onTrade={openTradeFor}
                onEdit={startAssetEdit}
                onDelete={(asset) => void removeAsset(asset)}
              />
            )}
          </section>

          <section className="panel transactionPanel">
            <div className="sectionHeader">
              <div>
                <h2>거래 히스토리</h2>
                <span>금액은 거래금액이고, 손익은 따로 표시합니다.</span>
              </div>
            </div>
            <TransactionList
              transactions={transactions}
              showKrwForUsd={showKrwForUsd}
              onEdit={startTransactionEdit}
              onDelete={(transaction) => void removeTransaction(transaction)}
            />
          </section>
        </>
      )}

      {tab === "simulation" && (
        <SimulationView
          result={simulationResult}
          incomes={simulationIncomes}
          accounts={accounts}
          editingIncomeId={editingSimulationIncomeId}
          range={simulationRange}
          endDate={simulationEndDate}
          monthlyForm={monthlyIncomeForm}
          oneTimeForm={oneTimeIncomeForm}
          onRangeChange={changeSimulationRange}
          onEndDateChange={(dateValue) => {
            setSimulationRange("custom");
            setSimulationEndDate(dateValue);
          }}
          errors={fieldErrors}
          onMonthlyFormChange={(form) => {
            setMonthlyIncomeForm(form);
            setFieldErrors({});
          }}
          onOneTimeFormChange={(form) => {
            setOneTimeIncomeForm(form);
            setFieldErrors({});
          }}
          onAddMonthlyIncome={(event) => addSimulationIncome("monthly", event)}
          onAddOneTimeIncome={(event) => addSimulationIncome("one_time", event)}
          onCancelIncomeEdit={cancelSimulationIncomeEdit}
          onEditIncome={startSimulationIncomeEdit}
          onRemoveIncome={removeSimulationIncome}
        />
      )}

      {tab === "accounts" && (
        <AccountsView
          openAccounts={openAccounts}
          archivedAccounts={archivedAccounts}
          form={accountForm}
          errors={fieldErrors}
          isFormOpen={isAccountFormOpen}
          editingAccountId={editingAccountId}
          isSaving={isSavingAccount}
          accountAssetCounts={accountAssetCounts}
          accountValueById={accountValueById}
          accountCashById={accountCashById}
          transactions={transactions}
          onCashSaved={finishCashFlow}
          onDeleteTransaction={(transaction) => void removeTransaction(transaction)}
          onFormChange={changeAccountForm}
          onAdd={openNewAccount}
          onCloseForm={resetAccountForm}
          onSubmit={(event) => void submitAccount(event)}
          onEdit={startAccountEdit}
          onArchive={(account, archived) => void archiveAccount(account, archived)}
          onDelete={(account) => void removeAccount(account)}
        />
      )}

      <nav className="bottomNav" aria-label="주요 메뉴">
        <TabButton active={tab === "overview"} icon={<BarChart3 />} label="요약" onClick={() => goToTab("overview")} />
        <TabButton active={tab === "insights"} icon={<Target />} label="인사이트" onClick={() => goToTab("insights")} />
        <TabButton active={tab === "assets"} icon={<LineChart />} label="자산" onClick={() => goToTab("assets")} />
        <TabButton active={tab === "simulation"} icon={<CircleDollarSign />} label="시뮬레이션" onClick={() => goToTab("simulation")} />
        <TabButton active={tab === "accounts"} icon={<WalletCards />} label="계좌" onClick={() => goToTab("accounts")} />
      </nav>
    </main>
    </StockProvider>
  );
}

function summarizePriceRefreshFailures(
  results: Array<{ ok: boolean; name: string; ticker: string | null; message?: string }>
) {
  const failed = results
    .filter((item) => !item.ok)
    .map((item) => item.ticker || item.name)
    .filter(Boolean);
  if (failed.length === 0) return "";
  return ` (${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` 외 ${failed.length - 3}개` : ""})`;
}

/** Runs a save; when account cash is short, asks before recording the difference as an outside deposit. False: cancelled. */
async function withCashConfirmation(save: (externalDeposit: boolean) => Promise<unknown>) {
  try {
    await save(false);
  } catch (error) {
    if (!(error instanceof CashShortageError)) throw error;
    if (!window.confirm(`${error.message}\n부족한 금액을 외부 입금으로 기록하고 저장할까요?`)) return false;
    await save(true);
  }
  return true;
}

function isSameTrade(item: AssetTransaction, mode: TransactionMode, form: AssetForm) {
  if (item.transactionType !== mode || item.transactionDate !== form.valuationDate) return false;
  if (mode === "dividend") return item.positionKey === form.positionKey && item.amount === Number(form.currentValue);
  const isSameAsset =
    mode === "sell"
      ? item.positionKey === form.positionKey
      : item.accountId === form.accountId && (form.ticker ? item.ticker === form.ticker : item.assetName === form.name.trim());
  return isSameAsset && item.quantity === Number(form.quantity) && item.price === Number(mode === "sell" ? form.currentValue : form.averageCost);
}
