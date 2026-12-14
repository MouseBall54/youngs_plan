import { Button } from "@astryxdesign/core/Button";
import { AccountsView } from "./AccountsView";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Activity, ArrowLeftRight, BarChart3, Compass, Plus, RefreshCw, Search, TrendingUp, WalletCards } from "lucide-react";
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
  assetScopes,
  defaultHistoryRange,
  formatDisplayDate,
  formatSignedKrw,
  isZeroQuantityTrade,
  isFixedType,
  scopeTitle,
  localDateString,
  priceAgeText,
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
  parseAccountCashAmount,
  type RealizedGainCurrencyView,
  type SimulationIncomeForm,
  type SimulationRange,
  type TransactionMode
} from "./model";
import { DateField, labelOptions, Notice, Segmented, TabButton } from "./ui";
import { AppDialog } from "./AppDialog";
import { type Tab, tabViews, useRoute } from "./route";
import { TradesView } from "./TradesView";
import { ThemeReportPanel } from "./ThemeReportPanel";
import { IssueCalendarPanel } from "./IssueCalendarPanel";
import { YearReviewPanel } from "./YearReviewPanel";
import { SimulationView } from "./SimulationView";
import { AssetFormView } from "./AssetFormView";
import { CashFlowForm, type CashFlowKind } from "./CashFlowForm";
import { ScopeControl } from "./ScopeControl";
import { StockProvider } from "./StockChart";
import { AssetList } from "./AssetLists";
import { HoldingChart } from "./HoldingChart";
import { OverviewView, type TrendMode } from "./OverviewView";
import {
  buildSimulation,
  formFromSimulationIncome,
  simulationEndDateForRange,
  simulationIncomeInputFromForm,
  simulationIncomeInputFromIncome
} from "./simulationModel";
import { readChoice, readDashboardStorage, readScopeStorage, readSimulationStorage, writeChoice, writeDashboardStorage, writeScopeStorage, writeSimulationStorage } from "./storage";
import { aggregateAssetRows, type AssetSort, assetSortLabels, companyRows, filterAssetRows, sortAssetRows } from "./assetRows";
import {
  assetLinkagePayload,
  assetPayload,
  buyTransactionPayload,
  checkAssetForm,
  dividendTransactionPayload,
  formForHeldAsset,
  formFromAsset,
  formFromTransaction,
  heldByName,
  isTickerMissing,
  sellTransactionPayload
} from "./assetPayload";

type ScopeView = { types: AssetType[]; summary: Summary; history: HistoryPoint[] };

