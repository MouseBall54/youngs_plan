import "./env.js";
import pg from "pg";
import { randomUUID } from "node:crypto";
import type {
  Account,
  AssetMarket,
  AssetPriceHistory,
  AssetPosition,
  AssetTransactionLot,
  AssetQuantityHistory,
  AssetType,
  AssetTransaction,
  AssetValuation,
  AssetValueHistory,
  AssetWithAccount,
  CashValueHistory,
  DashboardSnapshotPayload,
  FxRateHistory,
  HistoryPoint,
  PriceSource,
  SimulationAvailability,
  SimulationIncome,
  SimulationIncomeType,
  ThemeReport,
  ThemeReportPayload,
  TransactionType
} from "./types.js";
import { koreanDateString } from "./date.js";
import { estimateAssetCostKrw, estimateAssetValueKrw } from "./valuation.js";
import { matchSalesFifo } from "./fifo.js";

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

export class CashShortageError extends Error {
  constructor(
    readonly shortage: number,
    readonly currency: string
  ) {
    super(`계좌 현금이 ${shortage.toLocaleString("ko-KR", { maximumFractionDigits: 2 })} ${currency} 부족합니다.`);
  }
}

/** externalDeposit: cover missing account cash by recording money that came from outside the account. */
type CashOptions = { externalDeposit?: boolean };

async function withTransaction<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const accountColumns = `
  id,
  name,
  institution,
  icon_key AS "iconKey",
  liquidity_restricted AS "liquidityRestricted",
  liquidity_unlock_date::text AS "liquidityUnlockDate",
  liquidity_restriction_reason AS "liquidityRestrictionReason",
  archived_at AS "archivedAt",
  created_at AS "createdAt"
`;
const assetColumns = `
  a.id,
  a.account_id AS "accountId",
  a.type,
  a.name,
  a.market,
  a.ticker,
  a.currency,
  a.quantity::float AS "quantity",
  a.average_cost::float AS "averageCost",
  a.current_value::float AS "currentValue",
  a.valuation_date::text AS "valuationDate",
  a.purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
  a.fx_rate_to_krw::float AS "fxRateToKrw",
  a.price_source AS "priceSource",
  a.last_price_at AS "lastPriceAt",
  a.last_price_error AS "lastPriceError",
  a.liquid_from::text AS "liquidFrom",
  a.maturity_date::text AS "maturityDate",
  a.maturity_amount::float AS "maturityAmount",
  a.maturity_currency AS "maturityCurrency",
  a.maturity_fx_rate_to_krw::float AS "maturityFxRateToKrw",
  a.auto_convert_on_maturity AS "autoConvertOnMaturity",
  a.matured_at AS "maturedAt",
  a.notes,
  a.created_at AS "createdAt",
  ac.name AS "accountName",
  ac.institution,
  ac.liquidity_restricted AS "accountLiquidityRestricted",
  ac.liquidity_unlock_date::text AS "accountLiquidityUnlockDate",
  ac.liquidity_restriction_reason AS "accountLiquidityRestrictionReason"
`;
const transactionColumns = `
  t.id,
  t.asset_id AS "assetId",
  t.position_key AS "positionKey",
  t.account_id AS "accountId",
  ac.name AS "accountName",
  ac.institution,
  t.transaction_type AS "transactionType",
  t.transaction_date::text AS "transactionDate",
  t.quantity::float AS "quantity",
  t.price::float AS "price",
  t.amount::float AS "amount",
  t.fee::float AS "fee",
  t.currency,
  t.fx_rate_to_krw::float AS "fxRateToKrw",
  t.realized_gain_krw::float AS "realizedGainKrw",
  t.dividend_income_krw::float AS "dividendIncomeKrw",
  t.notes,
  t.created_at AS "createdAt",
  ai.name AS "assetName",
  ai.ticker,
  ai.type AS "assetType",
  ai.market AS "assetMarket"
`;
const assetPriceHistoryColumns = `
  market,
  ticker,
  price_date::text AS "priceDate",
  close_price::float AS "closePrice",
  currency,
  source,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;
const fxRateHistoryColumns = `
  base_currency AS "baseCurrency",
  quote_currency AS "quoteCurrency",
  rate_date::text AS "rateDate",
  rate::float,
  source,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;
const simulationIncomeColumns = `
  si.id,
  si.account_id AS "accountId",
  ac.name AS "accountName",
  si.type,
  si.name,
  si.amount_krw::float AS "amountKrw",
  si.start_date::text AS "startDate",
  si.end_date::text AS "endDate",
  si.repeats_indefinitely AS "repeatsIndefinitely",
  si.availability,
  si.unlock_date::text AS "unlockDate",
  si.note,
  si.created_at AS "createdAt",
  si.updated_at AS "updatedAt"
`;

type AccountMutationInput = {
  name: string;
  institution?: string | null;
  iconKey?: string | null;
  liquidityRestricted?: boolean;
  liquidityUnlockDate?: string | null;
  liquidityRestrictionReason?: string | null;
  cashKrw?: number | null;
  cashUsd?: number | null;
  cashUsdFxRateToKrw?: number | null;
};

export async function listAccounts(): Promise<Account[]> {
  const result = await pool.query<Account>(`SELECT ${accountColumns} FROM asset_accounts ORDER BY created_at DESC`);
  return result.rows;
}

