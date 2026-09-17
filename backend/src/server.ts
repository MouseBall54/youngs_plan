import "./env.js";
import cors from "cors";
import express from "express";
import { z } from "zod";
import {
  createAccount,
  createAsset,
  createSimulationIncome,
  createTransaction,
  deleteAccount,
  deleteAsset,
  deleteSimulationIncome,
  deleteTransaction,
  getDashboardSnapshot,
  getLatestFxRateOnOrBefore,
  listAssetQuantityHistory,
  listAssetPriceHistory,
  listAccounts,
  listAssets,
  listAssetsForHistory,
  listFxRateHistory,
  listPositions,
  listSimulationIncomes,
  listStoredHistory,
  listTickerAssets,
  listTickerAssetsForHistory,
  listTransactions,
  markAssetPriceError,
  processMaturedBonds,
  saveDashboardSnapshot,
  transactionTotalsByDate,
  transactionTotalsUntil,
  updateAccount,
  updateAsset,
  updateAssetPrice,
  updateSimulationIncome,
  updateTransaction,
  upsertAssetPriceHistory,
  upsertFxRateHistory
} from "./db.js";
import { fetchHistoricalQuotes, fetchLatestQuote, fetchUsdKrwHistory, fetchUsdKrwRate, searchTickers } from "./price.js";
import type { DashboardData } from "./types.js";
import type { HistoricalValuationData } from "./valuation.js";
import { buildProjectionHistory, effectiveLiquidFrom, mergeHistoryPoints, summarizeByDate, valueAssetsForDate } from "./valuation.js";

async function currentFxHistoricalData(targetDate: string): Promise<HistoricalValuationData> {
  const rate = await getLatestFxRateOnOrBefore("USD", "KRW", targetDate);
  return { fxRates: rate ? [rate] : [] };
}

const app = express();
const port = Number(process.env.PORT ?? 4000);

app.use(cors());
app.use(express.json());
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const accountSchema = z.object({
  name: z.string().min(1),
  institution: z.string().optional().nullable(),
  iconKey: z.string().trim().max(40).optional().nullable(),
  liquidityRestricted: z.coerce.boolean().default(false),
  liquidityUnlockDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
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

const assetSchema = z.object({
  accountId: z.string().min(1),
  type: z.enum(["stock", "real_estate", "cash", "bond", "dividend"]),
  name: z.string().min(1),
  market: z.enum(["domestic", "us", "other"]).default("domestic"),
  ticker: z.string().optional().nullable(),
  currency: z.string().min(3).max(3).default("KRW"),
  quantity: z.coerce.number().nonnegative().optional().nullable(),
  averageCost: z.coerce.number().nonnegative().optional().nullable(),
  currentValue: z.coerce.number().nonnegative().optional().nullable(),
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  purchaseFxRateToKrw: z.coerce.number().positive().default(1),
  fxRateToKrw: z.coerce.number().positive().default(1),
  liquidFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  maturityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  maturityAmount: z.coerce.number().nonnegative().optional().nullable(),
  maturityCurrency: z.string().min(3).max(3).optional().nullable(),
  maturityFxRateToKrw: z.coerce.number().positive().optional().nullable(),
  autoConvertOnMaturity: z.coerce.boolean().optional().nullable(),
  notes: z.string().optional().nullable()
});

const transactionSchema = z.discriminatedUnion("transactionType", [
  z.object({
    transactionType: z.literal("buy"),
    accountId: z.string().min(1),
    type: z.enum(["stock", "real_estate", "cash", "bond", "dividend"]),
    name: z.string().min(1),
    market: z.enum(["domestic", "us", "other"]).default("domestic"),
    ticker: z.string().optional().nullable(),
    currency: z.string().min(3).max(3).default("KRW"),
    quantity: z.coerce.number().nonnegative().optional().nullable(),
    price: z.coerce.number().nonnegative().optional().nullable(),
    amount: z.coerce.number().nonnegative().optional().nullable(),
    currentValue: z.coerce.number().nonnegative().optional().nullable(),
    transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    purchaseFxRateToKrw: z.coerce.number().positive().default(1),
    fxRateToKrw: z.coerce.number().positive().default(1),
    liquidFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    maturityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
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
    currency: z.string().min(3).max(3).default("KRW"),
    fxRateToKrw: z.coerce.number().positive().default(1),
    transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().optional().nullable()
  }),
  z.object({
    transactionType: z.literal("dividend"),
    assetId: z.string().min(1).optional().nullable(),
    positionKey: z.string().min(1).optional().nullable(),
    amount: z.coerce.number().positive(),
    currency: z.string().min(3).max(3).default("KRW"),
    fxRateToKrw: z.coerce.number().positive().default(1),
    transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().optional().nullable()
  })
]);

const historyRangeSchema = z.enum(["1w", "1m", "3m", "6m", "1y", "all"]).default("1m");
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
    if (!snapshot) {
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
    const data = await buildDashboardData(targetDate);
    res.json(await saveDashboardDataSnapshot(data));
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
    invalidateHistoryCache();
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
      res.status(404).json({ message: "Account not found" });
      return;
    }
    invalidateHistoryCache();
    res.json(account);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/accounts/:id", async (req, res, next) => {
  try {
    const deleted = await deleteAccount(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "Account not found" });
      return;
    }
    invalidateHistoryCache();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/assets", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    await runMaturityCheck(targetDate);
    const assets = await listAssets();
    res.json(valueAssetsForDate(assets, targetDate, await currentFxHistoricalData(targetDate)));
  } catch (error) {
    next(error);
  }
});

