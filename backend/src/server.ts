import "./env.js";
import cors from "cors";
import express from "express";
import pg from "pg";
import { z } from "zod";
import {
  CashShortageError,
  aggregatePositions,
  createAccount,
  createAsset,
  createSimulationIncome,
  createCashFlow,
  createTransaction,
  deleteAccount,
  deleteAsset,
  deleteSimulationIncome,
  deleteTransaction,
  expireDashboardSnapshots,
  getDashboardSnapshot,
  listAssetQuantityHistory,
  listAssetPriceHistory,
  listTickerPrices,
  listAccounts,
  listAssets,
  listAssetsForHistory,
  listFxRateHistory,
  listSimulationIncomes,
  listCashValueHistory,
  listTickerAssets,
  listTickerAssetsForHistory,
  listAssetValueHistory,
  listThemeReports,
  listTransactions,
  markAssetPriceError,
  processMaturedBonds,
  saveDashboardSnapshot,
  setAccountArchived,
  transactionTotalsByDate,
  transactionTotalsUntil,
  updateAccount,
  updateAsset,
  updateAssetPrice,
  updateSimulationIncome,
  updateAssets,
  updateTransaction,
  upsertAssetPriceHistory,
  upsertFxRateHistory
} from "./db.js";
import { koreanDateString } from "./date.js";
import { validationMessage } from "./validation.js";
import { historyFetchStart, fetchHistoricalQuotes, fetchLatestQuote, fetchStockFigures, fetchTickerHistory, fetchUsdBaseRates, fetchUsdKrwHistory, fetchUsdKrwRate, searchTickers } from "./price.js";
import { buildOverseasTax, type BaseRate } from "./overseasTax.js";
import type { AssetType, AssetWithAccount, DashboardData } from "./types.js";
import { buildYearReview, type BenchmarkCloses } from "./yearReview.js";
import type { HistoricalValuationData } from "./valuation.js";
import { buildHoldingHistories, buildProjectionHistory, dayChange, effectiveLiquidFrom, summarizeByDate } from "./valuation.js";

const app = express();
const port = Number(process.env.PORT ?? 4000);

app.use(cors());
app.use(express.json());
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value));
const pastDate = calendarDate.refine((value) => value <= koreanDateString(), { message: "오늘보다 뒤의 날짜는 입력할 수 없습니다." });
const feeAmount = z.coerce.number().nonnegative().default(0);

/** A US asset is always priced in dollars; storing won there would multiply it by the exchange rate. */
function checkCurrency(input: { market: string; currency: string; fxRateToKrw: number }, context: z.RefinementCtx) {
  const currency = input.currency.toUpperCase();
  const isAllowed = input.market === "us" ? currency === "USD" : input.market === "domestic" ? ["KRW", "USD"].includes(currency) : true;
  if (!isAllowed) context.addIssue({ code: z.ZodIssueCode.custom, path: ["currency"], message: "시장과 통화가 맞지 않습니다. 미국은 USD, 국내는 KRW입니다." });
  if (currency === "USD" && input.fxRateToKrw <= 1) context.addIssue({ code: z.ZodIssueCode.custom, path: ["fxRateToKrw"], message: "환율을 입력해 주세요." });
}

const accountSchema = z.object({
  name: z.string().min(1),
  institution: z.string().optional().nullable(),
  iconKey: z.string().trim().max(40).optional().nullable(),
  liquidityRestricted: z.coerce.boolean().default(false),
  liquidityUnlockDate: calendarDate.optional().nullable(),
  liquidityRestrictionReason: z.string().optional().nullable(),
  cashKrw: z.coerce.number().nonnegative().optional().nullable(),
  cashUsd: z.coerce.number().nonnegative().optional().nullable(),
  cashUsdFxRateToKrw: z.coerce.number().positive().optional().nullable()
}).superRefine((input, context) => {
  if (input.liquidityRestricted && !input.liquidityUnlockDate) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["liquidityUnlockDate"],
      message: "현금화 제한 계좌는 해지 가능일을 입력해 주세요."
    });
  }
});

const cashOptionsSchema = z.object({ externalDeposit: z.boolean().default(false) });

const assetTypeSchema = z.enum(["stock", "real_estate", "cash", "bond", "dividend", "savings"]);