export async function createAccount(input: AccountMutationInput): Promise<Account> {
  const client = await pool.connect();
  const id = randomUUID();
  try {
    await client.query("BEGIN");
    const result = await client.query<Account>(
      `INSERT INTO asset_accounts (id, name, institution, icon_key, liquidity_restricted, liquidity_unlock_date, liquidity_restriction_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${accountColumns}`,
      [
        id,
        input.name,
        input.institution ?? null,
        input.iconKey?.trim() || "bank",
        input.liquidityRestricted ?? false,
        input.liquidityRestricted ? input.liquidityUnlockDate ?? null : null,
        input.liquidityRestricted ? input.liquidityRestrictionReason ?? null : null
      ]
    );
    const account = result.rows[0];
    await setAccountCashBalancesWithClient(client, account.id, input);
    await client.query("COMMIT");
    return account;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateAccount(id: string, input: AccountMutationInput): Promise<Account | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<Account>(
      `UPDATE asset_accounts
       SET name = $2,
           institution = $3,
           icon_key = $4,
           liquidity_restricted = $5,
           liquidity_unlock_date = $6,
           liquidity_restriction_reason = $7
       WHERE id = $1
       RETURNING ${accountColumns}`,
      [
        id,
        input.name,
        input.institution ?? null,
        input.iconKey?.trim() || "bank",
        input.liquidityRestricted ?? false,
        input.liquidityRestricted ? input.liquidityUnlockDate ?? null : null,
        input.liquidityRestricted ? input.liquidityRestrictionReason ?? null : null
      ]
    );
    const account = result.rows[0] ?? null;
    if (account) {
      await setAccountCashBalancesWithClient(client, account.id, input);
    }
    await client.query("COMMIT");
    return account;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Archived accounts leave the pickers but keep their trades and realized gains. */
export async function setAccountArchived(id: string, archived: boolean): Promise<Account | null> {
  if (archived) {
    const held = await pool.query(
      "SELECT 1 FROM asset_items WHERE account_id = $1 AND COALESCE(quantity, current_value, 0) > 0 LIMIT 1",
      [id]
    );
    if ((held.rowCount ?? 0) > 0) throw new Error("보유 자산이나 현금이 남아 있는 계좌는 보관할 수 없습니다.");
  }
  const result = await pool.query<Account>(
    `UPDATE asset_accounts SET archived_at = CASE WHEN $2 THEN now() END WHERE id = $1 RETURNING ${accountColumns}`,
    [id, archived]
  );
  return result.rows[0] ?? null;
}

export async function deleteAccount(id: string): Promise<boolean> {
  const result = await pool.query("DELETE FROM asset_accounts WHERE id = $1", [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function listAssets(): Promise<AssetWithAccount[]> {
  const result = await pool.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE (
       (a.quantity IS NOT NULL AND a.quantity > 0)
       OR (a.quantity IS NULL AND COALESCE(a.current_value, 0) > 0)
     )
     ORDER BY a.created_at DESC`
  );
  return result.rows;
}

export async function listAssetsForHistory(endDate: string): Promise<AssetWithAccount[]> {
  const result = await pool.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.valuation_date <= $1
     ORDER BY a.valuation_date ASC, a.created_at ASC`,
    [endDate]
  );
  return result.rows;
}

async function getAssetById(client: pg.Pool | pg.PoolClient, id: string): Promise<AssetWithAccount | null> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.id = $1`,
    [id]
  );
  return result.rows[0] ?? null;
}

function assertAssetAmounts(input: {
  type: string;
  quantity?: number | null;
  averageCost?: number | null;
  currentValue?: number | null;
}): void {
  const hasQuantity = input.quantity != null;
  const hasPrice = input.averageCost != null;
  const requiresLot = input.type === "stock" || input.type === "dividend";
  if (hasQuantity !== hasPrice || (requiresLot && !hasQuantity)) {
    throw new Error("수량과 단가를 모두 숫자로 입력해 주세요.");
  }
  if (!hasQuantity && input.currentValue == null) {
    throw new Error("수량과 단가 또는 평가액을 입력해 주세요.");
  }
}

export async function createAsset(input: {
  accountId: string;
  type: string;
  name: string;
  market: string;
  ticker?: string | null;
  currency: string;
  quantity?: number | null;
  averageCost?: number | null;
  currentValue?: number | null;
  valuationDate: string;
  purchaseFxRateToKrw?: number | null;
  fxRateToKrw?: number | null;
  liquidFrom: string;
  maturityDate?: string | null;
  maturityAmount?: number | null;
  maturityCurrency?: string | null;
  maturityFxRateToKrw?: number | null;
  autoConvertOnMaturity?: boolean | null;
  notes?: string | null;
}): Promise<AssetWithAccount> {
  assertAssetAmounts(input);
  const id = randomUUID();
  const result = await pool.query<AssetWithAccount>(
    `WITH inserted AS (
       INSERT INTO asset_items (
         id, account_id, type, name, market, ticker, currency, quantity, average_cost,
         current_value, valuation_date, purchase_fx_rate_to_krw, fx_rate_to_krw, liquid_from,
         maturity_date, maturity_amount, maturity_currency, maturity_fx_rate_to_krw, auto_convert_on_maturity, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING
         id,
         account_id AS "accountId",
         type,
         name,
         market,
         ticker,
         currency,
         quantity::float AS "quantity",
         average_cost::float AS "averageCost",
         current_value::float AS "currentValue",
         valuation_date::text AS "valuationDate",
         purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
         fx_rate_to_krw::float AS "fxRateToKrw",
         price_source AS "priceSource",
         last_price_at AS "lastPriceAt",
         last_price_error AS "lastPriceError",
         liquid_from::text AS "liquidFrom",
         maturity_date::text AS "maturityDate",
         maturity_amount::float AS "maturityAmount",
         maturity_currency AS "maturityCurrency",
         maturity_fx_rate_to_krw::float AS "maturityFxRateToKrw",
         auto_convert_on_maturity AS "autoConvertOnMaturity",
         matured_at AS "maturedAt",
         notes,
         created_at AS "createdAt"
     )
     SELECT
       i.*,
       ac.name AS "accountName",
       ac.institution,
       ac.liquidity_restricted AS "accountLiquidityRestricted",
       ac.liquidity_unlock_date::text AS "accountLiquidityUnlockDate",
       ac.liquidity_restriction_reason AS "accountLiquidityRestrictionReason"
     FROM inserted i
     JOIN asset_accounts ac ON ac.id = i."accountId"`,
    [
      id,
      input.accountId,
      input.type,
      input.name,
      input.market,
      input.ticker?.trim() || null,
      input.currency,
      input.quantity ?? null,
      input.averageCost ?? null,
      input.currentValue ?? null,
      input.valuationDate,
      input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1,
      input.fxRateToKrw ?? 1,
      input.liquidFrom,
      input.type === "bond" ? input.maturityDate ?? null : null,
      input.type === "bond" ? input.maturityAmount ?? null : null,
      input.type === "bond" ? input.maturityCurrency?.trim().toUpperCase() || input.currency : null,
      input.type === "bond" ? input.maturityFxRateToKrw ?? input.fxRateToKrw ?? 1 : null,
      input.type === "bond" ? input.autoConvertOnMaturity ?? true : true,
      input.notes ?? null
    ]
  );
  await saveAssetSnapshot(result.rows[0]);
  return result.rows[0];
}

async function createAssetWithClient(
  client: pg.PoolClient,
  input: Parameters<typeof createAsset>[0]
): Promise<AssetWithAccount> {
  assertAssetAmounts(input);
  const id = randomUUID();
  const result = await client.query<AssetWithAccount>(
    `WITH inserted AS (
       INSERT INTO asset_items (
         id, account_id, type, name, market, ticker, currency, quantity, average_cost,
         current_value, valuation_date, purchase_fx_rate_to_krw, fx_rate_to_krw, liquid_from,
         maturity_date, maturity_amount, maturity_currency, maturity_fx_rate_to_krw, auto_convert_on_maturity, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING
         id,
         account_id AS "accountId",
         type,
         name,
         market,
         ticker,
         currency,
         quantity::float AS "quantity",
         average_cost::float AS "averageCost",
         current_value::float AS "currentValue",
         valuation_date::text AS "valuationDate",
         purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
         fx_rate_to_krw::float AS "fxRateToKrw",
         price_source AS "priceSource",
         last_price_at AS "lastPriceAt",
         last_price_error AS "lastPriceError",
         liquid_from::text AS "liquidFrom",
         maturity_date::text AS "maturityDate",
         maturity_amount::float AS "maturityAmount",
         maturity_currency AS "maturityCurrency",
         maturity_fx_rate_to_krw::float AS "maturityFxRateToKrw",
         auto_convert_on_maturity AS "autoConvertOnMaturity",
         matured_at AS "maturedAt",
         notes,
         created_at AS "createdAt"
     )
     SELECT
       i.*,
       ac.name AS "accountName",
       ac.institution,
       ac.liquidity_restricted AS "accountLiquidityRestricted",
       ac.liquidity_unlock_date::text AS "accountLiquidityUnlockDate",
       ac.liquidity_restriction_reason AS "accountLiquidityRestrictionReason"
     FROM inserted i
     JOIN asset_accounts ac ON ac.id = i."accountId"`,
    [
      id,
      input.accountId,
      input.type,
      input.name,
      input.market,
      input.ticker?.trim() || null,
      input.currency,
      input.quantity ?? null,
      input.averageCost ?? null,
      input.currentValue ?? null,
      input.valuationDate,
      input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1,
      input.fxRateToKrw ?? 1,
      input.liquidFrom,
      input.type === "bond" ? input.maturityDate ?? null : null,
      input.type === "bond" ? input.maturityAmount ?? null : null,
      input.type === "bond" ? input.maturityCurrency?.trim().toUpperCase() || input.currency : null,
      input.type === "bond" ? input.maturityFxRateToKrw ?? input.fxRateToKrw ?? 1 : null,
      input.type === "bond" ? input.autoConvertOnMaturity ?? true : true,
      input.notes ?? null
    ]
  );
  await saveAssetSnapshotWithClient(client, result.rows[0]);
  return result.rows[0];
}

export async function updateAsset(input: {
  id: string;
  accountId: string;
  type: string;
  name: string;
  market: string;
  ticker?: string | null;
  currency: string;
  quantity?: number | null;
  averageCost?: number | null;
  currentValue?: number | null;
  valuationDate: string;
  purchaseFxRateToKrw?: number | null;
  fxRateToKrw?: number | null;
  liquidFrom: string;
  maturityDate?: string | null;
  maturityAmount?: number | null;
  maturityCurrency?: string | null;
  maturityFxRateToKrw?: number | null;
  autoConvertOnMaturity?: boolean | null;
  notes?: string | null;
}, options: CashOptions = {}): Promise<AssetWithAccount | null> {
  assertAssetAmounts(input);
  return withTransaction((client) => updateAssetWithClient(client, input, options));
}

/** All or nothing, so purchases shown as one asset never end up half changed. */
export async function updateAssets(inputs: Array<Parameters<typeof updateAsset>[0]>, options: CashOptions = {}): Promise<AssetWithAccount[]> {
  inputs.forEach(assertAssetAmounts);
  return withTransaction(async (client) => {
    const assets: AssetWithAccount[] = [];
    for (const input of inputs) {
      const asset = await updateAssetWithClient(client, input, options);
      if (!asset) throw new Error("자산을 찾을 수 없습니다.");
      assets.push(asset);
    }
    return assets;
  });
}

async function updateAssetWithClient(
  client: pg.PoolClient,
  input: Parameters<typeof updateAsset>[0],
  options: CashOptions
): Promise<AssetWithAccount | null> {
  await client.query("SELECT id FROM asset_items WHERE id = $1 FOR UPDATE", [input.id]);
  const before = await getAssetById(client, input.id);
  if (!before) return null;
  const asset = await updateAssetRowWithClient(client, input);
  if (!asset) return null;
  if (before.type === "cash" && asset.type === "cash" && before.currency === asset.currency) {
    const difference = (asset.currentValue ?? 0) - (before.currentValue ?? 0);
    if (Math.abs(difference) >= cashEpsilon) await recordCashAdjustmentWithClient(client, asset, difference, koreanDateString());
  } else {
    await syncBuyTransactionWithClient(client, before, asset, options);
  }
  await saveAssetSnapshotWithClient(client, asset);
  return asset;
}

async function updateAssetRowWithClient(
  client: pg.PoolClient,
  input: Parameters<typeof updateAsset>[0]
): Promise<AssetWithAccount | null> {
  const result = await client.query<AssetWithAccount>(
    `WITH updated AS (
       UPDATE asset_items
       SET account_id = $2,
           type = $3,
           name = $4,
           market = $5,
           ticker = $6,
           currency = $7,
           quantity = $8,
           average_cost = $9,
           current_value = $10,
           valuation_date = $11,
           purchase_fx_rate_to_krw = $12,
           fx_rate_to_krw = $13,
           liquid_from = $14,
           maturity_date = $15,
           maturity_amount = $16,
           maturity_currency = $17,
           maturity_fx_rate_to_krw = $18,
           auto_convert_on_maturity = $19,
           notes = $20,
           price_source = 'manual',
           last_price_error = NULL
       WHERE id = $1
       RETURNING
         id,
         account_id AS "accountId",
         type,
         name,
         market,
         ticker,
         currency,
         quantity::float AS "quantity",
         average_cost::float AS "averageCost",
         current_value::float AS "currentValue",
         valuation_date::text AS "valuationDate",
         purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
         fx_rate_to_krw::float AS "fxRateToKrw",
         price_source AS "priceSource",
         last_price_at AS "lastPriceAt",
         last_price_error AS "lastPriceError",
         liquid_from::text AS "liquidFrom",
         maturity_date::text AS "maturityDate",
         maturity_amount::float AS "maturityAmount",
         maturity_currency AS "maturityCurrency",
         maturity_fx_rate_to_krw::float AS "maturityFxRateToKrw",
         auto_convert_on_maturity AS "autoConvertOnMaturity",
         matured_at AS "maturedAt",
         notes,
         created_at AS "createdAt"
     )
     SELECT
       u.*,
       ac.name AS "accountName",
       ac.institution,
       ac.liquidity_restricted AS "accountLiquidityRestricted",
       ac.liquidity_unlock_date::text AS "accountLiquidityUnlockDate",
       ac.liquidity_restriction_reason AS "accountLiquidityRestrictionReason"
     FROM updated u
     JOIN asset_accounts ac ON ac.id = u."accountId"`,
    [
      input.id,
      input.accountId,
      input.type,
      input.name,
      input.market,
      input.ticker?.trim() || null,
      input.currency,
      input.quantity ?? null,
      input.averageCost ?? null,
      input.currentValue ?? null,
      input.valuationDate,
      input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1,
      input.fxRateToKrw ?? 1,
      input.liquidFrom,
      input.type === "bond" ? input.maturityDate ?? null : null,
      input.type === "bond" ? input.maturityAmount ?? null : null,
      input.type === "bond" ? input.maturityCurrency?.trim().toUpperCase() || input.currency : null,
      input.type === "bond" ? input.maturityFxRateToKrw ?? input.fxRateToKrw ?? 1 : null,
      input.type === "bond" ? input.autoConvertOnMaturity ?? true : true,
      input.notes ?? null
    ]
  );
  return result.rows[0] ?? null;
}

async function syncBuyTransactionWithClient(
  client: pg.PoolClient,
  before: AssetWithAccount,
  asset: AssetWithAccount,
  options: CashOptions & { creditCash?: boolean; fee?: number; notes?: string | null }
): Promise<void> {
  await client.query("UPDATE asset_transactions SET position_key = $2 WHERE asset_id = $1", [asset.id, assetPositionKey(asset)]);

  const changesPurchase =
    before.quantity !== asset.quantity ||
    before.averageCost !== asset.averageCost ||
    before.purchaseFxRateToKrw !== asset.purchaseFxRateToKrw ||
    before.valuationDate !== asset.valuationDate ||
    before.currency !== asset.currency ||
    before.accountId !== asset.accountId ||
    options.fee !== undefined ||
    options.creditCash !== undefined;
  if (!changesPurchase) return;

  const sold = await client.query("SELECT 1 FROM asset_transaction_lots WHERE asset_id = $1 LIMIT 1", [asset.id]);
  if ((sold.rowCount ?? 0) > 0) {
    throw new Error("매도 이력이 있는 매수는 수량, 단가, 매수일, 환율을 바꿀 수 없습니다. 먼저 매도 거래를 삭제해 주세요.");
  }

  const buyResult = await client.query<{ id: string; amount: number | null; fee: number }>(
    `SELECT id, amount::float AS "amount", fee::float AS "fee" FROM asset_transactions
     WHERE asset_id = $1 AND transaction_type = 'buy' ORDER BY created_at ASC LIMIT 1 FOR UPDATE`,
    [asset.id]
  );
  const buy = buyResult.rows[0];
  if (!buy) return;

  const paid = await restoreBuyCashWithClient(client, buy.id);
  const amount = asset.quantity !== null && asset.averageCost !== null ? asset.quantity * asset.averageCost : buy.amount;
  const fee = options.fee ?? buy.fee;
  const updated = await client.query<AssetTransaction>(
    `WITH i AS (
       UPDATE asset_transactions
       SET account_id = $2, transaction_date = $3, quantity = $4, price = $5, amount = $6, currency = $7,
           fx_rate_to_krw = $8, fee = $9, realized_gain_krw = $10
       WHERE id = $1
       RETURNING *
     )
     SELECT ${transactionColumns.replaceAll("t.", "i.")}
     FROM i
     JOIN asset_accounts ac ON ac.id = i.account_id
     LEFT JOIN asset_items ai ON ai.id = i.asset_id`,
    [
      buy.id,
      asset.accountId,
      asset.valuationDate,
      asset.quantity,
      asset.averageCost,
      amount,
      asset.currency,
      asset.purchaseFxRateToKrw,
      fee,
      -Math.round(fee * asset.purchaseFxRateToKrw) || 0
    ]
  );
  // Buys entered before cash tracking never touched the balance, so leave cash alone for them.
  if (options.creditCash ?? paid !== null) {
    const isSameCash = before.accountId === asset.accountId && before.currency === asset.currency;
    const covered = paid && isSameCash ? coveredShortage(paid, (buy.amount ?? 0) + buy.fee, (amount ?? 0) + fee) : undefined;
    await deductAccountCashForBuyWithClient(client, updated.rows[0], asset, options, covered);
  }
}


export async function deleteAsset(id: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const buyResult = await client.query<{ id: string }>(
      "SELECT id FROM asset_transactions WHERE asset_id = $1 AND transaction_type = 'buy' ORDER BY created_at ASC LIMIT 1",
      [id]
    );
    await client.query("DELETE FROM asset_transactions WHERE asset_id = $1 AND transaction_type = 'deposit'", [id]);
    if (buyResult.rows[0]) return deleteTransactionWithClient(client, buyResult.rows[0].id);
    await assertCashUnused(client, id);

    const result = await client.query("DELETE FROM asset_items WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  });
}

export async function listTickerAssets(): Promise<AssetWithAccount[]> {
  const result = await pool.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE NULLIF(trim(a.ticker), '') IS NOT NULL
       AND (
         (a.quantity IS NOT NULL AND a.quantity > 0)
         OR (a.quantity IS NULL AND COALESCE(a.current_value, 0) > 0)
       )
     ORDER BY a.created_at DESC`
  );
  return result.rows;
}

export async function listTickerAssetsForHistory(): Promise<AssetWithAccount[]> {
  const result = await pool.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE NULLIF(trim(a.ticker), '') IS NOT NULL
     ORDER BY a.market ASC, upper(trim(a.ticker)) ASC, a.created_at ASC`
  );
  return result.rows;
}

export async function listAssetQuantityHistory(assetIds: string[]): Promise<AssetQuantityHistory[]> {
  if (assetIds.length === 0) {
    return [];
  }

  const result = await pool.query<AssetQuantityHistory>(
    `WITH sold AS (
       SELECT l.asset_id, t.transaction_date AS date, SUM(l.quantity) AS quantity
       FROM asset_transaction_lots l
       JOIN asset_transactions t ON t.id = l.transaction_id
       WHERE l.asset_id = ANY($1::text[])
       GROUP BY l.asset_id, t.transaction_date
     ), days AS (
       SELECT id AS asset_id, valuation_date AS date FROM asset_items WHERE id = ANY($1::text[])
       UNION
       SELECT asset_id, date FROM sold
     )
     SELECT d.asset_id AS "assetId", d.date::text AS "date",
       (a.quantity + COALESCE((SELECT SUM(s.quantity) FROM sold s WHERE s.asset_id = d.asset_id AND s.date > d.date), 0))::float
         AS "quantity"
     FROM days d
     JOIN asset_items a ON a.id = d.asset_id
     WHERE a.quantity IS NOT NULL
     ORDER BY d.date ASC`,
    [assetIds]
  );
  return result.rows;
}

/** Past cash balances: today's balance with every later cash movement taken back out. */
export async function listCashValueHistory(assetIds: string[]): Promise<CashValueHistory[]> {
  const result = await pool.query<CashValueHistory>(
    `WITH events AS (
       SELECT l.asset_id, t.transaction_date AS date,
         CASE WHEN t.transaction_type = 'buy' THEN -l.amount ELSE l.amount END AS amount
       FROM asset_transaction_cash_links l
       JOIN asset_transactions t ON t.id = l.transaction_id
       WHERE l.asset_id = ANY($1::text[])
       UNION ALL
       SELECT t.asset_id, t.transaction_date, t.amount
       FROM asset_transactions t
       WHERE t.asset_id = ANY($1::text[]) AND t.transaction_type = 'buy'
     ), days AS (
       SELECT id AS asset_id, valuation_date AS date FROM asset_items WHERE id = ANY($1::text[])
       UNION
       SELECT asset_id, date FROM events
     )
     SELECT d.asset_id AS "assetId", d.date::text AS "date",
       GREATEST(0, COALESCE(a.current_value, 0)
         - COALESCE((SELECT SUM(e.amount) FROM events e WHERE e.asset_id = d.asset_id AND e.date > d.date), 0))::float AS "value"
     FROM days d
     JOIN asset_items a ON a.id = d.asset_id
     WHERE a.type = 'cash'
     ORDER BY d.date ASC`,
    [assetIds]
  );
  return result.rows;
}

/** Saved values of assets that have no market price, oldest first. */
export async function listAssetValueHistory(assetIds: string[]): Promise<AssetValueHistory[]> {
  const result = await pool.query<AssetValueHistory>(
    `SELECT h.asset_id AS "assetId", h.valuation_date::text AS "date", h.current_value::float AS "value"
     FROM asset_value_history h
     JOIN asset_items a ON a.id = h.asset_id
     WHERE h.asset_id = ANY($1::text[]) AND a.type <> 'cash' AND NULLIF(trim(a.ticker), '') IS NULL AND h.current_value IS NOT NULL
     ORDER BY h.valuation_date ASC`,
    [assetIds]
  );
  return result.rows;
}

export async function upsertAssetPriceHistory(input: {
  market: AssetMarket;
  ticker: string;
  priceDate: string;
  closePrice: number;
  currency: string;
  source?: PriceSource;
}): Promise<AssetPriceHistory> {
  const result = await pool.query<AssetPriceHistory>(
    `INSERT INTO asset_price_history (market, ticker, price_date, close_price, currency, source)
     VALUES ($1, upper(trim($2)), $3, $4, upper(trim($5)), $6)
     ON CONFLICT (market, ticker, price_date)
     DO UPDATE SET
       close_price = EXCLUDED.close_price,
       currency = EXCLUDED.currency,
       source = EXCLUDED.source,
       updated_at = now()
     RETURNING ${assetPriceHistoryColumns}`,
    [input.market, input.ticker, input.priceDate, input.closePrice, input.currency, input.source ?? "manual"]
  );
  return result.rows[0];
}

export async function listAssetPriceHistory(
  startDate: string,
  endDate: string,
  tickers?: Array<{ market: AssetMarket; ticker: string }>
): Promise<AssetPriceHistory[]> {
  const tickerKeys = tickers?.map((item) => `${item.market}:${item.ticker.trim().toUpperCase()}`) ?? null;
  const result = await pool.query<AssetPriceHistory>(
    `SELECT ${assetPriceHistoryColumns}
     FROM asset_price_history
     WHERE price_date BETWEEN $1 AND $2
       AND ($3::text[] IS NULL OR market || ':' || upper(trim(ticker)) = ANY($3::text[]))
     ORDER BY price_date ASC, market ASC, ticker ASC`,
    [startDate, endDate, tickerKeys]
  );
  return result.rows;
}

export async function listTickerPrices(ticker: string): Promise<Array<{ date: string; price: number; currency: string }>> {
  const result = await pool.query<{ date: string; price: number; currency: string }>(
    `SELECT price_date::text AS "date", close_price::float AS "price", currency
     FROM asset_price_history
     WHERE ticker = upper(trim($1))
     ORDER BY price_date ASC`,
    [ticker]
  );
  return result.rows;
}

export async function upsertFxRateHistory(input: {
  baseCurrency: string;
  quoteCurrency: string;
  rateDate: string;
  rate: number;
  source?: PriceSource;
}): Promise<FxRateHistory> {
  const result = await pool.query<FxRateHistory>(
    `INSERT INTO fx_rate_history (base_currency, quote_currency, rate_date, rate, source)
     VALUES (upper(trim($1)), upper(trim($2)), $3, $4, $5)
     ON CONFLICT (base_currency, quote_currency, rate_date)
     DO UPDATE SET
       rate = EXCLUDED.rate,
       source = EXCLUDED.source,
       updated_at = now()
     RETURNING ${fxRateHistoryColumns}`,
    [input.baseCurrency, input.quoteCurrency, input.rateDate, input.rate, input.source ?? "manual"]
  );
  return result.rows[0];
}

export async function getLatestFxRateOnOrBefore(
  baseCurrency: string,
  quoteCurrency: string,
  onOrBefore: string
): Promise<FxRateHistory | null> {
  const result = await pool.query<FxRateHistory>(
    `SELECT ${fxRateHistoryColumns}
     FROM fx_rate_history
     WHERE base_currency = upper(trim($1))
       AND quote_currency = upper(trim($2))
       AND rate_date <= $3
     ORDER BY rate_date DESC
     LIMIT 1`,
    [baseCurrency, quoteCurrency, onOrBefore]
  );
  return result.rows[0] ?? null;
}

export async function listFxRateHistory(
  baseCurrency: string,
  quoteCurrency: string,
  startDate: string,
  endDate: string
): Promise<FxRateHistory[]> {
  const result = await pool.query<FxRateHistory>(
    `SELECT ${fxRateHistoryColumns}
     FROM fx_rate_history
     WHERE base_currency = upper(trim($1))
       AND quote_currency = upper(trim($2))
       AND rate_date BETWEEN $3 AND $4
     ORDER BY rate_date ASC`,
    [baseCurrency, quoteCurrency, startDate, endDate]
  );
  return result.rows;
}

export async function listSimulationIncomes(): Promise<SimulationIncome[]> {
  const result = await pool.query<SimulationIncome>(
    `SELECT ${simulationIncomeColumns}
     FROM simulation_incomes si
     LEFT JOIN asset_accounts ac ON ac.id = si.account_id
     ORDER BY si.start_date ASC, si.created_at ASC`
  );
  return result.rows;
}

export async function createSimulationIncome(input: {
  accountId?: string | null;
  type: SimulationIncomeType;
  name: string;
  amountKrw: number;
  startDate: string;
  endDate?: string | null;
  repeatsIndefinitely: boolean;
  availability: SimulationAvailability;
  unlockDate?: string | null;
  note?: string | null;
}): Promise<SimulationIncome> {
  const id = randomUUID();
  const result = await pool.query<SimulationIncome>(
    `WITH inserted AS (
       INSERT INTO simulation_incomes (
         id, account_id, type, name, amount_krw, start_date, end_date, repeats_indefinitely, availability, unlock_date, note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *
     )
     SELECT ${simulationIncomeColumns}
     FROM inserted si
     LEFT JOIN asset_accounts ac ON ac.id = si.account_id`,
    [
      id,
      input.accountId ?? null,
      input.type,
      input.name,
      input.amountKrw,
      input.startDate,
      input.type === "monthly" && !input.repeatsIndefinitely ? input.endDate ?? null : null,
      input.type === "monthly" ? input.repeatsIndefinitely : false,
      input.availability,
      input.availability === "unlock_date" ? input.unlockDate ?? null : null,
      input.note ?? ""
    ]
  );
  return result.rows[0];
}

export async function updateSimulationIncome(
  id: string,
  input: {
    accountId?: string | null;
    type: SimulationIncomeType;
    name: string;
    amountKrw: number;
    startDate: string;
    endDate?: string | null;
    repeatsIndefinitely: boolean;
    availability: SimulationAvailability;
    unlockDate?: string | null;
    note?: string | null;
  }
): Promise<SimulationIncome | null> {
  const result = await pool.query<SimulationIncome>(
    `WITH updated AS (
       UPDATE simulation_incomes
       SET account_id = $2,
           type = $3,
           name = $4,
           amount_krw = $5,
           start_date = $6,
           end_date = $7,
           repeats_indefinitely = $8,
           availability = $9,
           unlock_date = $10,
           note = $11,
           updated_at = now()
       WHERE id = $1
       RETURNING *
     )
     SELECT ${simulationIncomeColumns}
     FROM updated si
     LEFT JOIN asset_accounts ac ON ac.id = si.account_id`,
    [
      id,
      input.accountId ?? null,
      input.type,
      input.name,
      input.amountKrw,
      input.startDate,
      input.type === "monthly" && !input.repeatsIndefinitely ? input.endDate ?? null : null,
      input.type === "monthly" ? input.repeatsIndefinitely : false,
      input.availability,
      input.availability === "unlock_date" ? input.unlockDate ?? null : null,
      input.note ?? ""
    ]
  );
  return result.rows[0] ?? null;
}

export async function deleteSimulationIncome(id: string): Promise<boolean> {
  const result = await pool.query("DELETE FROM simulation_incomes WHERE id = $1", [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function updateAssetPrice(input: {
  id: string;
  currentValue: number;
  purchaseFxRateToKrw?: number;
  fxRateToKrw?: number;
  source: Exclude<PriceSource, "manual">;
}): Promise<AssetWithAccount | null> {
  const result = await pool.query<AssetWithAccount>(
    `WITH updated AS (
       UPDATE asset_items
       SET current_value = $2,
           purchase_fx_rate_to_krw = COALESCE($3, purchase_fx_rate_to_krw),
           fx_rate_to_krw = COALESCE($4, fx_rate_to_krw),
           price_source = $5,
           last_price_at = now(),
           last_price_error = NULL
       WHERE id = $1
       RETURNING
         id,
         account_id AS "accountId",
         type,
         name,
         market,
         ticker,
         currency,
         quantity::float AS "quantity",
         average_cost::float AS "averageCost",
         current_value::float AS "currentValue",
         valuation_date::text AS "valuationDate",
         purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
         fx_rate_to_krw::float AS "fxRateToKrw",
         price_source AS "priceSource",
         last_price_at AS "lastPriceAt",
         last_price_error AS "lastPriceError",
         liquid_from::text AS "liquidFrom",
         maturity_date::text AS "maturityDate",
         maturity_amount::float AS "maturityAmount",
         maturity_currency AS "maturityCurrency",
         maturity_fx_rate_to_krw::float AS "maturityFxRateToKrw",
         auto_convert_on_maturity AS "autoConvertOnMaturity",
         matured_at AS "maturedAt",
         notes,
         created_at AS "createdAt"
     )
     SELECT
       u.*,
       ac.name AS "accountName",
       ac.institution,
       ac.liquidity_restricted AS "accountLiquidityRestricted",
       ac.liquidity_unlock_date::text AS "accountLiquidityUnlockDate",
       ac.liquidity_restriction_reason AS "accountLiquidityRestrictionReason"
     FROM updated u
     JOIN asset_accounts ac ON ac.id = u."accountId"`,
    [input.id, input.currentValue, input.purchaseFxRateToKrw ?? null, input.fxRateToKrw ?? null, input.source]
  );
  const asset = result.rows[0] ?? null;
  if (asset) {
    await saveAssetSnapshot(asset);
  }
  return asset;
}

export async function markAssetPriceError(id: string, message: string): Promise<void> {
  await pool.query("UPDATE asset_items SET last_price_error = $2 WHERE id = $1", [id, message]);
}

export async function saveDashboardSnapshot(
  targetDate: string,
  payload: DashboardSnapshotPayload
): Promise<{ targetDate: string; payload: DashboardSnapshotPayload; syncedAt: string }> {
  const result = await pool.query<{ targetDate: string; payload: DashboardSnapshotPayload; syncedAt: string }>(
    `INSERT INTO dashboard_snapshots (snapshot_key, target_date, payload)
     VALUES ('dashboard', $1, $2::jsonb)
     ON CONFLICT (snapshot_key, target_date)
     DO UPDATE SET
       payload = EXCLUDED.payload,
       synced_at = now()
     RETURNING target_date::text AS "targetDate", payload, synced_at AS "syncedAt"`,
    [targetDate, JSON.stringify(payload)]
  );
  return result.rows[0];
}

/** Saved screens are kept but no longer served until they are rebuilt from the new data. */
export async function expireDashboardSnapshots(): Promise<void> {
  await pool.query("UPDATE dashboard_snapshots SET synced_at = 'epoch' WHERE synced_at <> 'epoch'");
}

export async function getDashboardSnapshot(
  targetDate: string
): Promise<{ targetDate: string; payload: DashboardSnapshotPayload; syncedAt: string } | null> {
  const result = await pool.query<{ targetDate: string; payload: DashboardSnapshotPayload; syncedAt: string }>(
    `SELECT target_date::text AS "targetDate", payload, synced_at AS "syncedAt"
     FROM dashboard_snapshots
     WHERE snapshot_key = 'dashboard'
       AND target_date = $1
     LIMIT 1`,
    [targetDate]
  );
  return result.rows[0] ?? null;
}

export async function saveAssetSnapshot(asset: AssetWithAccount): Promise<void> {
  await saveAssetSnapshotWithClient(pool, asset);
}

async function saveAssetSnapshotWithClient(client: pg.Pool | pg.PoolClient, asset: AssetWithAccount): Promise<void> {
  if (asset.type !== "cash" && !asset.ticker) {
    // Nothing else remembers what an asset without a market price was worth: keep the price paid, then each new value from today on.
    await client.query("DELETE FROM asset_value_history WHERE asset_id = $1 AND valuation_date <= $2", [asset.id, asset.valuationDate]);
    await insertValueHistory(client, { ...asset, currentValue: asset.averageCost ?? asset.currentValue });
    const today = koreanDateString();
    const latest = await client.query<{ value: number }>(
      `SELECT current_value::float AS "value" FROM asset_value_history WHERE asset_id = $1 ORDER BY valuation_date DESC LIMIT 1`,
      [asset.id]
    );
    if (latest.rows[0].value !== asset.currentValue) {
      await insertValueHistory(client, { ...asset, valuationDate: asset.valuationDate > today ? asset.valuationDate : today });
    }
    return;
  }
  await insertValueHistory(client, asset);
}

async function insertValueHistory(client: pg.Pool | pg.PoolClient, asset: AssetWithAccount): Promise<void> {
  await client.query(
    `INSERT INTO asset_value_history (
       asset_id, valuation_date, current_value, value_krw, cost_krw, purchase_fx_rate_to_krw, fx_rate_to_krw
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (asset_id, valuation_date)
     DO UPDATE SET
       current_value = EXCLUDED.current_value,
       value_krw = EXCLUDED.value_krw,
       cost_krw = EXCLUDED.cost_krw,
       purchase_fx_rate_to_krw = EXCLUDED.purchase_fx_rate_to_krw,
       fx_rate_to_krw = EXCLUDED.fx_rate_to_krw,
       updated_at = now()`,
    [
      asset.id,
      asset.valuationDate,
      asset.currentValue,
      estimateAssetValueKrw(asset),
      estimateAssetCostKrw(asset),
      asset.purchaseFxRateToKrw,
      asset.fxRateToKrw
    ]
  );
}

export async function listTransactions(): Promise<AssetTransaction[]> {
  const result = await pool.query<AssetTransaction>(
    `SELECT ${transactionColumns}
     FROM asset_transactions t
     JOIN asset_accounts ac ON ac.id = t.account_id
     LEFT JOIN asset_items ai ON ai.id = t.asset_id
     ORDER BY t.transaction_date DESC, t.created_at DESC`
  );
  return attachTransactionLots(pool, result.rows);
}

const ofTypes = "(SELECT a.type FROM asset_items a WHERE a.id = asset_transactions.asset_id)";

/** Limited to trades of these asset types, if given. */
export async function transactionTotalsUntil(targetDate: string, types: AssetType[] | null = null): Promise<{
  realizedGainKrw: number;
  dividendIncomeKrw: number;
}> {
  const result = await pool.query<{ realizedGainKrw: number; dividendIncomeKrw: number }>(
    `SELECT
       COALESCE(SUM(realized_gain_krw), 0)::float AS "realizedGainKrw",
       COALESCE(SUM(dividend_income_krw), 0)::float AS "dividendIncomeKrw"
     FROM asset_transactions
     WHERE transaction_date <= $1 AND ($2::text[] IS NULL OR ${ofTypes} = ANY($2))`,
    [targetDate, types]
  );
  return result.rows[0] ?? { realizedGainKrw: 0, dividendIncomeKrw: 0 };
}

/** Limited to trades of these asset types, if given. */
export async function transactionTotalsByDate(startDate: string, endDate: string, types: AssetType[] | null = null): Promise<
  Array<{ date: string; realizedGainKrw: number; dividendIncomeKrw: number }>
> {
  const result = await pool.query<{ date: string; realizedGainKrw: number; dividendIncomeKrw: number }>(
    `SELECT
       transaction_date::text AS "date",
       COALESCE(SUM(realized_gain_krw), 0)::float AS "realizedGainKrw",
       COALESCE(SUM(dividend_income_krw), 0)::float AS "dividendIncomeKrw"
     FROM asset_transactions
     WHERE transaction_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR ${ofTypes} = ANY($3))
     GROUP BY transaction_date
     ORDER BY transaction_date ASC`,
    [startDate, endDate, types]
  );
  return result.rows;
}

export async function createTransaction(input: {
  assetId?: string | null;
  positionKey?: string | null;
  accountId?: string | null;
  transactionType: TransactionType;
  transactionDate: string;
  type?: string;
  name?: string;
  market?: string;
  ticker?: string | null;
  liquidFrom?: string;
  quantity?: number | null;
  price?: number | null;
  amount?: number | null;
  /** Commission and tax, in the currency of the trade. */
  fee?: number | null;
  currentValue?: number | null;
  currency: string;
  purchaseFxRateToKrw?: number | null;
  fxRateToKrw?: number | null;
  maturityDate?: string | null;
  maturityAmount?: number | null;
  maturityCurrency?: string | null;
  maturityFxRateToKrw?: number | null;
  autoConvertOnMaturity?: boolean | null;
  notes?: string | null;
  creditCash?: boolean;
} & CashOptions): Promise<AssetTransaction> {
  return withTransaction((client) => createTransactionWithClient(client, input));
}

async function createTransactionWithClient(
  client: pg.PoolClient,
  input: Parameters<typeof createTransaction>[0],
  transactionId?: string,
  movesCash = true
): Promise<AssetTransaction> {
  let transaction: AssetTransaction;
  const fee = input.fee ?? 0;

  if (input.transactionType === "buy") {
    if (!input.accountId || !input.type || !input.name || !input.market) {
      throw new Error("매수 거래에는 계좌, 자산 분류, 자산명, 시장 정보가 필요합니다.");
    }
    const transactionCurrency = cashCurrencyForMarketCurrency(input.market, input.currency);
    // A house has a price but no share count; one unit keeps what was paid apart from what it is worth now.
    const isWhole = input.type !== "cash" && input.quantity == null && input.price == null && input.amount != null;
    const quantity = isWhole ? 1 : input.quantity ?? null;
    const price = isWhole ? input.amount! : input.price ?? null;

    const asset = await createAssetWithClient(client, {
      accountId: input.accountId,
      type: input.type,
      name: input.name,
      market: input.market,
      ticker: input.ticker,
      currency: transactionCurrency,
      quantity,
      averageCost: price,
      currentValue: input.currentValue ?? input.price ?? input.amount ?? null,
      valuationDate: input.transactionDate,
      purchaseFxRateToKrw: input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1,
      fxRateToKrw: input.fxRateToKrw ?? 1,
      liquidFrom: input.liquidFrom ?? input.transactionDate,
      maturityDate: input.maturityDate ?? null,
      maturityAmount: input.maturityAmount ?? null,
      maturityCurrency: input.maturityCurrency ?? transactionCurrency,
      maturityFxRateToKrw: input.maturityFxRateToKrw ?? input.fxRateToKrw ?? 1,
      autoConvertOnMaturity: input.autoConvertOnMaturity ?? true,
      notes: input.notes ?? null
    });
    transaction = await insertTransaction(client, {
      id: transactionId,
      assetId: asset.id,
      positionKey: assetPositionKey(asset),
      accountId: asset.accountId,
      transactionType: "buy",
      transactionDate: input.transactionDate,
      quantity,
      price,
      amount: input.amount ?? estimateNativeAmount(quantity, price),
      fee,
      currency: transactionCurrency,
      fxRateToKrw: input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1,
      realizedGainKrw: -Math.round(fee * (input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1)) || 0,
      dividendIncomeKrw: 0,
      notes: input.notes ?? null
    });
    if (input.type !== "cash" && (input.creditCash ?? movesCash)) {
      transaction.realizedGainKrw = await deductAccountCashForBuyWithClient(client, transaction, asset, input);
    }
  } else {
    if (!input.assetId && !input.positionKey) {
      throw new Error("매도/배당 거래에는 보유 자산 선택이 필요합니다.");
    }

    const lots = await listPositionLots(client, input);
    if (lots.length === 0) throw new Error("선택한 보유 자산을 찾을 수 없습니다.");
    const heldLots = lots.filter((lot) => lot.valuationDate <= input.transactionDate);
    const representativeAsset = heldLots[heldLots.length - 1] ?? lots[0];
    const positionKey = assetPositionKey(representativeAsset);
    const fxRate = input.fxRateToKrw ?? representativeAsset.fxRateToKrw;
    const isSell = input.transactionType === "sell";
    const quantity = isSell ? input.quantity ?? 0 : null;
    const price = isSell ? input.price ?? 0 : null;
    const amount = isSell ? quantity! * price! : input.amount ?? 0;

    if (isSell && (quantity! <= 0 || price! <= 0)) throw new Error("매도 수량과 매도 단가는 0보다 커야 합니다.");
    if (!isSell && amount <= 0) throw new Error("배당금은 0보다 커야 합니다.");
    if (!isSell && heldLots.length === 0) throw new Error("배당일이 첫 매수일보다 빠릅니다. 배당일을 확인해 주세요.");
    if (fee >= amount) throw new Error("수수료·세금이 거래 금액보다 작아야 합니다.");

    transaction = await insertTransaction(client, {
      id: transactionId,
      assetId: representativeAsset.id,
      positionKey,
      accountId: representativeAsset.accountId,
      transactionType: input.transactionType,
      transactionDate: input.transactionDate,
      quantity,
      price,
      amount,
      fee,
      currency: isSell
        ? cashCurrencyForMarketCurrency(representativeAsset.market, representativeAsset.currency)
        : input.currency || representativeAsset.currency,
      fxRateToKrw: fxRate,
      realizedGainKrw: 0,
      dividendIncomeKrw: isSell ? 0 : Math.round((amount - fee) * fxRate),
      notes: input.notes ?? null
    });
    if (isSell) {
      await rematchSales(client, positionKey, [...(await unmatchSales(client, positionKey)), transaction.id]);
      transaction = (await getTransactionById(client, transaction.id))!;
    }
    if (isSell ? input.creditCash ?? movesCash : input.creditCash) {
      const cashAsset = await addAccountCashWithClient(
        client,
        representativeAsset.accountId,
        cashMarketForCurrency(representativeAsset.market, transaction.currency),
        transaction.currency,
        amount - fee,
        fxRate,
        input.transactionDate,
        isSell ? "매도 대금 자동 반영" : "배당금 자동 반영"
      );
      await insertCashLink(client, transaction.id, cashAsset.id, amount - fee);
    }
  }

  return (await attachTransactionLots(client, [transaction]))[0];
}

export async function deleteTransaction(id: string, options: CashOptions = {}): Promise<boolean> {
  return withTransaction(async (client) => {
    // Both halves of a currency exchange or a transfer go together.
    const pair = /^(exchange|transfer)-.+-(in|out)$/.test(id) ? [id.replace(/-(in|out)$/, "-in"), id.replace(/-(in|out)$/, "-out")] : [id];
    let deleted = false;
    for (const item of pair) deleted = (await deleteTransactionWithClient(client, item)) || deleted;
    await settleCashWithClient(client, koreanDateString(), options);
    return deleted;
  });
}

async function deleteTransactionWithClient(client: pg.PoolClient, id: string): Promise<boolean> {
  const transactionResult = await client.query<{
    id: string;
    assetId: string | null;
    positionKey: string | null;
    transactionType: TransactionType;
    transactionDate: string;
    quantity: number | null;
    amount: number | null;
    fxRateToKrw: number;
  }>(
    `SELECT
         id,
         asset_id AS "assetId",
         position_key AS "positionKey",
         transaction_type AS "transactionType",
         transaction_date::text AS "transactionDate",
         quantity::float AS "quantity",
         amount::float AS "amount",
         fx_rate_to_krw::float AS "fxRateToKrw"
       FROM asset_transactions
       WHERE id = $1
       FOR UPDATE`,
    [id]
  );
  const transaction = transactionResult.rows[0];
  if (!transaction) {
    return false;
  }

  if (isZeroQuantityTransaction(transaction)) {
    return deleteZeroQuantityTransactionWithClient(client, transaction);
  }

  const asset = transaction.assetId ? await getAssetById(client, transaction.assetId) : null;
  const positionKey = asset ? assetPositionKey(asset) : transaction.positionKey;
  const sales =
    positionKey && (transaction.transactionType === "sell" || transaction.transactionType === "buy")
      ? await unmatchSales(client, positionKey)
      : [];

  if (transaction.transactionType === "maturity") {
    await client.query(
      `UPDATE asset_items a SET quantity = COALESCE(a.quantity, 0) + l.quantity, matured_at = NULL, auto_convert_on_maturity = false
       FROM asset_transaction_lots l WHERE l.asset_id = a.id AND l.transaction_id = $1`,
      [transaction.id]
    );
  }

  if (transaction.transactionType === "buy") {
    await restoreBuyCashWithClient(client, transaction.id);
  } else {
    for (const link of await listCashLinks(client, transaction.id)) {
      await changeCashWithClient(client, link.assetId, -link.amount, transaction.transactionDate);
    }
  }

  if (transaction.transactionType === "buy" && asset) {
    await assertNotMatured(client, asset.id);
    const others = (await listPositionLots(client, { positionKey })).filter((lot) => lot.id !== asset.id);
    if (others.length > 0) {
      await client.query("UPDATE asset_transactions SET asset_id = $2 WHERE asset_id = $1 AND transaction_type = 'dividend'", [asset.id, others[0].id]);
    }
    const dependents = await client.query(
      "SELECT 1 FROM asset_transactions WHERE asset_id = $1 AND transaction_type = 'dividend' LIMIT 1",
      [asset.id]
    );
    if (dependents.rowCount || (others.length === 0 && sales.length > 0)) {
      throw new Error("매도/배당 이력이 있는 마지막 매수입니다. 매도와 배당 거래를 먼저 삭제해 주세요.");
    }
    if (asset.type === "cash") await assertCashUnused(client, asset.id);
  }

  const result = await client.query("DELETE FROM asset_transactions WHERE id = $1", [id]);
  if (transaction.transactionType === "buy" && asset) {
    await client.query("DELETE FROM asset_transactions WHERE asset_id = $1 AND transaction_type = 'deposit'", [asset.id]);
    await client.query("DELETE FROM asset_items WHERE id = $1", [asset.id]);
  }
  if (positionKey && sales.length > 0) {
    await rematchSales(client, positionKey, sales.filter((saleId) => saleId !== id)).catch((error: Error) => {
      if (transaction.transactionType !== "buy") throw error;
      throw new Error("이 매수를 지우면 이미 매도한 수량이 모자랍니다. 먼저 매도 거래를 삭제하거나 고쳐 주세요.");
    });
  }

  return (result.rowCount ?? 0) > 0;
}

async function assertNotMatured(client: pg.PoolClient, assetId: string): Promise<void> {
  const matured = await client.query(
    `SELECT 1 FROM asset_transaction_lots l JOIN asset_transactions t ON t.id = l.transaction_id
     WHERE l.asset_id = $1 AND t.transaction_type = 'maturity' LIMIT 1`,
    [assetId]
  );
  if (matured.rowCount) throw new Error("만기 상환된 채권입니다. 만기 거래를 먼저 삭제해 주세요.");
}

/** Deleting cash that trades have used would erase money without a trace. */
async function assertCashUnused(client: pg.PoolClient, assetId: string): Promise<void> {
  const used = await client.query(
    `SELECT 1 FROM asset_transaction_cash_links l JOIN asset_transactions t ON t.id = l.transaction_id
     WHERE l.asset_id = $1 AND t.transaction_type <> 'deposit' LIMIT 1`,
    [assetId]
  );
  if (used.rowCount) throw new Error("거래에 쓰인 현금이라 지울 수 없습니다. 출금으로 기록하거나 계좌의 현금 잔액을 고쳐 주세요.");
}

function isZeroQuantityTransaction(transaction: { transactionType: TransactionType; quantity: number | null }): boolean {
  return (transaction.transactionType === "buy" || transaction.transactionType === "sell") && transaction.quantity === 0;
}

async function deleteZeroQuantityTransactionWithClient(
  client: pg.PoolClient,
  transaction: { id: string; assetId: string | null; positionKey: string | null; transactionType: TransactionType }
): Promise<boolean> {
  const result = await client.query("DELETE FROM asset_transactions WHERE id = $1", [transaction.id]);

  if (transaction.transactionType === "buy" && transaction.assetId) {
    const assetResult = await client.query<{ quantity: number | null }>(
      `SELECT quantity::float AS quantity
       FROM asset_items
       WHERE id = $1`,
      [transaction.assetId]
    );
    const assetQuantity = assetResult.rows[0]?.quantity ?? null;
    const dependentResult = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM asset_transactions
       WHERE id <> $2
         AND (
           asset_id = $1
           OR ($3::text IS NOT NULL AND position_key = $3)
           OR EXISTS (
             SELECT 1
             FROM asset_transaction_lots l
             WHERE l.transaction_id = asset_transactions.id
               AND l.asset_id = $1
           )
         )`,
      [transaction.assetId, transaction.id, transaction.positionKey]
    );

    if ((assetQuantity ?? 0) === 0 && Number(dependentResult.rows[0]?.count ?? 0) === 0) {
      await client.query("DELETE FROM asset_items WHERE id = $1", [transaction.assetId]);
    }
  }

  return (result.rowCount ?? 0) > 0;
}

export async function updateTransaction(
  id: string,
  input: Parameters<typeof createTransaction>[0]
): Promise<AssetTransaction | null> {
  return withTransaction(async (client) => {
    // Trades entered before cash tracking never touched the balance, so editing them must not either.
    const movesCash = (await listCashLinks(client, id)).length > 0;
    if (input.transactionType === "buy") {
      const updated = await updateBuyWithClient(client, id, input);
      if (updated) return updated;
    }
    if (!(await deleteTransactionWithClient(client, id))) return null;
    const transaction = await createTransactionWithClient(client, input, id, movesCash);
    await settleCashWithClient(client, input.transactionDate, input);
    return transaction;
  });
}

/** Changes a purchase in place, so its later sales, dividends and saved values stay attached. Undefined for zero-share leftovers. */
async function updateBuyWithClient(
  client: pg.PoolClient,
  id: string,
  input: Parameters<typeof createTransaction>[0]
): Promise<AssetTransaction | undefined> {
  const buy = await getTransactionById(client, id);
  if (!buy || buy.transactionType !== "buy" || buy.quantity === 0) return undefined;
  const asset = buy.assetId ? await getAssetById(client, buy.assetId) : null;
  if (!asset) throw new Error("자산과 연결이 끊긴 기록이라 고칠 수 없습니다. 필요 없으면 삭제해 주세요.");
  if (!input.accountId || !input.type || !input.name || !input.market) {
    throw new Error("매수 거래에는 계좌, 자산 분류, 자산명, 시장 정보가 필요합니다.");
  }

  const currency = cashCurrencyForMarketCurrency(input.market, input.currency);
  const isWhole = input.type !== "cash" && input.quantity == null && input.price == null && input.amount != null;
  const quantity = isWhole ? 1 : input.quantity ?? null;
  const price = isWhole ? input.amount! : input.price ?? null;
  const fxRate = input.purchaseFxRateToKrw ?? input.fxRateToKrw ?? 1;
  const links = await listCashLinks(client, id);
  const creditCash = input.type === "cash" ? false : input.creditCash ?? links.length > 0;
  const isSamePurchase =
    asset.accountId === input.accountId &&
    asset.currency === currency &&
    buy.quantity === quantity &&
    buy.price === price &&
    buy.transactionDate === input.transactionDate &&
    buy.fxRateToKrw === fxRate &&
    buy.fee === (input.fee ?? 0) &&
    (quantity !== null || buy.amount === (input.amount ?? buy.amount)) &&
    creditCash === links.length > 0;
  if (!isSamePurchase) await assertNotMatured(client, asset.id);

  const oldKey = assetPositionKey(asset);
  const sales = isSamePurchase ? [] : await unmatchSales(client, oldKey);
  const isOnlyLot = (await listPositionLots(client, { positionKey: oldKey })).length === 1;
  const before = (await getAssetById(client, asset.id))!;
  if (sales.length > 0 && isOnlyLot && (asset.accountId !== input.accountId || asset.currency !== currency)) {
    throw new Error("매도 이력이 있는 자산은 계좌와 통화를 바꿀 수 없습니다. 먼저 매도 거래를 삭제해 주세요.");
  }

  const row = {
    id: asset.id,
    accountId: input.accountId,
    type: input.type,
    name: input.name,
    market: input.market,
    ticker: input.ticker,
    currency,
    quantity: isSamePurchase ? before.quantity : quantity,
    averageCost: isSamePurchase ? before.averageCost : price,
    // Cash may have moved since it was entered; only the correction to the entry itself is applied.
    currentValue: input.type === "cash" ? (before.currentValue ?? 0) + (input.amount ?? 0) - (buy.amount ?? 0) : input.currentValue ?? price,
    valuationDate: isSamePurchase ? before.valuationDate : input.transactionDate,
    purchaseFxRateToKrw: isSamePurchase ? before.purchaseFxRateToKrw : fxRate,
    fxRateToKrw: input.fxRateToKrw ?? before.fxRateToKrw,
    liquidFrom: input.liquidFrom ?? input.transactionDate,
    maturityDate: input.maturityDate,
    maturityAmount: input.maturityAmount,
    maturityCurrency: input.maturityCurrency,
    maturityFxRateToKrw: input.maturityFxRateToKrw,
    autoConvertOnMaturity: input.autoConvertOnMaturity,
    notes: input.notes
  };
  if (asset.quantity === 0) {
    // Nothing is held any more, so the form could not show these and must not reset them.
    const { currentValue, fxRateToKrw, liquidFrom, maturityDate, maturityAmount, maturityCurrency, maturityFxRateToKrw, autoConvertOnMaturity } = before;
    Object.assign(row, { currentValue, fxRateToKrw, liquidFrom, maturityDate, maturityAmount, maturityCurrency, maturityFxRateToKrw, autoConvertOnMaturity });
  }
  assertAssetAmounts(row);
  const updated = (await updateAssetRowWithClient(client, row))!;
  const newKey = assetPositionKey(updated);
  await client.query("UPDATE asset_transactions SET notes = $2, position_key = $3, amount = COALESCE($4, amount) WHERE id = $1", [
    id,
    input.notes ?? null,
    newKey,
    quantity === null ? input.amount ?? null : null
  ]);
  if (!isSamePurchase) {
    await syncBuyTransactionWithClient(client, before, updated, { externalDeposit: input.externalDeposit, creditCash, fee: input.fee ?? 0 });
  }
  if (newKey === oldKey) {
    await rematchSales(client, oldKey, sales);
  } else {
    const joined = isSamePurchase ? [] : await unmatchSales(client, newKey);
    if (isOnlyLot) {
      await client.query("UPDATE asset_transactions SET position_key = $2 WHERE position_key = $1", [oldKey, newKey]);
      await rematchSales(client, newKey, [...sales, ...joined]);
    } else {
      await rematchSales(client, oldKey, sales);
      await rematchSales(client, newKey, joined);
    }
  }
  await saveAssetSnapshotWithClient(client, updated);
  return (await attachTransactionLots(client, [(await getTransactionById(client, id))!]))[0];
}

export type CashFlowInput = {
  accountId: string;
  kind: "deposit" | "withdraw" | "exchange" | "transfer";
  toAccountId?: string | null;
  date: string;
  currency: "KRW" | "USD";
  amount: number;
  /** Exchange only: what came back, in the other currency. */
  receivedAmount?: number | null;
  fxRateToKrw: number;
  notes?: string | null;
};

/** Money entering or leaving an account, changing currency in it or moving to another one, on the day it happened. */
export async function createCashFlow(input: CashFlowInput): Promise<void> {
  await withTransaction(async (client) => {
    if (input.kind === "deposit") {
      await depositCashWithClient(client, input.accountId, input.currency, input.amount, input.fxRateToKrw, input.date, {
        notes: input.notes || "입금"
      });
      return;
    }
    if (input.kind === "withdraw") {
      await withdrawCashWithClient(client, input.accountId, input.currency, input.amount, input.fxRateToKrw, input.date, {
        notes: input.notes || "출금"
      });
      return;
    }
    if (input.kind === "transfer") {
      const toAccountId = input.toAccountId;
      if (!toAccountId || toAccountId === input.accountId) throw new Error("돈을 받을 다른 계좌를 선택해 주세요.");
      // Dollars keep the rate they were bought at, so moving them realizes no exchange gain.
      let remaining = input.amount;
      let costKrw = 0;
      for (const cash of await listSpendableCash(client, input.accountId, input.currency, input.currency === "USD" ? "us" : "domestic", input.date)) {
        const moved = Math.min(cash.currentValue ?? 0, remaining);
        costKrw += moved * cash.purchaseFxRateToKrw;
        remaining -= moved;
      }
      const rate = input.currency === "USD" ? costKrw / input.amount || input.fxRateToKrw : 1;
      const id = `transfer-${randomUUID()}`;
      const notes = input.notes || "이체";
      await withdrawCashWithClient(client, input.accountId, input.currency, input.amount, rate, input.date, { id: `${id}-out`, notes });
      await depositCashWithClient(client, toAccountId, input.currency, input.amount, rate, input.date, { id: `${id}-in`, notes });
      return;
    }
    const received = input.receivedAmount ?? 0;
    if (received <= 0) throw new Error("환전해서 받은 금액을 입력해 주세요.");
    const toCurrency = input.currency === "KRW" ? "USD" : "KRW";
    const rate = input.currency === "KRW" ? input.amount / received : received / input.amount;
    const id = `exchange-${randomUUID()}`;
    const notes = input.notes || "환전";
    await withdrawCashWithClient(client, input.accountId, input.currency, input.amount, input.currency === "USD" ? rate : 1, input.date, { id: `${id}-out`, notes });
    await depositCashWithClient(client, input.accountId, toCurrency, received, toCurrency === "USD" ? rate : 1, input.date, { id: `${id}-in`, notes });
  });
}

async function depositCashWithClient(
  client: pg.PoolClient,
  accountId: string,
  currency: string,
  amount: number,
  fxRateToKrw: number,
  date: string,
  details: { id?: string; notes: string }
): Promise<void> {
  const market = currency === "USD" ? "us" : "domestic";
  const cashAsset = await addAccountCashWithClient(client, accountId, market, currency, amount, fxRateToKrw, date, details.notes);
  await recordCashAdjustmentWithClient(client, cashAsset, amount, date, { ...details, fxRateToKrw });
}

async function withdrawCashWithClient(
  client: pg.PoolClient,
  accountId: string,
  currency: string,
  amount: number,
  fxRateToKrw: number,
  date: string,
  details: { id?: string; notes: string }
): Promise<void> {
  const cashAssets = await listSpendableCash(client, accountId, currency, currency === "USD" ? "us" : "domestic", date);
  const available = cashAssets.reduce((sum, asset) => sum + (asset.currentValue ?? 0), 0);
  if (available < amount - cashEpsilon) {
    throw new Error(`쓸 수 있는 현금이 ${available.toLocaleString("ko-KR", { maximumFractionDigits: 2 })} ${currency}뿐입니다. 금액을 확인해 주세요.`);
  }

  let remaining = amount;
  let realizedGainKrw = 0;
  const id = details.id ?? randomUUID();
  await recordCashAdjustmentWithClient(client, cashAssets[0], -amount, date, { ...details, id, fxRateToKrw });
  await client.query("DELETE FROM asset_transaction_cash_links WHERE transaction_id = $1", [id]);
  for (const cashAsset of cashAssets) {
    const deduction = Math.min(cashAsset.currentValue ?? 0, remaining);
    if (deduction <= 0) continue;
    await changeCashWithClient(client, cashAsset.id, -deduction, date);
    await insertCashLink(client, id, cashAsset.id, -deduction);
    if (currency !== "KRW") realizedGainKrw += deduction * (fxRateToKrw - cashAsset.purchaseFxRateToKrw);
    remaining -= deduction;
  }
  await client.query("UPDATE asset_transactions SET realized_gain_krw = $2 WHERE id = $1", [id, Math.round(realizedGainKrw)]);
}

export async function processMaturedBonds(targetDate: string): Promise<AssetTransaction[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const bonds = await listMaturedBondLotsForUpdate(client, targetDate);
    const transactions: AssetTransaction[] = [];

    for (const bond of bonds) {
      const maturityAmount = bond.maturityAmount ?? 0;
      if (maturityAmount <= 0 || !bond.maturityDate) continue;

      const quantity = bond.quantity ?? 1;
      const maturityCurrency = (bond.maturityCurrency ?? bond.currency).toUpperCase();
      const liveMaturityRate =
        maturityCurrency === "USD" ? await getLatestFxRateOnOrBefore("USD", "KRW", bond.maturityDate) : null;
      const maturityFxRate = liveMaturityRate?.rate ?? bond.maturityFxRateToKrw ?? bond.fxRateToKrw ?? 1;
      const proceedsKrw = Math.round(maturityAmount * maturityFxRate);
      const costKrw = estimateAssetCostKrw(bond);
      const realizedGainKrw = Math.round(proceedsKrw - costKrw);

      await client.query("UPDATE asset_items SET quantity = 0, matured_at = now() WHERE id = $1", [bond.id]);

      const cashAsset = await addMaturityCashWithClient(client, bond, maturityAmount, maturityCurrency, maturityFxRate);
      const transaction = await insertTransaction(client, {
        assetId: bond.id,
        positionKey: assetPositionKey(bond),
        accountId: bond.accountId,
        transactionType: "maturity",
        transactionDate: bond.maturityDate,
        quantity,
        price: null,
        amount: maturityAmount,
        currency: maturityCurrency,
        fxRateToKrw: maturityFxRate,
        realizedGainKrw,
        dividendIncomeKrw: 0,
        notes: `${bond.name} 만기 상환`
      });
      await insertTransactionLots(client, transaction.id, [{ assetId: bond.id, quantity, realizedGainKrw }]);
      await insertCashLink(client, transaction.id, cashAsset.id, maturityAmount);
      transactions.push((await attachTransactionLots(client, [transaction]))[0]);
    }

    await client.query("COMMIT");
    return transactions;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function insertTransaction(
  client: pg.PoolClient,
  input: {
    id?: string;
    assetId: string | null;
    positionKey?: string | null;
    accountId: string;
    transactionType: TransactionType;
    transactionDate: string;
    quantity: number | null;
    price: number | null;
    amount: number | null;
    fee?: number;
    currency: string;
    fxRateToKrw: number;
    realizedGainKrw: number;
    dividendIncomeKrw: number;
    notes: string | null;
  }
): Promise<AssetTransaction> {
  const id = input.id ?? randomUUID();
  const result = await client.query<AssetTransaction>(
    `WITH inserted AS (
     INSERT INTO asset_transactions (
         id, asset_id, position_key, account_id, transaction_type, transaction_date, quantity, price, amount,
         currency, fx_rate_to_krw, realized_gain_krw, dividend_income_krw, notes, fee
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *
     )
     SELECT ${transactionColumns.replaceAll("t.", "i.")}
     FROM inserted i
     JOIN asset_accounts ac ON ac.id = i.account_id
     LEFT JOIN asset_items ai ON ai.id = i.asset_id`,
    [
      id,
      input.assetId,
      input.positionKey ?? null,
      input.accountId,
      input.transactionType,
      input.transactionDate,
      input.quantity,
      input.price,
      input.amount,
      input.currency,
      input.fxRateToKrw,
      input.realizedGainKrw,
      input.dividendIncomeKrw,
      input.notes,
      input.fee ?? 0
    ]
  );
  return result.rows[0];
}

async function getTransactionById(client: pg.PoolClient, id: string): Promise<AssetTransaction | null> {
  const result = await client.query<AssetTransaction>(
    `SELECT ${transactionColumns}
     FROM asset_transactions t
     JOIN asset_accounts ac ON ac.id = t.account_id
     LEFT JOIN asset_items ai ON ai.id = t.asset_id
     WHERE t.id = $1`,
    [id]
  );
  return result.rows[0] ?? null;
}

async function listMaturedBondLotsForUpdate(client: pg.PoolClient, targetDate: string): Promise<AssetWithAccount[]> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.type = 'bond'
       AND a.auto_convert_on_maturity = true
       AND a.maturity_date IS NOT NULL
       AND a.maturity_date <= $1
       AND a.maturity_amount IS NOT NULL
       AND a.maturity_amount > 0
       AND a.matured_at IS NULL
       AND (a.quantity IS NULL OR a.quantity > 0)
     ORDER BY a.maturity_date ASC, a.created_at ASC
     FOR UPDATE OF a`,
    [targetDate]
  );
  return result.rows;
}

async function addMaturityCashWithClient(
  client: pg.PoolClient,
  bond: AssetWithAccount,
  amount: number,
  currency: string,
  fxRateToKrw: number
): Promise<AssetWithAccount> {
  const existing = await findMaturityCashAssetForUpdate(
    client,
    bond.accountId,
    bond.market,
    currency,
    bond.maturityDate ?? bond.valuationDate
  );
  if (!existing) {
    return createAssetWithClient(client, {
      accountId: bond.accountId,
      type: "cash",
      name: "만기 현금",
      market: bond.market,
      ticker: null,
      currency,
      quantity: null,
      averageCost: null,
      currentValue: amount,
      valuationDate: bond.maturityDate ?? bond.valuationDate,
      purchaseFxRateToKrw: fxRateToKrw,
      fxRateToKrw,
      liquidFrom: bond.maturityDate ?? bond.valuationDate,
      notes: "채권 만기 상환금"
    });
  }

  return changeCashWithClient(client, existing.id, amount, bond.maturityDate ?? bond.valuationDate, fxRateToKrw);
}

async function findMaturityCashAssetForUpdate(
  client: pg.PoolClient,
  accountId: string,
  market: string,
  currency: string,
  date: string
): Promise<AssetWithAccount | null> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.account_id = $1
       AND a.type = 'cash'
       AND a.market = $2
       AND a.currency = $3
       AND a.name = '만기 현금'
       AND NOT (a.liquid_from > a.valuation_date AND a.liquid_from > $4)
     ORDER BY a.created_at ASC
     LIMIT 1
     FOR UPDATE OF a`,
    [accountId, market, currency, date]
  );
  return result.rows[0] ?? null;
}

async function addAccountCashWithClient(
  client: pg.PoolClient,
  accountId: string,
  market: string,
  currency: string,
  amount: number,
  fxRateToKrw: number,
  valuationDate: string,
  notes: string
): Promise<AssetWithAccount> {
  const existing = await findAccountCashAssetForUpdate(client, accountId, market, currency, valuationDate);
  if (!existing) {
    return createAssetWithClient(client, {
      accountId,
      type: "cash",
      name: "현금",
      market,
      ticker: null,
      currency,
      quantity: null,
      averageCost: null,
      currentValue: amount,
      valuationDate,
      purchaseFxRateToKrw: fxRateToKrw,
      fxRateToKrw,
      liquidFrom: valuationDate,
      notes
    });
  }

  return changeCashWithClient(client, existing.id, amount, valuationDate, fxRateToKrw);
}

async function findAccountCashAssetForUpdate(
  client: pg.PoolClient,
  accountId: string,
  market: string,
  currency: string,
  date: string
): Promise<AssetWithAccount | null> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.account_id = $1
       AND a.type = 'cash'
       AND upper(a.currency) = upper($2)
       AND NOT (a.liquid_from > a.valuation_date AND a.liquid_from > $4)
     ORDER BY (a.market = $3) DESC, (a.name = '현금') DESC, a.created_at ASC
     LIMIT 1
     FOR UPDATE OF a`,
    [accountId, currency, market, date]
  );
  return result.rows[0] ?? null;
}

async function setAccountCashBalancesWithClient(
  client: pg.PoolClient,
  accountId: string,
  input: Pick<AccountMutationInput, "cashKrw" | "cashUsd" | "cashUsdFxRateToKrw">
): Promise<void> {
  const valuationDate = koreanDateString();
  if (input.cashKrw !== undefined) {
    await setAccountCashBalanceWithClient(client, accountId, "domestic", "KRW", input.cashKrw ?? 0, 1, valuationDate);
  }
  if (input.cashUsd !== undefined) {
    await setAccountCashBalanceWithClient(
      client,
      accountId,
      "us",
      "USD",
      input.cashUsd ?? 0,
      input.cashUsdFxRateToKrw && input.cashUsdFxRateToKrw > 0 ? input.cashUsdFxRateToKrw : 1,
      valuationDate
    );
  }
}

async function setAccountCashBalanceWithClient(
  client: pg.PoolClient,
  accountId: string,
  market: string,
  currency: string,
  targetValue: number,
  fxRateToKrw: number,
  valuationDate: string
): Promise<void> {
  const target = Math.max(0, targetValue);
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.account_id = $1
       AND a.type = 'cash'
       AND upper(a.currency) = upper($2)
     ORDER BY (a.liquid_from > a.valuation_date AND a.liquid_from > $4) ASC,
       (a.market = $3) DESC, (a.name = '현금') DESC, a.created_at ASC
     FOR UPDATE OF a`,
    [accountId, currency, market, valuationDate]
  );
  const difference = target - result.rows.reduce((sum, asset) => sum + (asset.currentValue ?? 0), 0);
  if (Math.abs(difference) < cashEpsilon) return;

  if (difference > 0) {
    const cashAsset = await addAccountCashWithClient(
      client,
      accountId,
      market,
      currency,
      difference,
      fxRateToKrw,
      valuationDate,
      "계좌 현금 잔고"
    );
    await recordCashAdjustmentWithClient(client, cashAsset, difference, valuationDate);
    return;
  }

  let remaining = -difference;
  for (const cashAsset of result.rows) {
    const deduction = Math.min(cashAsset.currentValue ?? 0, remaining);
    if (deduction <= 0) continue;
    await changeCashWithClient(client, cashAsset.id, -deduction, valuationDate);
    await recordCashAdjustmentWithClient(client, cashAsset, -deduction, valuationDate);
    remaining -= deduction;
  }
}