app.get("/api/positions", async (req, res, next) => {
  try {
    const targetDate = String(req.query.date ?? today());
    await runMaturityCheck(targetDate);
    res.json(await listPositions(targetDate, await currentFxHistoricalData(targetDate)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/assets", async (req, res, next) => {
  try {
    const input = assetSchema.parse(req.body);
    const asset = await createAsset(input);
    invalidateHistoryCache();
    res.status(201).json(asset);
  } catch (error) {
    next(error);
  }
});

app.put("/api/assets/:id", async (req, res, next) => {
  try {
    const input = assetSchema.parse(req.body);
    const asset = await updateAsset({ id: req.params.id, ...input });
    if (!asset) {
      res.status(404).json({ message: "Asset not found" });
      return;
    }
    invalidateHistoryCache();
    res.json(asset);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/assets/:id", async (req, res, next) => {
  try {
    const deleted = await deleteAsset(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "Asset not found" });
      return;
    }
    invalidateHistoryCache();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/transactions", async (_req, res, next) => {
  try {
    await runMaturityCheck(today());
    res.json(await listTransactions());
  } catch (error) {
    next(error);
  }
});

app.post("/api/transactions", async (req, res, next) => {
  try {
    const input = transactionSchema.parse(req.body);
    const transaction = await createTransaction(input);
    invalidateHistoryCache();
    res.status(201).json(transaction);
  } catch (error) {
    next(error);
  }
});

app.put("/api/transactions/:id", async (req, res, next) => {
  try {
    const input = transactionSchema.parse(req.body);
    const transaction = await updateTransaction(req.params.id, input);
    if (!transaction) {
      res.status(404).json({ message: "Transaction not found" });
      return;
    }
    invalidateHistoryCache();
    res.json(transaction);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/transactions/:id", async (req, res, next) => {
  try {
    const deleted = await deleteTransaction(req.params.id);
    if (!deleted) {
      res.status(404).json({ message: "Transaction not found" });
      return;
    }
    invalidateHistoryCache();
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
      res.status(404).json({ message: "Simulation income not found" });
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
      res.status(404).json({ message: "Simulation income not found" });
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
    await runMaturityCheck(targetDate);
    const assets = await listAssets();
    const income = await transactionTotalsUntil(targetDate);
    res.json(summarizeByDate(assets, targetDate, income, await currentFxHistoricalData(targetDate)));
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

    for (const asset of assets) {
      try {
        const quote = await fetchLatestQuote(asset);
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
      invalidateHistoryCache();
      await saveDashboardDataSnapshot(await buildDashboardData(today()));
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
      invalidateHistoryCache();
    }

    res.json({ updatedAt: new Date().toISOString(), startDate: input.startDate, endDate: input.endDate, results, fxResult });
  } catch (error) {
    next(error);
  }
});

app.get("/api/tickers/search", async (req, res, next) => {
  try {
    const query = z.string().min(2).parse(req.query.q);
    const market = z.enum(["domestic", "us", "other"]).parse(req.query.market ?? "us");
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
    res.status(400).json({ message: "Invalid request", issues: error.issues });
    return;
  }

  if (error instanceof Error) {
    res.status(400).json({ message: error.message });
    return;
  }

  console.error(error);
  res.status(500).json({ message: "Internal server error" });
});

app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});

// The "all" range history computation (up to 1826 days x assets) is the dominant cost of a
// dashboard load. Its inputs only change when accounts/assets/transactions/prices are actually
// written, so we memoize it in-process and invalidate on writes rather than recomputing on every
// read (page load, tab switch, date navigation).
let historyDataVersion = 0;
const historyResultCache = new Map<string, { version: number; result: Awaited<ReturnType<typeof computeHistoryResponse>> }>();

function invalidateHistoryCache() {
  historyDataVersion += 1;
  historyResultCache.clear();
}

async function runMaturityCheck(targetDate: string) {
  const matured = await processMaturedBonds(maturityProcessDate(targetDate));
  if (matured.length > 0) {
    invalidateHistoryCache();
  }
}

async function buildDashboardData(targetDate: string): Promise<DashboardData> {
  await runMaturityCheck(targetDate);
  const fxData = await currentFxHistoricalData(targetDate);
  const [accounts, assets, income, positions, history, transactions] = await Promise.all([
    listAccounts(),
    listAssets(),
    transactionTotalsUntil(targetDate),
    listPositions(targetDate, fxData),
    buildHistoryResponse(targetDate, "all", { processMaturity: false }),
    listTransactions()
  ]);

  return {
    date: targetDate,
    accounts,
    summary: summarizeByDate(assets, targetDate, income, fxData),
    positions,
    history: history.points,
    transactions,
    syncedAt: new Date().toISOString(),
    isSnapshot: false
  };
}

async function saveDashboardDataSnapshot(data: DashboardData): Promise<DashboardData> {
  const snapshot = await saveDashboardSnapshot(data.date, {
    accounts: data.accounts,
    summary: data.summary,
    positions: data.positions,
    history: data.history,
    transactions: data.transactions
  });

  return {
    ...data,
    syncedAt: snapshot.syncedAt,
    isSnapshot: false
  };
}

async function buildHistoryResponse(
  targetDate: string,
  range: z.infer<typeof historyRangeSchema>,
  options: { processMaturity?: boolean } = {}
) {
  if (options.processMaturity !== false) {
    await runMaturityCheck(targetDate);
  }

  const cacheKey = `${range}:${targetDate}`;
  const cached = historyResultCache.get(cacheKey);
  if (cached && cached.version === historyDataVersion) {
    return cached.result;
  }

  const result = await computeHistoryResponse(targetDate, range);
  historyResultCache.set(cacheKey, { version: historyDataVersion, result });
  return result;
}

async function computeHistoryResponse(targetDate: string, range: z.infer<typeof historyRangeSchema>) {
  const currentAssets = await listAssets();
  const preliminaryWindow = historyWindow(currentAssets, targetDate, range);
  const assets = await listAssetsForHistory(preliminaryWindow.endDate);
  const rangeWindow = historyWindow(assets, targetDate, range);
  const startDate = rangeWindow.startDate;
  const dailyIncome = await transactionTotalsByDate(startDate, rangeWindow.endDate);
  const initialIncome = await transactionTotalsUntil(shiftDate(startDate, -1));
  const incomesByDate = Object.fromEntries(
    dailyIncome.map((item) => [item.date, { realizedGainKrw: item.realizedGainKrw, dividendIncomeKrw: item.dividendIncomeKrw }])
  );
  const tickerKeys = uniqueTickerKeys(assets);
  const [priceHistory, fxHistory, quantityHistory] = await Promise.all([
    listAssetPriceHistory(startDate, rangeWindow.endDate, tickerKeys),
    assets.some((asset) => asset.currency === "USD" || asset.market === "us")
      ? listFxRateHistory("USD", "KRW", startDate, rangeWindow.endDate)
      : Promise.resolve([]),
    listAssetQuantityHistory(assets.map((asset) => asset.id))
  ]);
  const projection = buildProjectionHistory(assets, rangeWindow.endDate, rangeWindow.days, incomesByDate, initialIncome, {
    prices: priceHistory,
    fxRates: fxHistory,
    quantities: quantityHistory
  });
  const stored = await listStoredHistory(
    projection[0]?.date ?? rangeWindow.startDate,
    rangeWindow.endDate,
    assets.map((asset) => asset.id)
  );

  return {
    range,
    startDate: projection[0]?.date ?? rangeWindow.startDate,
    endDate: rangeWindow.endDate,
    points: mergeHistoryPoints(projection, stored)
  };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function maturityProcessDate(_targetDate: string) {
  return today();
}

function rangeToDays(range: z.infer<typeof historyRangeSchema>): number {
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

function historyWindow(
  assets: Awaited<ReturnType<typeof listAssets>>,
  targetDate: string,
  range: z.infer<typeof historyRangeSchema>
) {
  if (range !== "all") {
    const days = rangeToDays(range);
    return {
      startDate: shiftDate(targetDate, -(days - 1)),
      endDate: targetDate,
      days
    };
  }

  const startDate = minDate([targetDate, ...assets.map((asset) => asset.valuationDate)]);
  const endDate = maxDate([targetDate, ...assets.map((asset) => effectiveLiquidFrom(asset))]);
  const days = Math.min(1826, daysInclusive(startDate, endDate));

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