const assetSchema = z.object({
  accountId: z.string().min(1),
  type: assetTypeSchema,
  name: z.string().min(1),
  market: z.enum(["domestic", "us", "other"]).default("domestic"),
  ticker: z.string().optional().nullable(),
  currency: z.string().min(3).max(3).default("KRW"),
  quantity: z.coerce.number().nonnegative().optional().nullable(),
  averageCost: z.coerce.number().nonnegative().optional().nullable(),
  currentValue: z.coerce.number().nonnegative().optional().nullable(),
  valuationDate: pastDate,
  purchaseFxRateToKrw: z.coerce.number().positive().default(1),
  fxRateToKrw: z.coerce.number().positive().default(1),
  liquidFrom: calendarDate,
  maturityDate: calendarDate.optional().nullable(),
  maturityAmount: z.coerce.number().nonnegative().optional().nullable(),
  maturityCurrency: z.string().min(3).max(3).optional().nullable(),
  maturityFxRateToKrw: z.coerce.number().positive().optional().nullable(),
  autoConvertOnMaturity: z.coerce.boolean().optional().nullable(),
  notes: z.string().optional().nullable()
}).superRefine(checkCurrency);

const transactionSchema = z.discriminatedUnion("transactionType", [
  z.object({
    transactionType: z.literal("buy"),
    accountId: z.string().min(1),
    type: assetTypeSchema,
    name: z.string().min(1),
    market: z.enum(["domestic", "us", "other"]).default("domestic"),
    ticker: z.string().optional().nullable(),
    currency: z.string().min(3).max(3).default("KRW"),
    quantity: z.coerce.number().nonnegative().optional().nullable(),
    price: z.coerce.number().nonnegative().optional().nullable(),
    amount: z.coerce.number().nonnegative().optional().nullable(),
    fee: feeAmount,
    creditCash: z.boolean().optional(),
    currentValue: z.coerce.number().nonnegative().optional().nullable(),
    transactionDate: pastDate,
    purchaseFxRateToKrw: z.coerce.number().positive().default(1),
    fxRateToKrw: z.coerce.number().positive().default(1),
    liquidFrom: calendarDate.optional(),
    maturityDate: calendarDate.optional().nullable(),
    maturityAmount: z.coerce.number().nonnegative().optional().nullable(),
    maturityCurrency: z.string().min(3).max(3).optional().nullable(),
    maturityFxRateToKrw: z.coerce.number().positive().optional().nullable(),
    autoConvertOnMaturity: z.coerce.boolean().optional().nullable(),
    notes: z.string().optional().nullable()
  }),
  z.object({
    transactionType: z.literal("sell"),
    assetId: z.string().min(1).optional().nullable(),
    positionKey: z.string().min(1).optional().nullable(),
    quantity: z.coerce.number().positive(),
    price: z.coerce.number().positive(),
    fee: feeAmount,
    creditCash: z.boolean().optional(),
    currency: z.string().min(3).max(3).default("KRW"),
    fxRateToKrw: z.coerce.number().positive().default(1),
    transactionDate: pastDate,
    notes: z.string().optional().nullable()
  }),
  z.object({
    transactionType: z.literal("dividend"),
    assetId: z.string().min(1).optional().nullable(),
    positionKey: z.string().min(1).optional().nullable(),
    amount: z.coerce.number().positive(),
    fee: feeAmount,
    currency: z.string().min(3).max(3).default("KRW"),
    fxRateToKrw: z.coerce.number().positive().default(1),
    transactionDate: pastDate,
    creditCash: z.boolean().default(false),
    notes: z.string().optional().nullable()
  })
])
  .superRefine((input, context) => {
    if (input.transactionType === "buy") checkCurrency(input, context);
  });

const cashFlowSchema = z.object({
  accountId: z.string().min(1),
  toAccountId: z.string().min(1).optional().nullable(),
  kind: z.enum(["deposit", "withdraw", "exchange", "transfer"]),
  date: pastDate,
  currency: z.enum(["KRW", "USD"]),
  amount: z.coerce.number().positive(),
  receivedAmount: z.coerce.number().positive().optional().nullable(),
  fxRateToKrw: z.coerce.number().positive().default(1),
  notes: z.string().optional().nullable()
});