const cashEpsilon = 0.000001;

/** Log a balance change that is not a trade (positive: money in, negative: money out). The balance itself is changed by the caller. */
async function recordCashAdjustmentWithClient(
  client: pg.PoolClient,
  cashAsset: AssetWithAccount,
  amount: number,
  date: string,
  details: { id?: string; notes?: string; fxRateToKrw?: number } = {}
): Promise<void> {
  const transaction = await insertTransaction(client, {
    id: details.id,
    assetId: cashAsset.id,
    positionKey: assetPositionKey(cashAsset),
    accountId: cashAsset.accountId,
    transactionType: "deposit",
    transactionDate: date,
    quantity: null,
    price: null,
    amount,
    currency: cashAsset.currency,
    fxRateToKrw: details.fxRateToKrw ?? cashAsset.fxRateToKrw,
    realizedGainKrw: 0,
    dividendIncomeKrw: 0,
    notes: details.notes ?? "현금 잔액 직접 수정"
  });
  await insertCashLink(client, transaction.id, cashAsset.id, amount);
}

/** The deposit that covered a buy's missing cash lives and dies with that buy. */
function buyDepositId(buyId: string): string {
  return `deposit-${buyId}`;
}

const shortageDepositNotes = "부족한 현금을 외부 입금으로 기록";

