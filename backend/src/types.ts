export type AssetType = "stock" | "real_estate" | "cash" | "bond" | "dividend" | "savings";
export type AssetMarket = "domestic" | "us" | "other";
export type TransactionType = "buy" | "sell" | "dividend" | "maturity" | "deposit";
export type PriceSource = "manual" | "yahoo" | "stooq";
export type SimulationIncomeType = "monthly" | "one_time";
export type SimulationAvailability = "immediate" | "unlock_date" | "unavailable";

export type Account = {
  id: string;
  name: string;
  institution: string | null;
  iconKey: string | null;
  liquidityRestricted: boolean;
  liquidityUnlockDate: string | null;
  liquidityRestrictionReason: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export type Asset = {
  id: string;
  accountId: string;
  type: AssetType;
  name: string;
  market: AssetMarket;
  ticker: string | null;
  currency: string;
  quantity: number | null;
  averageCost: number | null;
  currentValue: number | null;
  valuationDate: string;
  purchaseFxRateToKrw: number;
  fxRateToKrw: number;
  priceSource: PriceSource;
  lastPriceAt: string | null;
  lastPriceError: string | null;
  liquidFrom: string;
  maturityDate: string | null;
  maturityAmount: number | null;
  maturityCurrency: string | null;
  maturityFxRateToKrw: number | null;
  autoConvertOnMaturity: boolean;
  maturedAt: string | null;
  notes: string | null;
  createdAt: string;
};

export type AssetWithAccount = Asset & {
  accountName: string;
  institution: string | null;
  accountLiquidityRestricted: boolean;
  accountLiquidityUnlockDate: string | null;
  accountLiquidityRestrictionReason: string | null;
};

export type AssetValuation = AssetWithAccount & {
  valueKrw: number;
  costKrw: number;
  gainKrw: number;
  gainRate: number | null;
  isLiquidByDate: boolean;
  effectiveLiquidFrom: string;
  liquidityBlockReason: "liquid" | "asset" | "account";
};

export type DayChange = {
  since: string;
  priceKrw: number;
  fxKrw: number;
  movers: Array<{ key: string; name: string; changeKrw: number; rate: number }>;
};

export type AssetQuantityHistory = {
  assetId: string;
  date: string;
  quantity: number | null;
};

export type AssetValueHistory = {
  assetId: string;
  date: string;
  value: number;
};

export type CashValueHistory = {
  assetId: string;
  date: string;
  value: number;
};

export type AssetTransaction = {
  id: string;
  assetId: string | null;
  positionKey: string | null;
  accountId: string;
  accountName: string;
  institution: string | null;
  transactionType: TransactionType;
  transactionDate: string;
  quantity: number | null;
  price: number | null;
  amount: number | null;
  /** Commission and tax, in the currency of the trade. */
  fee: number;
  currency: string;
  fxRateToKrw: number;
  realizedGainKrw: number;
  dividendIncomeKrw: number;
  notes: string | null;
  createdAt: string;
  assetName: string | null;
  ticker: string | null;
  assetType: string | null;
  assetMarket: AssetMarket | null;
  lots: AssetTransactionLot[];
  affectsCash: boolean;
};

export type AssetTransactionLot = {
  assetId: string;
  assetName: string;
  ticker: string | null;
  currency: string;
  quantity: number;
  averageCost: number | null;
  purchaseFxRateToKrw: number;
  realizedGainKrw: number;
  valuationDate: string;
  createdAt: string;
};

export type AssetPosition = AssetValuation & {
  positionKey: string;
  lotCount: number;
  lotIds: string[];
  firstValuationDate: string;
  latestValuationDate: string;
};

export type BreakdownItem = {
  key: string;
  label: string;
  valueKrw: number;
  costKrw: number;
  gainKrw: number;
  gainRate: number | null;
  share: number;
  liquidValueKrw: number;
};

export type HistoryPoint = {
  date: string;
  totalValueKrw: number;
  liquidValueKrw: number;
  lockedValueKrw: number;
  totalCostKrw: number;
  gainKrw: number;
  gainRate: number | null;
  realizedGainKrw: number;
  dividendIncomeKrw: number;
  totalIncomeKrw: number;
  /** Running total of exchange-rate gains since the first point. Only differences between points mean something. */
  fxGainKrw: number;
  byType: Record<string, number>;
};

export type Summary = {
  date: string;
  totalValueKrw: number;
  totalCostKrw: number;
  totalGainKrw: number;
  totalGainRate: number | null;
  unrealizedGainKrw: number;
  realizedGainKrw: number;
  dividendIncomeKrw: number;
  totalIncomeKrw: number;
  liquidValueKrw: number;
  lockedValueKrw: number;
  accountLockedValueKrw: number;
  assetLockedValueKrw: number;
  liquidRatio: number;
  byType: Record<string, number>;
  byAccount: Record<string, number>;
  liquidByType: Record<string, number>;
  liquidByAccount: Record<string, number>;
  byTypeDetails: BreakdownItem[];
  byAccountDetails: BreakdownItem[];
  assets: AssetValuation[];
};

export type PriceRefreshResult = {
  assetId: string;
  name: string;
  ticker: string | null;
  ok: boolean;
  price?: number;
  date?: string;
  source?: PriceSource;
  fxRateToKrw?: number;
  message?: string;
};

export type AssetPriceHistory = {
  market: AssetMarket;
  ticker: string;
  priceDate: string;
  closePrice: number;
  currency: string;
  source: PriceSource;
  createdAt: string;
  updatedAt: string;
};

export type FxRateHistory = {
  baseCurrency: string;
  quoteCurrency: string;
  rateDate: string;
  rate: number;
  source: PriceSource;
  createdAt: string;
  updatedAt: string;
};

export type SimulationIncome = {
  id: string;
  accountId: string | null;
  accountName: string | null;
  type: SimulationIncomeType;
  name: string;
  amountKrw: number;
  startDate: string;
  endDate: string | null;
  repeatsIndefinitely: boolean;
  availability: SimulationAvailability;
  unlockDate: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type TickerSearchResult = {
  symbol: string;
  name: string;
  exchange: string | null;
  market: AssetMarket;
  currency: string;
};

export type DashboardSnapshotPayload = {
  accounts: Account[];
  summary: Summary;
  positions: AssetPosition[];
  currentAssets: AssetValuation[];
  currentPositions: AssetPosition[];
  history: HistoryPoint[];
  transactions: AssetTransaction[];
};

export type DashboardData = DashboardSnapshotPayload & {
  date: string;
  syncedAt: string;
  isSnapshot: boolean;
};

/** One stock or bond in one account, by day. The amounts are the same ones the totals are added up from. */
export type HoldingHistory = {
  accountId: string;
  type: AssetType;
  name: string;
  ticker: string | null;
  currency: string;
  valuesKrw: number[];
  costsKrw: number[];
  /** In the currency of the holding. */
  values: number[];
  costs: number[];
};

export type HoldingHistories = { dates: string[]; holdings: HoldingHistory[] };

type OverseasTaxStock = {
  key: string;
  accountName: string;
  name: string;
  ticker: string;
  /** The broker averages the cost instead of selling the oldest shares first. */
  isAverageCost: boolean;
};

export type OverseasTaxSale = OverseasTaxStock & { id: string; tradeDate: string; settledOn: string; quantity: number; gainKrw: number };

/** Shares still held, with what they cost for tax. Lots are in the order they would be sold. */
export type OverseasTaxPosition = OverseasTaxStock & { priceKrw: number; lots: Array<{ quantity: number; costKrw: number }> };

export type OverseasTaxPerson = { name: string; sales: OverseasTaxSale[]; positions: OverseasTaxPosition[] };

export type OverseasTax = {
  year: number;
  /** Last US trading day that settles within the year. */
  tradeDeadline: string;
  canStillSell: boolean;
  rate: number;
  rateDate: string;
  /** False when the published base rates could not be read and market rates stand in. */
  isOfficialRate: boolean;
  people: OverseasTaxPerson[];
};

export type YearReviewBenchmark = {
  key: string;
  name: string;
  /** Price change in its own currency, without dividends. Rates are fractions. */
  rate: number;
  krwRate: number;
  end: number;
  high: { date: string; price: number };
  /** Gain had the same money gone into it on the same days. */
  sameMoneyGainKrw: number;
};

export type YearReviewHolding = {
  key: string;
  name: string;
  gainKrw: number;
  buyCount: number;
  /** Buys below the average price paid until then. */
  lowerBuyCount: number;
  lowerBuyKrw: number;
};

/** A year of the financial assets, so without real estate. */
export type YearReview = {
  year: number;
  from: string;
  to: string;
  startKrw: number;
  endKrw: number;
  /** Price, exchange and income gains together. */
  gainKrw: number;
  fxKrw: number;
  incomeKrw: number;
  priceKrw: number;
  /** Money put in less money taken out. */
  flowKrw: number;
  /** Time-weighted: money moving in or out does not change it. */
  rate: number;
  stockRate: number;
  best: { date: string; gainKrw: number };
  drawdown: { rate: number; from: string; to: string };
  months: Array<{ month: string; rate: number; gainKrw: number; flowKrw: number }>;
  benchmarks: YearReviewBenchmark[];
  holdings: YearReviewHolding[];
  sales: Array<{ key: string; name: string; soldKrw: number; nowKrw: number }>;
  holds: {
    totalKrw: number;
    realEstateKrw: number;
    stockKrw: number;
    cashKrw: number;
    dollarKrw: number;
    /** Funds sold in won that hold US stocks, going by their names. */
    usFundKrw: number;
    people: number;
    usdRate: number;
    topStocks: Array<{ name: string; valueKrw: number }>;
    maturities: Array<{ name: string; date: string; valueKrw: number }>;
  };
};

export type ThemePick = {
  name: string;
  ticker: string;
  market: "domestic" | "us";
  theme: string;
  reason: string;
  evidence: string;
  risk: string;
  exitSign: string;
  /** Last close when the report was written. */
  price: number;
  currency: string;
};

export type ThemeReportPayload = {
  /** Short name for the list. The first report has none. */
  title?: string;
  headline: string;
  themes: Array<{ title: string; why: string; risk: string }>;
  picks: ThemePick[];
  sources: Array<{ name: string; url: string }>;
};

/** One report a week, filed under its Monday. */
export type ThemeReport = { week: string; createdAt: string; payload: ThemeReportPayload };

/** Figures as the market sites write them. Null when there is none, as for funds and companies at a loss. */
export type StockFigures = {
  marketCap: string | null;
  per: string | null;
  /** On the earnings analysts expect for the fiscal year in forwardYear. */
  forwardPer: string | null;
  forwardYear: string | null;
};

export type StockDetail = { prices: Array<{ date: string; price: number; currency: string }>; figures: StockFigures | null };