const historyRangeSchema = z.enum(["1w", "1m", "3m", "6m", "1y", "all"]).default("1m");
type HistoryRange = z.infer<typeof historyRangeSchema>;
const historyRefreshSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});
const simulationIncomeSchema = z
  .object({
    accountId: z.string().optional().nullable(),
    type: z.enum(["monthly", "one_time"]),
    name: z.string().trim().min(1),
    amountKrw: z.coerce.number().positive(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    repeatsIndefinitely: z.coerce.boolean().default(false),
    availability: z.enum(["immediate", "unlock_date", "unavailable"]),
    unlockDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    note: z.string().optional().nullable()
  })
  .superRefine((input, context) => {
    if (input.type === "monthly" && !input.repeatsIndefinitely && !input.endDate) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "월 수입 종료일을 입력하거나 계속 반복을 켜 주세요."
      });
    }

    if (input.type === "monthly" && input.endDate && input.endDate < input.startDate) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "월 수입 종료일은 시작일 이후여야 합니다."
      });
    }

    if (input.availability === "unlock_date" && !input.unlockDate) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unlockDate"],
        message: "제한 해제일을 입력해 주세요."
      });
    }
  });

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/dashboard/snapshot", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    const snapshot = await getDashboardSnapshot(targetDate);
    // Past dates are valued differently from today, so a screen saved on another day is rebuilt.
    // So is one saved before byType or fee existed.
    if (!snapshot || koreanDateString(new Date(snapshot.syncedAt)) !== today() || snapshot.payload.history.some((point) => point.byType === undefined) || snapshot.payload.transactions.some((item) => item.fee === undefined)) {
      res.status(204).send();
      return;
    }

    res.json({
      date: snapshot.targetDate,
      ...snapshot.payload,
      syncedAt: snapshot.syncedAt,
      isSnapshot: true
    } satisfies DashboardData);
  } catch (error) {
    next(error);
  }
});

app.get("/api/dashboard", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    res.json(await buildAndSaveDashboard(targetDate));
  } catch (error) {
    next(error);
  }
});

app.get("/api/accounts", async (_req, res, next) => {
  try {
    res.json(await listAccounts());
  } catch (error) {
    next(error);
  }
});

app.post("/api/accounts", async (req, res, next) => {
  try {
    const input = accountSchema.parse(req.body);
    const account = await createAccount(input);
    await dataChanged();
    res.status(201).json(account);
  } catch (error) {
    next(error);
  }
});