/** How a buy was short of cash: covered by a deposit, or, before deposits were recorded, left out of the ledger. */
type CoveredShortage = { deposit: number; unrecorded: number };

/** The part of a buy's earlier shortage that still applies at its new cost, so an edit only asks about what it adds. */
function coveredShortage(paid: { cash: number; deposit: number }, oldCost: number, newCost: number): CoveredShortage {
  const within = (value: number, max: number) => (value < cashEpsilon ? 0 : Math.min(value, Math.max(0, max)));
  const unrecorded = within(newCost - paid.cash - paid.deposit, oldCost - paid.cash - paid.deposit);
  return { unrecorded, deposit: within(newCost - unrecorded - paid.cash, paid.deposit) };
}

/** Trades may leave a balance below zero; either cover it with an external deposit or refuse the whole change. */
async function settleCashWithClient(
  client: pg.PoolClient,
  date: string,
  options: CashOptions
): Promise<void> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.type = 'cash' AND a.current_value < -${cashEpsilon}`
  );
  for (const cashAsset of result.rows) {
    const shortage = -(cashAsset.currentValue ?? 0);
    if (!options.externalDeposit) throw new CashShortageError(shortage, cashAsset.currency);

    await changeCashWithClient(client, cashAsset.id, shortage, date, cashAsset.fxRateToKrw);
    await recordCashAdjustmentWithClient(client, cashAsset, shortage, date, { notes: shortageDepositNotes });
  }
}

async function listSpendableCash(
  client: pg.PoolClient,
  accountId: string,
  currency: string,
  market: string,
  date: string
): Promise<AssetWithAccount[]> {
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.account_id = $1
       AND a.type = 'cash'
       AND upper(a.currency) = upper($2)
       AND COALESCE(a.current_value, 0) > 0
       AND NOT (a.liquid_from > a.valuation_date AND a.liquid_from > $4)
     ORDER BY (a.market = $3) DESC, (a.name = '현금') DESC, a.created_at ASC
     FOR UPDATE OF a`,
    [accountId, currency, market, date]
  );
  return result.rows;
}