export function App() {
  const [initialDashboard] = useState(() => readDashboardStorage(today));
  const [route, go] = useRoute();
  const { tab, view } = route;
  const [accounts, setAccounts] = useState<Account[]>(() => initialDashboard?.accounts ?? []);
  const [summary, setSummary] = useState<Summary | null>(() => initialDashboard?.summary ?? null);
  const [positions, setPositions] = useState<AssetPosition[]>(() => initialDashboard?.currentPositions ?? []);
  const [currentAssets, setCurrentAssets] = useState<AssetValuation[]>(() => initialDashboard?.currentAssets ?? []);
  const [history, setHistory] = useState<HistoryPoint[]>(() => initialDashboard?.history ?? []);
  const [transactions, setTransactions] = useState<AssetTransaction[]>(() => initialDashboard?.transactions ?? []);
  const [targetDate, setTargetDate] = useState(today);
  const [range, setRange] = useState(defaultHistoryRange);
  const [trendMode, setTrendMode] = useState<TrendMode>("day");
  const [scopeTypes, setScopeTypes] = useState<AssetType[]>(readScopeStorage);
  const [loadedScope, setLoadedScope] = useState<ScopeView | null>(null);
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
  const showKrwForUsd = overviewCurrencyView === "krw";
  const [isTradePanelOpen, setIsTradePanelOpen] = useState(false);
  const [assetSearchInput, setAssetSearchInput] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [assetSort, setAssetSort] = useState<AssetSort>("value");
  const [assetAccountFilter, setAssetAccountFilter] = useState("all");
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
  const [tickerResults, setTickerResults] = useState<TickerSearchResult[] | null>(null);
  /** The name the user said is not among the search results. */
  const [unlistedName, setUnlistedName] = useState<string | null>(null);
  const [accountForm, setAccountForm] = useState<AccountForm>(emptyAccountForm());
  const [assetForm, setAssetForm] = useState<AssetForm>(emptyAssetForm);
  /** Set while the form records money moving in or out instead of a trade. */
  const [cashEntry, setCashEntry] = useState<{ kind: CashFlowKind; accountId: string } | null>(null);
  const isCashDirtyRef = useRef(false);
  const openedFormRef = useRef("");
  const originalFxRef = useRef<OriginalFx | null>(null);
  const originalFx = editingAssetId || editingTransactionId ? originalFxRef.current : null;
  const requestedDateRef = useRef(today);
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

  /** The tab being shown glides back to its top; another tab opens at its top. */
  function goToTab(next: Tab) {
    const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: isStill ? "auto" : "smooth" });
      return;
    }
    const show = () => {
      flushSync(() => go({ tab: next, view: Object.keys(tabViews[next])[0] ?? "" }));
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

  async function load(preferredAccountId?: string, options: DashboardLoadOptions = {}) {
    const { refreshLatest = false, allowCachedData = true } = options;
    const requestedDate = targetDate;
    const requestId = ++historyRequestIdRef.current;
    const displayedDateBeforeLoad = summary?.date ?? null;
    const isShowingDifferentDateBeforeLoad = displayedDateBeforeLoad !== null && displayedDateBeforeLoad !== requestedDate;
    let retainedDataAvailable = summary !== null;
    let requestedDataApplied = false;
    let savedDataIsCurrent = false;

    try {
      setStatus("");
      setIsHistoryUpdating(true);
      requestedDateRef.current = requestedDate;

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

      if (historyRequestIdRef.current !== requestId || requestedDateRef.current !== requestedDate) {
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
      if (historyRequestIdRef.current === requestId && requestedDateRef.current === requestedDate) {
        setIsHistoryUpdating(false);
      }
    }
  }

  function applyDashboardData(data: DashboardData, preferredAccountId: string | undefined, requestedDate: string, requestId: number) {
    if (historyRequestIdRef.current !== requestId || requestedDateRef.current !== requestedDate) {
      return false;
    }

    setAccounts(data.accounts);
    setSummary(data.summary);
    setPositions(data.currentPositions);
    setCurrentAssets(data.currentAssets);
    setHistory(data.history);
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

  function changeTargetDate(nextDate: string) {
    if (!nextDate) return;
    requestedDateRef.current = nextDate;
    setIsHistoryUpdating(true);
    setTargetDate(nextDate);
  }

  useEffect(() => {
    if (transactionMode !== "buy" || !isTradePanelOpen || assetForm.ticker || editingAssetId || editingTransactionId || assetForm.name.trim().length < 2) {
      setTickerResults(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void searchTickerCandidates();
    }, 650);

    return () => window.clearTimeout(timer);
  }, [assetForm.name, assetForm.ticker, editingAssetId, editingTransactionId, isTradePanelOpen, transactionMode]);

  useEffect(() => {
    if (transactionMode !== "buy" || !isTradePanelOpen || assetForm.market !== "us" || assetForm.currency !== "USD") {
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
  }, [assetForm.market, assetForm.currency, assetForm.valuationDate, isTradePanelOpen, transactionMode, editingAssetId, editingTransactionId]);

  useEffect(() => {
    if (
      (transactionMode !== "sell" && transactionMode !== "dividend") ||
      !isTradePanelOpen ||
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
  }, [assetForm.positionKey, assetForm.market, assetForm.currency, assetForm.valuationDate, isTradePanelOpen, transactionMode, editingTransactionId]);

  const displayedAssets = useMemo(() => aggregateAssetRows(summary?.assets ?? []), [summary]);
  const filteredAssets = useMemo(
    () => {
      const positions = filterAssetRows(displayedAssets, assetSearch, assetAccountFilter, scopeTypes);
      return sortAssetRows(companyRows(positions), assetSort);
    },
    [displayedAssets, assetSearch, assetAccountFilter, scopeTypes, assetSort]
  );
  const shownTrades = useMemo(
    () => transactions.filter((item) => item.transactionDate <= targetDate && (scopeTypes.length === 0 || (item.assetType !== null && scopeTypes.includes(item.assetType)))),
    [transactions, targetDate, scopeTypes]
  );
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

  useEffect(() => {
    if (!summary || scopeTypes.length === 0) {
      setLoadedScope(null);
      return;
    }
    let cancelled = false;
    fetchScope(summary.date, scopeTypes)
      .then((view) => !cancelled && setLoadedScope({ types: scopeTypes, ...view }))
      .catch((error) => !cancelled && setStatus(error instanceof Error ? error.message : "분류별 자산을 불러오지 못했습니다."));
    return () => {
      cancelled = true;
    };
  }, [summary, scopeTypes]);

  // What the overview and insights show. Until a new pick has loaded, the figures before it stay, under their own title.
  const scopeView = scopeTypes.length > 0 ? loadedScope : null;
  const shownSummary = scopeView?.summary ?? summary;
  const shownTitle = scopeTitle(scopeView?.types ?? [], heldTypes);
  const shownTransactions = useMemo(
    () => (scopeView ? transactions.filter((item) => item.assetType !== null && scopeView.types.includes(item.assetType)) : transactions),
    [scopeView, transactions]
  );
  const simulationResult = useMemo(
    () => buildSimulation(currentAssets, simulationIncomes, accounts, today, simulationEndDate),
    [currentAssets, simulationIncomes, accounts, simulationEndDate]
  );
  const editingAssetPurchases = editingAssetId
    ? transactions.filter((item) => item.transactionType === "buy" && item.assetId !== null && editingAssetLotIds.includes(item.assetId))
    : [];
  // Each control shows only where it changes what is on the screen.
  const hasDate = tab === "overview" || tab === "assets" || tab === "trades";
  const hasScope = tab === "overview" || (tab === "assets" && view === "stock") || (tab === "trades" && view !== "tax");
  const hasCurrency = hasScope && view !== "month";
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
    const isWithoutTicker = transactionMode === "buy" && isTickerMissing(numericForm);
    const held = isWithoutTicker ? heldByName(numericForm, positions) : undefined;
    if (held?.ticker) errors.name = `이미 가진 ${held.name}(${held.ticker})의 티커가 빠졌습니다. 종목 검색 결과에서 골라 주세요.`;
    if (isLoadingFx) errors.assetForm = "환율을 조회하고 있습니다. 잠시 후 다시 저장해 주세요.";
    setFieldErrors(errors);
    setFeedback("");
    if (Object.keys(errors).length > 0) return;

    const isNewTrade = !editingTransactionId && !editingAssetId;
    if (isNewTrade && transactions.some((item) => isSameTrade(item, transactionMode, numericForm))) {
      if (!window.confirm("같은 날짜, 같은 금액의 거래가 이미 있습니다. 한 번 더 등록할까요?")) return;
    }
    // More of something held without a ticker, or a name the user said is not listed, needs no search.
    if (isNewTrade && isWithoutTicker && !held && unlistedName !== assetForm.name) {
      const results = await searchTickerCandidates();
      if (!results) return;
      if (results.length > 0) {
        setFieldErrors({ name: "검색된 종목 중에서 골라 주세요. 찾는 종목이 없으면 목록 맨 아래의 \"목록에 없음\"을 눌러 주세요." });
        return;
      }
      if (!window.confirm("검색된 종목이 없습니다. 이대로 저장하면 가격이 자동으로 바뀌지 않습니다. 저장할까요?")) return;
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
      setUnlistedName(null);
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

  /** Null when the search failed. */
  async function searchTickerCandidates() {
    if (assetForm.name.trim().length < 2) {
      setTickerResults(null);
      return [];
    }

    try {
      setIsSearchingTickers(true);
      const result = await searchTickers(assetForm.name);
      setTickerResults(result.results);
      return result.results;
    } catch (error) {
      setTickerResults(null);
      setStatus(error instanceof Error ? error.message : "티커를 검색하지 못했습니다.");
      return null;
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
    const isDirty = cashEntry ? isCashDirtyRef.current : typedForm(assetForm) !== openedFormRef.current;
    return !isDirty || window.confirm("입력하던 내용이 사라집니다. 계속할까요?");
  }

  function openForm(form: AssetForm) {
    openedFormRef.current = typedForm(form);
    isCashDirtyRef.current = false;
    setCashEntry(null);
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
  }

  function openTradeFor(mode: TransactionMode, asset: AssetValuation) {
    const lotIds = asset.lotIds ?? [asset.id];
    const held = positions.find((position) => position.lotIds.some((id) => lotIds.includes(id)));
    if (held) openNewTrade(mode, held);
    else setStatus("지금은 보유하지 않은 자산입니다. 거래 등록에서 기록해 주세요.");
  }

  function openCashEntry(kind: CashFlowKind = "deposit", accountId = "") {
    if (!confirmDiscard()) return;
    isCashDirtyRef.current = false;
    resetAssetForm();
    setTransactionMode("buy");
    setCashEntry({ kind, accountId });
    setIsTradePanelOpen(true);
  }

  function closeTradePanel() {
    if (!confirmDiscard()) return false;
    resetAssetForm();
    setCashEntry(null);
    setIsTradePanelOpen(false);
  }

  function finishCashFlow(message: string) {
    setIsTradePanelOpen(false);
    setCashEntry(null);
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
    if (Object.keys(errors).length > 0) return false;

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
      setFeedback(editingIncome ? "예상 수입 수정 완료" : "예상 수입 추가 완료");
      return true;
    } catch (error) {
      setFieldErrors({ simulationForm: error instanceof Error ? error.message : "예상 수입을 저장하지 못했습니다." });
      return false;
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
      <header className={hasDate ? "appHeader hasControls" : "appHeader"}>
        <div className="appHeaderBrand">
          <span className="brandMark" aria-hidden="true">
            <Activity size={18} />
          </span>
          <h1>자산 대시보드</h1>
        </div>
        <div className="appHeaderActions">
          {hasDate && (
            <div className="headerDate">
              <DateField
                label="기준일"
                isLabelHidden
                value={targetDate}
                onChange={changeTargetDate}
              />
            </div>
          )}
          {hasCurrency && (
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

      {view && (
        <div className="viewSwitch">
          <Segmented label="화면 나누기" options={tabViews[tab]} value={view} onChange={(next) => go({ tab, view: next })} />
        </div>
      )}
      {hasScope && heldTypes.length > 1 && <ScopeControl held={heldTypes} value={scopeTypes} onChange={changeScope} />}

      {tab === "overview" && shownSummary && (
        <OverviewView
          summary={shownSummary}
          title={shownTitle}
          scopeTypes={scopeView?.types ?? null}
          history={scopeView?.history ?? history}
          transactions={shownTransactions}
          accounts={accounts}
          incomes={simulationIncomes}
          currencyView={overviewCurrencyView}
          range={range}
          onRangeChange={setRange}
          mode={trendMode}
          onModeChange={setTrendMode}
          isUpdating={isHistoryUpdating}
        />
      )}

      {tab === "insights" && view === "theme" && <ThemeReportPanel />}
      {tab === "insights" && view === "calendar" && summary && <IssueCalendarPanel assets={currentAssets} transactions={transactions} />}
      {tab === "insights" && view === "review" && summary && <YearReviewPanel summary={summary} />}

      {tab === "assets" && view === "stock" && (
        <section className="assetWorkspace">
          <h2 className="srOnly">보유 자산</h2>
          <div className="assetToolbar">
            <TextInput
              label="자산 검색"
              isLabelHidden
              htmlName="assetSearch"
              type="search"
              hasClear
              startIcon={<Search size={16} />}
              placeholder={`보유 ${filteredAssets.length}개에서 검색`}
              value={assetSearchInput}
              onChange={(value) => {
                setAssetSearchInput(value);
                setAssetSearch(value);
              }}
            />
            <Selector
              label="정렬"
              isLabelHidden
              htmlName="assetSort"
              value={assetSort}
              options={labelOptions(assetSortLabels)}
              onChange={(value) => setAssetSort(value as AssetSort)}
            />
            <Selector
              label="계좌 필터"
              isLabelHidden
              htmlName="assetAccountFilter"
              value={assetAccountFilter}
              options={[{ value: "all", label: "전체 계좌" }, ...accounts.map((account) => ({ value: account.id, label: account.name }))]}
              onChange={setAssetAccountFilter}
            />
          </div>
          {summary && (
            <HoldingChart
              summary={summary}
              types={scopeTypes}
              accountId={assetAccountFilter === "all" ? null : assetAccountFilter}
              transactions={transactions}
              showKrwForUsd={showKrwForUsd}
            />
          )}
          <AssetList
            assets={filteredAssets}
            totalValueKrw={summary?.totalValueKrw ?? 0}
            showKrwForUsd={showKrwForUsd}
            onTrade={openTradeFor}
            onEdit={startAssetEdit}
            onDelete={(asset) => void removeAsset(asset)}
          />
        </section>
      )}

      {tab === "trades" && summary && (
        <TradesView
          view={view}
          summary={summary}
          transactions={shownTrades}
          accounts={accounts}
          showKrwForUsd={showKrwForUsd}
          onEdit={startTransactionEdit}
          onDelete={(transaction) => void removeTransaction(transaction)}
        />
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
          onAddIncome={addSimulationIncome}
          onCancelIncomeEdit={cancelSimulationIncomeEdit}
          onEditIncome={startSimulationIncomeEdit}
          onRemoveIncome={removeSimulationIncome}
        />
      )}

      {tab === "assets" && view === "account" && (
        <AccountsView
          openAccounts={openAccounts}
          archivedAccounts={archivedAccounts}
          form={accountForm}
          errors={fieldErrors}
          isFormOpen={isAccountFormOpen}
          editingAccountId={editingAccountId}
          isSaving={isSavingAccount}
          positions={displayedAssets}
          accountValueById={accountValueById}
          accountCashById={accountCashById}
          transactions={transactions}
          onCash={openCashEntry}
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

      <AppDialog
        isForm
        isOpen={isTradePanelOpen}
        onClose={closeTradePanel}
        title={editingAssetId ? "자산 정보 수정" : editingTransactionId ? `${transactionLabels[transactionMode]} 기록 수정` : "거래 등록"}
        subtitle={
          editingAssetId
            ? "이름, 분류, 시세 연결, 매도 제한을 고칩니다."
            : editingTransactionId
              ? "보유 수량과 계좌 현금도 다시 계산됩니다."
              : undefined
        }
      >
        {status && <Notice message={status} onDismiss={() => setStatus("")} />}
        {!editingAssetId && !editingTransactionId && (
          <Segmented
            label="거래 유형"
            options={tradeTabLabels}
            value={cashEntry ? "cash" : transactionMode}
            onChange={(value) => {
              if (value === (cashEntry ? "cash" : transactionMode)) return;
              if (value === "cash") openCashEntry();
              else openNewTrade(value as TransactionMode);
            }}
          />
        )}
        {cashEntry ? (
          <CashFlowForm
            accounts={accounts}
            cashByAccount={accountCashById}
            initialKind={cashEntry.kind}
            initialAccountId={cashEntry.accountId}
            onDirty={(isDirty) => {
              isCashDirtyRef.current = isDirty;
            }}
            onSaved={finishCashFlow}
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
            isUnlisted={unlistedName === assetForm.name}
            onUnlisted={() => {
              setUnlistedName(assetForm.name);
              setTickerResults(null);
              setFieldErrors({});
            }}
            isAggregateAssetEdit={editingAssetLotIds.length > 1 && transactionMode === "buy"}
            onSubmit={submitAsset}
          />
        )}
      </AppDialog>

      <nav className="bottomNav" aria-label="주요 메뉴">
        <TabButton active={tab === "overview"} icon={<BarChart3 />} label="요약" onClick={() => goToTab("overview")} />
        <TabButton active={tab === "assets"} icon={<WalletCards />} label="자산" onClick={() => goToTab("assets")} />
        <button className="navAdd" type="button" aria-haspopup="dialog" onClick={() => openNewTrade("buy")}>
          <Plus />
          <span>거래 등록</span>
        </button>
        <TabButton active={tab === "trades"} icon={<ArrowLeftRight />} label="거래" onClick={() => goToTab("trades")} />
        <TabButton active={tab === "simulation"} icon={<TrendingUp />} label="전망" onClick={() => goToTab("simulation")} />
        <TabButton active={tab === "insights"} icon={<Compass />} label="인사이트" onClick={() => goToTab("insights")} />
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