app.put("/api/accounts/:id", async (req, res, next) => {
  try {
    const input = accountSchema.parse(req.body);
    const account = await updateAccount(req.params.id, input);
    if (!account) {
      res.status(404).json({ message: "계좌를 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.json(account);
  } catch (error) {
    next(error);
  }
});

app.put("/api/accounts/:id/archive", async (req, res, next) => {
  try {
    const { archived } = z.object({ archived: z.boolean() }).parse(req.body);
    const account = await setAccountArchived(req.params.id, archived);
    if (!account) {
      res.status(404).json({ message: "계좌를 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.json(account);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/accounts/:id", async (req, res, next) => {
  try {
    const deleted = await deleteAccount(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "계좌를 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/assets", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    await runMaturityCheck();
    res.json((await buildSummary(targetDate)).assets);
  } catch (error) {
    next(error);
  }
});

app.get("/api/positions", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    await runMaturityCheck();
    res.json(aggregatePositions((await buildSummary(targetDate)).assets));
  } catch (error) {
    next(error);
  }
});

app.post("/api/assets", async (req, res, next) => {
  try {
    const input = assetSchema.parse(req.body);
    const asset = await createAsset(input);
    await dataChanged();
    res.status(201).json(asset);
  } catch (error) {
    next(error);
  }
});

// Purchases shown as one asset are edited together.
app.put("/api/assets", async (req, res, next) => {
  try {
    const { assets } = z.object({ assets: z.array(z.intersection(z.object({ id: z.string().min(1) }), assetSchema)).min(1) }).parse(req.body);
    const updated = await updateAssets(assets);
    await dataChanged();
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

app.put("/api/assets/:id", async (req, res, next) => {
  try {
    const input = assetSchema.parse(req.body);
    const asset = await updateAsset({ id: req.params.id, ...input }, cashOptionsSchema.parse(req.body));
    if (!asset) {
      res.status(404).json({ message: "자산을 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.json(asset);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/assets/:id", async (req, res, next) => {
  try {
    const deleted = await deleteAsset(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "자산을 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/transactions", async (_req, res, next) => {
  try {
    await runMaturityCheck();
    res.json(await listTransactions());
  } catch (error) {
    next(error);
  }
});

app.post("/api/transactions", async (req, res, next) => {
  try {
    const input = { ...transactionSchema.parse(req.body), ...cashOptionsSchema.parse(req.body) };
    const transaction = await createTransaction(input);
    await dataChanged();
    res.status(201).json(transaction);
  } catch (error) {
    next(error);
  }
});

app.post("/api/cash-flows", async (req, res, next) => {
  try {
    await createCashFlow(cashFlowSchema.parse(req.body));
    await dataChanged();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.put("/api/transactions/:id", async (req, res, next) => {
  try {
    const input = { ...transactionSchema.parse(req.body), ...cashOptionsSchema.parse(req.body) };
    const transaction = await updateTransaction(req.params.id, input);
    if (!transaction) {
      res.status(404).json({ message: "거래를 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.json(transaction);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/transactions/:id", async (req, res, next) => {
  try {
    const deleted = await deleteTransaction(req.params.id, { externalDeposit: req.query.externalDeposit === "true" });
    if (!deleted) {
      res.status(404).json({ message: "거래를 찾을 수 없습니다." });
      return;
    }
    await dataChanged();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/simulation/incomes", async (_req, res, next) => {
  try {
    res.json(await listSimulationIncomes());
  } catch (error) {
    next(error);
  }
});

app.post("/api/simulation/incomes", async (req, res, next) => {
  try {
    const input = simulationIncomeSchema.parse(req.body);
    res.status(201).json(await createSimulationIncome(input));
  } catch (error) {
    next(error);
  }
});

app.put("/api/simulation/incomes/:id", async (req, res, next) => {
  try {
    const input = simulationIncomeSchema.parse(req.body);
    const income = await updateSimulationIncome(req.params.id, input);
    if (!income) {
      res.status(404).json({ message: "예상 수입을 찾을 수 없습니다." });
      return;
    }
    res.json(income);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/simulation/incomes/:id", async (req, res, next) => {
  try {
    const deleted = await deleteSimulationIncome(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "예상 수입을 찾을 수 없습니다." });
      return;
    }
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/summary", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    await runMaturityCheck();
    res.json(await buildSummary(targetDate));
  } catch (error) {
    next(error);
  }
});

/** The overview figures for some asset types only. */
app.get("/api/scope", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    const types = z.array(assetTypeSchema).min(1).parse(String(req.query.types ?? "").split(","));
    const [summary, history] = await Promise.all([buildSummary(targetDate, types), buildScopedHistory(targetDate, types)]);
    res.json({ summary, history });
  } catch (error) {
    next(error);
  }
});

/** Each stock and bond by day, for the chart that shows them together or one by one. */
app.get("/api/holdings/history", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    const { assets, data, startDate } = await valuationFor(targetDate, "all");
    const days = Math.round((Date.parse(targetDate) - Date.parse(startDate)) / 86_400_000) + 1;
    res.json(buildHoldingHistories(assets, targetDate, days, data));
  } catch (error) {
    next(error);
  }
});

let baseRateCache: { startDate: string; readAt: number; rates: BaseRate[] } | null = null;

/** Published base rates, or the stored market rates of weekdays when they cannot be read. */
async function loadBaseRates(startDate: string): Promise<{ rates: BaseRate[]; isOfficialRate: boolean }> {
  if (baseRateCache?.startDate === startDate && Date.now() - baseRateCache.readAt < 3_600_000) return { rates: baseRateCache.rates, isOfficialRate: true };
  try {
    const rates = await fetchUsdBaseRates(startDate, today());
    if (rates.length === 0) throw new Error("매매기준율이 없습니다.");
    baseRateCache = { startDate, readAt: Date.now(), rates };
    return { rates, isOfficialRate: true };
  } catch (error) {
    console.error("Failed to read the published base rates", error);
    const stored = await listFxRateHistory("USD", "KRW", startDate, today());
    const rates = stored.map((item) => ({ date: item.rateDate, rate: item.rate })).filter((item) => new Date(item.date).getUTCDay() % 6 !== 0);
    return { rates, isOfficialRate: false };
  }
}

app.get("/api/tax/overseas", async (req, res, next) => {
  try {
    const year = z.coerce.number().int().min(2000).max(2100).parse(req.query.year ?? today().slice(0, 4));
    const [transactions, assets] = await Promise.all([listTransactions(), listAssets()]);
    const firstTrade = transactions.filter((item) => item.assetMarket === "us").at(-1)?.transactionDate ?? today();
    const { rates, isOfficialRate } = await loadBaseRates(firstTrade);
    res.json({ ...buildOverseasTax(year, today(), transactions, assets, rates), isOfficialRate });
  } catch (error) {
    next(error);
  }
});

const benchmarkIndexes = [
  { key: "world", name: "세계 주식 (ACWI)", symbol: "ACWI", currency: "USD" },
  { key: "sp500", name: "미국 S&P 500", symbol: "^GSPC", currency: "USD" },
  { key: "nasdaq", name: "미국 나스닥", symbol: "^IXIC", currency: "USD" },
  { key: "kospi", name: "한국 코스피", symbol: "^KS11", currency: "KRW" },
  { key: "kosdaq", name: "한국 코스닥", symbol: "^KQ11", currency: "KRW" }
];
let benchmarkCache: { key: string; readAt: number; indexes: BenchmarkCloses[] } | null = null;

/** Indexes that cannot be read are left out; the rest of the review does not need them. */
async function loadBenchmarks(startDate: string, endDate: string): Promise<BenchmarkCloses[]> {
  const key = `${startDate}:${endDate}`;
  if (benchmarkCache?.key === key && Date.now() - benchmarkCache.readAt < 3_600_000) return benchmarkCache.indexes;
  const read = await Promise.all(
    benchmarkIndexes.map(async ({ symbol, ...index }) => {
      try {
        const quotes = await fetchHistoricalQuotes({ ticker: symbol, market: "other", currency: index.currency }, startDate, endDate);
        return [{ ...index, closes: quotes.map(({ date, price }) => ({ date, price })) }];
      } catch (error) {
        console.error(`Failed to read ${symbol}`, error);
        return [];
      }
    })
  );
  const indexes = read.flat();
  if (indexes.length === benchmarkIndexes.length) benchmarkCache = { key, readAt: Date.now(), indexes };
  return indexes;
}

app.get("/api/review", async (req, res, next) => {
  try {
    const year = z.coerce.number().int().min(2000).max(Number(today().slice(0, 4))).parse(req.query.year);
    const to = minDate([today(), `${year}-12-31`]);
    const { assets, data, startDate } = await valuationFor(to, "all");
    const from = maxDate([startDate, `${year - 1}-12-31`]);
    const [history, stockHistory, transactions, benchmarks] = await Promise.all([
      buildScopedHistory(to, ["stock", "dividend", "bond", "savings", "cash"]),
      buildScopedHistory(to, ["stock", "dividend"]),
      listTransactions(),
      loadBenchmarks(shiftDate(from, -14), to)
    ]);
    const inYear = (points: typeof history) => points.filter((point) => point.date >= from && point.date <= to);
    res.json(
      buildYearReview({
        year,
        points: inYear(history),
        stockPoints: inYear(stockHistory),
        startHoldings: buildHoldingHistories(assets, from, 1, data),
        endHoldings: buildHoldingHistories(assets, to, 1, data),
        transactions,
        assets: summarizeByDate(assets, to, {}, data).assets,
        prices: data.prices ?? [],
        fxRates: data.fxRates ?? [],
        benchmarks
      })
    );
  } catch (error) {
    next(error);
  }
});

app.get("/api/theme-reports", async (_req, res, next) => {
  try {
    res.json(await listThemeReports());
  } catch (error) {
    next(error);
  }
});

app.get("/api/history", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    const range = historyRangeSchema.parse(req.query.range ?? "1m");
    res.json(await buildHistoryResponse(targetDate, range));
  } catch (error) {
    next(error);
  }
});

app.post("/api/prices/refresh", async (_req, res, next) => {
  try {
    const assets = await listTickerAssets();
    const results = [];
    const needsUsdRate = assets.some((asset) => asset.currency === "USD" || asset.market === "us");
    const liveUsdRate = needsUsdRate ? await fetchUsdKrwRate() : null;
    if (liveUsdRate) {
      await upsertFxRateHistory({
        baseCurrency: "USD",
        quoteCurrency: "KRW",
        rateDate: liveUsdRate.date,
        rate: liveUsdRate.rate,
        source: "yahoo"
      });
    }

    await fillPriceHistory();

    const quotes = new Map<string, ReturnType<typeof fetchLatestQuote>>();
    for (const asset of assets) {
      try {
        const key = `${asset.market}:${asset.ticker?.trim().toUpperCase()}`;
        if (!quotes.has(key)) quotes.set(key, fetchLatestQuote(asset));
        const quote = await quotes.get(key)!;
        const fxRate =
          asset.currency === "USD" || asset.market === "us"
            ? liveUsdRate!
            : { rate: asset.fxRateToKrw, date: quote.date };
        const purchaseFxRate =
          asset.currency === "USD" || asset.market === "us"
            ? await resolvePurchaseFxRate(asset.purchaseFxRateToKrw, asset.valuationDate)
            : asset.purchaseFxRateToKrw;
        await updateAssetPrice({
          id: asset.id,
          currentValue: quote.price,
          purchaseFxRateToKrw: purchaseFxRate,
          fxRateToKrw: fxRate.rate,
          source: quote.source
        });
        await upsertAssetPriceHistory({
          market: asset.market,
          ticker: asset.ticker ?? quote.symbol,
          priceDate: quote.date,
          closePrice: quote.price,
          currency: asset.currency,
          source: quote.source
        });
        results.push({
          assetId: asset.id,
          name: asset.name,
          ticker: asset.ticker,
          ok: true,
          price: quote.price,
          date: quote.date,
          source: quote.source,
          fxRateToKrw: fxRate.rate
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "가격 업데이트 실패";
        await markAssetPriceError(asset.id, message);
        results.push({
          assetId: asset.id,
          name: asset.name,
          ticker: asset.ticker,
          ok: false,
          message
        });
      }
    }

    if (results.some((result) => result.ok)) {
      await dataChanged();
      await buildAndSaveDashboard(today());
    }

    res.json({ updatedAt: new Date().toISOString(), results });
  } catch (error) {
    next(error);
  }
});

app.post("/api/prices/history/refresh", async (req, res, next) => {
  try {
    const input = historyRefreshSchema.parse(req.body);
    if (input.startDate > input.endDate) {
      throw new Error("시작일은 종료일보다 늦을 수 없습니다.");
    }

    const assets = uniqueTickerAssets(await listTickerAssetsForHistory());
    const results = [];

    for (const asset of assets) {
      try {
        const quotes = await fetchHistoricalQuotes(asset, input.startDate, input.endDate);
        for (const quote of quotes) {
          await upsertAssetPriceHistory({
            market: asset.market,
            ticker: asset.ticker ?? quote.symbol,
            priceDate: quote.date,
            closePrice: quote.price,
            currency: quote.currency,
            source: quote.source
          });
        }
        results.push({
          ticker: asset.ticker,
          market: asset.market,
          ok: true,
          count: quotes.length,
          source: "yahoo"
        });
      } catch (error) {
        results.push({
          ticker: asset.ticker,
          market: asset.market,
          ok: false,
          count: 0,
          message: error instanceof Error ? error.message : "과거 가격 조회 실패"
        });
      }
    }

    let fxResult: { ok: boolean; count: number; message?: string } | null = null;
    if (assets.some((asset) => asset.currency === "USD" || asset.market === "us")) {
      try {
        const rates = await fetchUsdKrwHistory(input.startDate, input.endDate);
        for (const rate of rates) {
          await upsertFxRateHistory({
            baseCurrency: "USD",
            quoteCurrency: "KRW",
            rateDate: rate.date,
            rate: rate.rate,
            source: rate.source
          });
        }
        fxResult = { ok: true, count: rates.length };
      } catch (error) {
        fxResult = {
          ok: false,
          count: 0,
          message: error instanceof Error ? error.message : "과거 환율 조회 실패"
        };
      }
    }

    if (results.some((result) => result.ok) || fxResult?.ok) {
      await dataChanged();
    }

    res.json({ updatedAt: new Date().toISOString(), startDate: input.startDate, endDate: input.endDate, results, fxResult });
  } catch (error) {
    next(error);
  }
});

app.get("/api/prices", async (req, res, next) => {
  try {
    res.json(await listTickerPrices(z.string().trim().min(1).parse(req.query.ticker)));
  } catch (error) {
    next(error);
  }
});

app.get("/api/stocks/:ticker", async (req, res, next) => {
  try {
    const ticker = z.string().trim().toUpperCase().regex(/^[A-Z0-9.\-]{1,15}$/, "티커를 확인해주세요.").parse(req.params.ticker);
    const [stored, fetched, figures] = await Promise.all([
      listTickerPrices(ticker),
      fetchTickerHistory(ticker, shiftDate(today(), -3 * 365 - 1), today()).catch(() => []),
      fetchStockFigures(ticker).catch(() => null)
    ]);
    // Stored closes win, so the latest price here is the one the rest of the app uses.
    const older = fetched.filter((item) => !stored.length || item.date < stored[0].date);
    const prices = [...older.map(({ date, price, currency }) => ({ date, price, currency })), ...stored];
    if (!prices.length) throw new Error("시세를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.");
    res.json({ prices, figures });
  } catch (error) {
    next(error);
  }
});

app.get("/api/tickers/search", async (req, res, next) => {
  try {
    const query = z.string().min(2).parse(req.query.q);
    const market = z.enum(["domestic", "us", "other"]).optional().parse(req.query.market);
    res.json({ results: await searchTickers(query, market) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/fx/usd-krw", async (req, res, next) => {
  try {
    const date = req.query.date === undefined ? undefined : z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.date);
    res.json(await fetchUsdKrwRate(date));
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof z.ZodError) {
    res.status(400).json({ message: validationMessage(error), issues: error.issues });
    return;
  }

  if (error instanceof CashShortageError) {
    res.status(409).json({ message: error.message, code: "cash_shortage" });
    return;
  }

  if (error instanceof pg.DatabaseError) {
    console.error(error);
    res.status(500).json({ message: "데이터베이스에 저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요." });
    return;
  }

  if (error instanceof Error) {
    res.status(400).json({ message: error.message });
    return;
  }

  console.error(error);
  res.status(500).json({ message: "서버에서 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." });
});

app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});

// Valuing every day of the "all" range is the dominant cost of a dashboard load. Its inputs only
// change when accounts/assets/transactions/prices are written, so memoize it in-process and
// invalidate on writes rather than recomputing on every read.
let dataVersion = 0;
const valuationCache = new Map<string, ReturnType<typeof loadValuation>>();

async function dataChanged() {
  dataVersion += 1;
  valuationCache.clear();
  await expireDashboardSnapshots();
}

async function runMaturityCheck() {
  const matured = await processMaturedBonds(today());
  if (matured.length > 0) {
    await dataChanged();
  }
}

async function buildSummary(targetDate: string, types: AssetType[] | null = null) {
  const { assets, data } = await valuationFor(targetDate, "all");
  const shown = types ? assets.filter((asset) => types.includes(asset.type)) : assets;
  const summary = summarizeByDate(shown, targetDate, await transactionTotalsUntil(targetDate, types), data);
  return { ...summary, dayChange: dayChange(summary.assets, targetDate, data) };
}

async function buildScopedHistory(targetDate: string, types: AssetType[]) {
  const { assets, data, startDate, endDate, days } = await valuationFor(targetDate, "all");
  const shown = assets.filter((asset) => types.includes(asset.type));
  return projectHistory(shown, startDate, endDate, days, data, types);
}

async function buildDashboardData(targetDate: string): Promise<DashboardData> {
  const [accounts, summary, current, valuation, transactions] = await Promise.all([
    listAccounts(),
    buildSummary(targetDate),
    buildSummary(today()),
    valuationFor(targetDate, "all"),
    listTransactions()
  ]);

  return {
    date: targetDate,
    accounts,
    summary,
    positions: aggregatePositions(summary.assets),
    currentAssets: current.assets,
    currentPositions: aggregatePositions(current.assets),
    history: valuation.points,
    transactions,
    syncedAt: new Date().toISOString(),
    isSnapshot: false
  };
}

async function buildAndSaveDashboard(targetDate: string): Promise<DashboardData> {
  await runMaturityCheck();
  const version = dataVersion;
  const data = await buildDashboardData(targetDate);
  if (version !== dataVersion) return data;

  const { date, syncedAt: _syncedAt, isSnapshot: _isSnapshot, ...payload } = data;
  const snapshot = await saveDashboardSnapshot(date, payload);
  // A write that landed while saving has already expired older screens; expire this one too.
  if (version !== dataVersion) await expireDashboardSnapshots();
  return { ...data, syncedAt: snapshot.syncedAt };
}

async function buildHistoryResponse(targetDate: string, range: HistoryRange) {
  await runMaturityCheck();
  const { startDate, endDate, points } = await valuationFor(targetDate, range);
  return { range, startDate, endDate, points };
}

function valuationFor(targetDate: string, range: HistoryRange) {
  const key = `${today()}:${range}:${targetDate}`;
  const cached = valuationCache.get(key);
  if (cached) return cached;

  const valuation = loadValuation(targetDate, range);
  valuationCache.set(key, valuation);
  valuation.catch(() => valuationCache.delete(key));
  return valuation;
}

/** Headline figures and charts share this one data set, so the same date always shows the same total. */
async function loadValuation(targetDate: string, range: HistoryRange) {
  const { startDate, endDate, days } = historyWindow(await listAssets(), await listAssetsForHistory(targetDate), targetDate, range);
  const assets = await listAssetsForHistory(maxDate([endDate, today()]));
  const assetIds = assets.map((asset) => asset.id);
  // Reach back past weekends and holidays so the first days also have a price.
  const lookupStart = shiftDate(minDate([startDate, targetDate]), -14);
  const lookupEnd = maxDate([endDate, today()]);
  const [prices, fxRates, quantities, cashValues, manualValues] = await Promise.all([
    listAssetPriceHistory(lookupStart, lookupEnd, uniqueTickerKeys(assets)),
    listFxRateHistory("USD", "KRW", lookupStart, lookupEnd),
    listAssetQuantityHistory(assetIds),
    listCashValueHistory(assetIds),
    listAssetValueHistory(assetIds)
  ]);
  const data: HistoricalValuationData = { prices, fxRates, quantities, cashValues, manualValues, currentFrom: today() };
  return { assets, data, startDate, endDate, days, points: await projectHistory(assets, startDate, endDate, days, data) };
}

async function projectHistory(
  assets: AssetWithAccount[],
  startDate: string,
  endDate: string,
  days: number,
  data: HistoricalValuationData,
  types: AssetType[] | null = null
) {
  const [dailyIncome, initialIncome] = await Promise.all([
    transactionTotalsByDate(startDate, endDate, types),
    transactionTotalsUntil(shiftDate(startDate, -1), types)
  ]);
  const incomesByDate = Object.fromEntries(
    dailyIncome.map((item) => [item.date, { realizedGainKrw: item.realizedGainKrw, dividendIncomeKrw: item.dividendIncomeKrw }])
  );
  return buildProjectionHistory(assets, endDate, days, incomesByDate, initialIncome, data);
}

function today() {
  return koreanDateString();
}

function rangeToDays(range: HistoryRange): number {
  switch (range) {
    case "1w":
      return 7;
    case "3m":
      return 90;
    case "6m":
      return 180;
    case "1y":
      return 365;
    case "all":
      return 730;
    case "1m":
    default:
      return 30;
  }
}

const maxHistoryDays = 1826;

function historyWindow(
  currentAssets: AssetWithAccount[],
  heldAssets: AssetWithAccount[],
  targetDate: string,
  range: HistoryRange
) {
  if (range !== "all") {
    const days = rangeToDays(range);
    return {
      startDate: shiftDate(targetDate, -(days - 1)),
      endDate: targetDate,
      days
    };
  }

  // Show everything since the first purchase, and upcoming unlock dates as far as the limit allows.
  const firstDate = minDate([targetDate, ...heldAssets.map((asset) => asset.valuationDate)]);
  const lastDate = maxDate([targetDate, today(), ...currentAssets.map((asset) => effectiveLiquidFrom(asset))]);
  const endDate = minDate([lastDate, maxDate([targetDate, today(), shiftDate(firstDate, maxHistoryDays - 1)])]);
  const days = Math.min(maxHistoryDays, daysInclusive(firstDate, endDate));

  return {
    startDate: shiftDate(endDate, -(days - 1)),
    endDate,
    days
  };
}

function minDate(dates: string[]) {
  return dates.reduce((min, date) => (date < min ? date : min));
}

function maxDate(dates: string[]) {
  return dates.reduce((max, date) => (date > max ? date : max));
}

function daysInclusive(startDate: string, endDate: string) {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function shiftDate(dateValue: string, days: number) {
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function uniqueTickerKeys(assets: Awaited<ReturnType<typeof listAssets>>) {
  const seen = new Set<string>();
  return assets
    .filter((asset) => asset.ticker?.trim())
    .map((asset) => ({ market: asset.market, ticker: asset.ticker?.trim().toUpperCase() ?? "" }))
    .filter((asset) => {
      const key = `${asset.market}:${asset.ticker}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Fills whatever daily prices and rates are missing since each asset was first held. */
async function fillPriceHistory() {
  const endDate = today();
  const assets = await listTickerAssetsForHistory();
  const fill = async (label: string, firstDate: string, storedDates: string[], save: (startDate: string) => Promise<void>) => {
    try {
      await save(historyFetchStart(firstDate, storedDates, endDate));
    } catch (error) {
      console.warn(`${label} 과거 시세를 채우지 못했습니다.`, error);
    }
  };

  await Promise.all(
    uniqueTickerAssets(assets).map(async (asset) => {
      const ticker = asset.ticker!.trim().toUpperCase();
      const firstDate = minDate(
        assets.filter((item) => item.market === asset.market && item.ticker?.trim().toUpperCase() === ticker).map((item) => item.valuationDate)
      );
      const stored = await listAssetPriceHistory(firstDate, endDate, [{ market: asset.market, ticker }]);
      await fill(ticker, firstDate, stored.map((item) => item.priceDate), async (startDate) => {
        for (const quote of await fetchHistoricalQuotes(asset, startDate, endDate)) {
          await upsertAssetPriceHistory({
            market: asset.market,
            ticker,
            priceDate: quote.date,
            closePrice: quote.price,
            currency: quote.currency,
            source: quote.source
          });
        }
      });
    })
  );

  const usdAssets = (await listAssetsForHistory(endDate)).filter((asset) => asset.currency === "USD" || asset.market === "us");
  if (usdAssets.length === 0) return;
  const firstDate = minDate(usdAssets.map((asset) => asset.valuationDate));
  const stored = await listFxRateHistory("USD", "KRW", firstDate, endDate);
  await fill("USD/KRW", firstDate, stored.map((item) => item.rateDate), async (startDate) => {
    for (const rate of await fetchUsdKrwHistory(startDate, endDate)) {
      await upsertFxRateHistory({ baseCurrency: "USD", quoteCurrency: "KRW", rateDate: rate.date, rate: rate.rate, source: rate.source });
    }
  });
}

function uniqueTickerAssets(assets: Awaited<ReturnType<typeof listTickerAssetsForHistory>>) {
  const seen = new Set<string>();
  return assets.filter((asset) => {
    if (!asset.ticker?.trim()) return false;
    const key = `${asset.market}:${asset.ticker?.trim().toUpperCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function resolvePurchaseFxRate(currentRate: number, purchaseDate: string) {
  if (currentRate && currentRate !== 1) {
    return currentRate;
  }

  const quote = await fetchUsdKrwRate(purchaseDate);
  return quote.rate;
}