/** Pays for a buy from unlocked account cash and returns the exchange gain realized on the cash that was spent. */
async function deductAccountCashForBuyWithClient(
  client: pg.PoolClient,
  transaction: AssetTransaction,
  asset: AssetWithAccount,
  options: CashOptions,
  covered: CoveredShortage = { deposit: 0, unrecorded: 0 }
): Promise<number> {
  let remaining = (transaction.amount ?? 0) + transaction.fee - covered.unrecorded - covered.deposit;
  if (remaining <= 0 && covered.deposit === 0) return transaction.realizedGainKrw;
  const cashMarket = cashMarketForCurrency(asset.market, transaction.currency);

  const cashAssets = (await listSpendableCash(client, asset.accountId, transaction.currency, cashMarket, transaction.transactionDate)).filter(
    (cashAsset) => cashAsset.id !== asset.id
  );

  let exchangeGainKrw = 0;
  for (const cashAsset of cashAssets) {
    const deduction = Math.min(cashAsset.currentValue ?? 0, remaining);
    if (deduction <= 0) continue;

    await changeCashWithClient(client, cashAsset.id, -deduction, transaction.transactionDate);
    await insertCashLink(client, transaction.id, cashAsset.id, deduction);
    exchangeGainKrw += deduction * (transaction.fxRateToKrw - cashAsset.purchaseFxRateToKrw);
    remaining -= deduction;
  }

  if (remaining >= cashEpsilon && !options.externalDeposit) throw new CashShortageError(remaining, transaction.currency);
  const deposit = covered.deposit + (remaining >= cashEpsilon ? remaining : 0);
  if (deposit > 0) {
    // Comes in and goes out at once, so the balance stays as it is.
    const cashAsset = await addAccountCashWithClient(
      client,
      asset.accountId,
      cashMarket,
      transaction.currency,
      0,
      transaction.fxRateToKrw,
      transaction.transactionDate,
      "외부 입금"
    );
    await insertCashLink(client, transaction.id, cashAsset.id, deposit);
    await recordCashAdjustmentWithClient(client, cashAsset, deposit, transaction.transactionDate, {
      id: buyDepositId(transaction.id),
      notes: shortageDepositNotes,
      fxRateToKrw: transaction.fxRateToKrw
    });
  }

  const realizedGainKrw = Math.round(exchangeGainKrw - transaction.fee * transaction.fxRateToKrw) || 0;
  if (realizedGainKrw !== 0) {
    await client.query("UPDATE asset_transactions SET realized_gain_krw = $2 WHERE id = $1", [transaction.id, realizedGainKrw]);
  }
  return realizedGainKrw;
}

/** Undo what a buy took from cash, at the rate that cash was originally bought for. Returns what came from cash and from its own deposit, or null if it never used cash. */
async function restoreBuyCashWithClient(client: pg.PoolClient, buyId: string): Promise<{ cash: number; deposit: number } | null> {
  const links = await listCashLinks(client, buyId);
  if (links.length === 0) return null;

  const buyResult = await client.query<{ date: string; fxRateToKrw: number; exchangeGainKrw: number }>(
    `SELECT transaction_date::text AS "date", fx_rate_to_krw::float AS "fxRateToKrw",
       (realized_gain_krw + fee * fx_rate_to_krw)::float AS "exchangeGainKrw"
     FROM asset_transactions WHERE id = $1`,
    [buyId]
  );
  const buy = buyResult.rows[0];
  const deposits = new Map((await listCashLinks(client, buyDepositId(buyId))).map((link) => [link.assetId, link.amount]));
  const restored = links.map((link) => ({ ...link, amount: link.amount - (deposits.get(link.assetId) ?? 0) }));
  const total = restored.reduce((sum, link) => sum + link.amount, 0);
  const originalFxRate = total > 0 ? buy.fxRateToKrw - buy.exchangeGainKrw / total : buy.fxRateToKrw;

  await client.query("DELETE FROM asset_transactions WHERE id = $1", [buyDepositId(buyId)]);
  await client.query("DELETE FROM asset_transaction_cash_links WHERE transaction_id = $1", [buyId]);
  for (const link of restored) {
    await changeCashWithClient(client, link.assetId, link.amount, buy.date, originalFxRate);
  }
  return { cash: total, deposit: links.reduce((sum, link) => sum + link.amount, 0) - total };
}

async function listCashLinks(client: pg.PoolClient, transactionId: string): Promise<Array<{ assetId: string; amount: number }>> {
  const result = await client.query<{ assetId: string; amount: number }>(
    `SELECT asset_id AS "assetId", amount::float AS "amount" FROM asset_transaction_cash_links WHERE transaction_id = $1`,
    [transactionId]
  );
  return result.rows;
}

async function changeCashWithClient(
  client: pg.PoolClient,
  assetId: string,
  amount: number,
  date: string,
  fxRateToKrw?: number
): Promise<AssetWithAccount> {
  const asset = await getAssetById(client, assetId);
  if (!asset) throw new Error("현금 자산을 찾을 수 없습니다.");

  const currentValue = asset.currentValue ?? 0;
  const nextValue = Math.abs(currentValue + amount) < cashEpsilon ? 0 : currentValue + amount;
  const purchaseFxRateToKrw =
    fxRateToKrw === undefined || amount <= 0
      ? asset.purchaseFxRateToKrw
      : currentValue <= 0
        ? fxRateToKrw
        : (currentValue * asset.purchaseFxRateToKrw + amount * fxRateToKrw) / nextValue;

  // valuation_date is the day the cash was first held and never moves forward; a lock on the cash stays in place.
  await client.query(
    `UPDATE asset_items
     SET current_value = $2,
         purchase_fx_rate_to_krw = $3,
         fx_rate_to_krw = $4,
         liquid_from = CASE WHEN liquid_from > valuation_date THEN liquid_from ELSE LEAST(liquid_from, $5::date) END,
         valuation_date = LEAST(valuation_date, $5::date),
         last_price_error = NULL
     WHERE id = $1`,
    [assetId, nextValue, purchaseFxRateToKrw, fxRateToKrw ?? asset.fxRateToKrw, date]
  );
  const updated = (await getAssetById(client, assetId))!;
  await saveAssetSnapshotWithClient(client, { ...updated, valuationDate: date });
  return updated;
}

/** Every purchase of a position, sold out ones included, oldest first. */
async function listPositionLots(
  client: pg.PoolClient,
  target: { assetId?: string | null; positionKey?: string | null }
): Promise<AssetWithAccount[]> {
  const asset = !target.positionKey && target.assetId ? await getAssetById(client, target.assetId) : null;
  const positionKey = target.positionKey ?? (asset && assetPositionKey(asset));
  if (!positionKey) return [];
  const result = await client.query<AssetWithAccount>(
    `SELECT ${assetColumns}
     FROM asset_items a
     JOIN asset_accounts ac ON ac.id = a.account_id
     WHERE a.type <> 'cash' AND a.account_id = split_part($1, ':', 1)
     ORDER BY a.valuation_date ASC, a.created_at ASC
     FOR UPDATE OF a`,
    [positionKey]
  );
  return result.rows.filter((lot) => assetPositionKey(lot) === positionKey);
}

/** Puts the shares of every sale of a position back, and returns those sales so they can be matched again. */
async function unmatchSales(client: pg.PoolClient, positionKey: string): Promise<string[]> {
  const lotIds = (await listPositionLots(client, { positionKey })).map((lot) => lot.id);
  const result = await client.query<{ id: string }>(
    `SELECT t.id
     FROM asset_transactions t
     JOIN asset_transaction_lots l ON l.transaction_id = t.id
     WHERE t.transaction_type = 'sell'
     GROUP BY t.id
     HAVING bool_and(l.asset_id = ANY($1::text[]))`,
    [lotIds]
  );
  const sales = result.rows.map((row) => row.id);
  await client.query(
    `UPDATE asset_items a SET quantity = COALESCE(a.quantity, 0) + s.quantity
     FROM (SELECT asset_id, SUM(quantity) AS quantity FROM asset_transaction_lots WHERE transaction_id = ANY($1::text[]) GROUP BY asset_id) s
     WHERE a.id = s.asset_id`,
    [sales]
  );
  await client.query("DELETE FROM asset_transaction_lots WHERE transaction_id = ANY($1::text[])", [sales]);
  return sales;
}

/** Matches sales to purchases first in, first out, in the order they happened, whatever order they were entered in. */
async function rematchSales(client: pg.PoolClient, positionKey: string, saleIds: string[]): Promise<void> {
  if (saleIds.length === 0) return;
  const lots = await listPositionLots(client, { positionKey });
  const sales = (
    await client.query<{ id: string; date: string; quantity: number; price: number; fee: number; fxRateToKrw: number }>(
      `SELECT id, transaction_date::text AS "date", quantity::float AS "quantity", price::float AS "price", fee::float AS "fee",
         fx_rate_to_krw::float AS "fxRateToKrw"
       FROM asset_transactions WHERE id = ANY($1::text[]) ORDER BY transaction_date ASC, created_at ASC`,
      [saleIds]
    )
  ).rows;
  const { matches, remaining } = matchSalesFifo(lots.map((lot) => ({ ...lot, quantity: lot.quantity ?? 0 })), sales);

  for (const lot of lots) {
    if (remaining.get(lot.id) !== lot.quantity) await client.query("UPDATE asset_items SET quantity = $2 WHERE id = $1", [lot.id, remaining.get(lot.id)]);
  }
  // Sold out purchases stop getting prices; one that is held again takes the newest price of its neighbours.
  await client.query(
    `UPDATE asset_items a
     SET current_value = n.current_value, fx_rate_to_krw = n.fx_rate_to_krw, price_source = n.price_source, last_price_at = n.last_price_at
     FROM (SELECT * FROM asset_items WHERE id = ANY($1::text[]) AND last_price_at IS NOT NULL ORDER BY last_price_at DESC LIMIT 1) n
     WHERE a.id = ANY($1::text[]) AND NULLIF(trim(a.ticker), '') IS NOT NULL AND a.last_price_at IS DISTINCT FROM n.last_price_at`,
    [lots.map((lot) => lot.id)]
  );
  for (const [saleId, matched] of matches) {
    await insertTransactionLots(client, saleId, matched);
    await client.query("UPDATE asset_transactions SET asset_id = $2, position_key = $3, realized_gain_krw = $4 WHERE id = $1", [
      saleId,
      matched[0].assetId,
      positionKey,
      matched.reduce((sum, lot) => sum + lot.realizedGainKrw, 0)
    ]);
  }
}

async function insertTransactionLots(
  client: pg.PoolClient,
  transactionId: string,
  lots: Array<{ assetId: string; quantity: number; realizedGainKrw: number }>
): Promise<void> {
  for (const lot of lots) {
    await client.query(
      `INSERT INTO asset_transaction_lots (transaction_id, asset_id, quantity, realized_gain_krw)
       VALUES ($1, $2, $3, $4)`,
      [transactionId, lot.assetId, lot.quantity, lot.realizedGainKrw]
    );
  }
}

async function attachTransactionLots(
  client: pg.Pool | pg.PoolClient,
  transactions: AssetTransaction[]
): Promise<AssetTransaction[]> {
  if (transactions.length === 0) return transactions;

  const lotResult = await client.query<AssetTransactionLot & { transactionId: string }>(
    `SELECT
       l.transaction_id AS "transactionId",
       l.asset_id AS "assetId",
       a.name AS "assetName",
       a.ticker,
       a.currency,
       l.quantity::float AS "quantity",
       a.average_cost::float AS "averageCost",
       a.purchase_fx_rate_to_krw::float AS "purchaseFxRateToKrw",
       l.realized_gain_krw::float AS "realizedGainKrw",
       a.valuation_date::text AS "valuationDate",
       a.created_at AS "createdAt"
     FROM asset_transaction_lots l
     JOIN asset_items a ON a.id = l.asset_id
     WHERE l.transaction_id = ANY($1::text[])
     ORDER BY a.valuation_date ASC, a.created_at ASC`,
    [transactions.map((transaction) => transaction.id)]
  );
  const lotsByTransaction = lotResult.rows.reduce<Map<string, AssetTransactionLot[]>>((acc, lot) => {
    const { transactionId, ...item } = lot;
    acc.set(transactionId, [...(acc.get(transactionId) ?? []), item]);
    return acc;
  }, new Map());

  const cashResult = await client.query<{ id: string }>(
    `SELECT DISTINCT transaction_id AS "id" FROM asset_transaction_cash_links WHERE transaction_id = ANY($1::text[])`,
    [transactions.map((transaction) => transaction.id)]
  );
  const cashTransactionIds = new Set(cashResult.rows.map((row) => row.id));

  return transactions.map((transaction) => ({
    ...transaction,
    lots: lotsByTransaction.get(transaction.id) ?? [],
    affectsCash: cashTransactionIds.has(transaction.id)
  }));
}

async function insertCashLink(client: pg.PoolClient, transactionId: string, assetId: string, amount: number): Promise<void> {
  await client.query(
    `INSERT INTO asset_transaction_cash_links (transaction_id, asset_id, amount)
     VALUES ($1, $2, $3)
     ON CONFLICT (transaction_id, asset_id)
     DO UPDATE SET amount = asset_transaction_cash_links.amount + EXCLUDED.amount`,
    [transactionId, assetId, amount]
  );
}

function estimateNativeAmount(quantity: number | null, priceOrAmount: number | null) {
  if (quantity !== null && priceOrAmount !== null) {
    return quantity * priceOrAmount;
  }
  return priceOrAmount;
}

function cashCurrencyForMarketCurrency(market: string, currency: string): string {
  const normalizedCurrency = currency.trim().toUpperCase();
  if (market === "us" || normalizedCurrency === "USD") return "USD";
  if (market === "domestic" || normalizedCurrency === "KRW") return "KRW";
  return normalizedCurrency || "KRW";
}

function cashMarketForCurrency(assetMarket: string, currency: string): string {
  if (currency.toUpperCase() === "USD") return "us";
  if (currency.toUpperCase() === "KRW") return "domestic";
  return assetMarket;
}

export function aggregatePositions(assets: AssetValuation[]): AssetPosition[] {
  const groups = assets.reduce<Map<string, AssetValuation[]>>((acc, asset) => {
    const key = assetPositionKey(asset);
    acc.set(key, [...(acc.get(key) ?? []), asset]);
    return acc;
  }, new Map());

  return Array.from(groups.entries())
    .map(([positionKey, group]) => aggregatePositionGroup(positionKey, group))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function aggregatePositionGroup(positionKey: string, group: AssetValuation[]): AssetPosition {
  const sortedByDate = [...group].sort((a, b) => a.valuationDate.localeCompare(b.valuationDate));
  const latest = [...group].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const totalQuantity = sumNullable(group.map((asset) => asset.quantity));
  const nativeCost = group.reduce((sum, asset) => sum + estimateAssetNativeCost(asset), 0);
  const nativeValue = group.reduce((sum, asset) => sum + estimateAssetNativeValue(asset), 0);
  const totalValueKrw = Math.round(group.reduce((sum, asset) => sum + asset.valueKrw, 0));
  const totalCostKrw = Math.round(group.reduce((sum, asset) => sum + asset.costKrw, 0));
  const gainKrw = totalValueKrw - totalCostKrw;

  return {
    ...latest,
    id: `position:${positionKey}`,
    positionKey,
    quantity: totalQuantity,
    averageCost: totalQuantity !== null && totalQuantity > 0 && nativeCost > 0 ? roundNumber(nativeCost / totalQuantity, 4) : null,
    currentValue:
      totalQuantity !== null && totalQuantity > 0 && nativeValue > 0
        ? roundNumber(nativeValue / totalQuantity, 4)
        : roundNumber(nativeValue, 4),
    purchaseFxRateToKrw: nativeCost > 0 ? roundNumber(totalCostKrw / nativeCost, 4) : latest.purchaseFxRateToKrw,
    fxRateToKrw: nativeValue > 0 ? roundNumber(totalValueKrw / nativeValue, 4) : latest.fxRateToKrw,
    valuationDate: sortedByDate[0].valuationDate,
    liquidFrom: group.reduce((maxDate, asset) => (asset.liquidFrom > maxDate ? asset.liquidFrom : maxDate), group[0].liquidFrom),
    maturityDate: latestNonNull(group.map((asset) => asset.maturityDate)),
    maturityAmount: sumNullable(group.map((asset) => asset.maturityAmount)),
    maturityCurrency: latest.maturityCurrency,
    maturityFxRateToKrw: latest.maturityFxRateToKrw,
    autoConvertOnMaturity: group.some((asset) => asset.autoConvertOnMaturity),
    maturedAt: latestNonNull(group.map((asset) => asset.maturedAt)),
    priceSource: aggregatePriceSource(group),
    lastPriceAt: latestNonNull(group.map((asset) => asset.lastPriceAt)),
    lastPriceError: group.find((asset) => asset.lastPriceError)?.lastPriceError ?? null,
    createdAt: latest.createdAt,
    valueKrw: totalValueKrw,
    costKrw: totalCostKrw,
    gainKrw,
    gainRate: totalCostKrw > 0 ? roundNumber((gainKrw / totalCostKrw) * 100, 1) : null,
    isLiquidByDate: group.every((asset) => asset.isLiquidByDate),
    lotCount: group.length,
    lotIds: group.map((asset) => asset.id),
    firstValuationDate: sortedByDate[0].valuationDate,
    latestValuationDate: sortedByDate[sortedByDate.length - 1].valuationDate
  };
}

function assetPositionKey(
  asset: Pick<AssetWithAccount, "accountId" | "type" | "market" | "ticker" | "currency" | "name" | "maturityDate">
) {
  const ticker = asset.ticker?.trim();
  const maturityPart = asset.type === "bond" && asset.maturityDate ? `:maturity:${asset.maturityDate}` : "";
  const identity = ticker
    ? `ticker:${asset.market}:${ticker.toUpperCase()}${maturityPart}`
    : `name:${asset.type}:${asset.market}:${asset.currency}:${normalizeAssetName(asset.name)}${maturityPart}`;

  return `${asset.accountId}:${identity}`;
}

function normalizeAssetName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ko-KR");
}

function sumNullable(values: Array<number | null>) {
  const numbers = values.filter((value): value is number => value !== null);
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) : null;
}

function latestNonNull(values: Array<string | null>) {
  return values.filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
}

function aggregatePriceSource(group: Array<Pick<AssetValuation, "priceSource">>): PriceSource {
  if (group.some((asset) => asset.priceSource === "yahoo")) return "yahoo";
  if (group.some((asset) => asset.priceSource === "stooq")) return "stooq";
  return "manual";
}

function roundNumber(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function estimateAssetNativeValue(asset: AssetValuation) {
  if (asset.quantity !== null) {
    if (asset.currentValue !== null) return asset.currentValue * asset.quantity;
    if (asset.averageCost !== null) return asset.averageCost * asset.quantity;
  }

  return asset.currentValue ?? 0;
}

function estimateAssetNativeCost(asset: AssetValuation) {
  if (asset.quantity !== null && asset.averageCost !== null) {
    return asset.quantity * asset.averageCost;
  }

  return estimateAssetNativeValue(asset);
}

/** Newest first. */
export async function listThemeReports(): Promise<ThemeReport[]> {
  const result = await pool.query<ThemeReport>(`SELECT week::text AS "week", payload, created_at AS "createdAt" FROM theme_reports ORDER BY week DESC`);
  return result.rows;
}

export async function hasThemeReport(week: string): Promise<boolean> {
  return (await pool.query("SELECT 1 FROM theme_reports WHERE week = $1", [week])).rows.length > 0;
}

export async function saveThemeReport(week: string, payload: ThemeReportPayload): Promise<void> {
  await pool.query("INSERT INTO theme_reports (week, payload) VALUES ($1, $2::jsonb) ON CONFLICT (week) DO NOTHING", [week, JSON.stringify(payload)]);
}
