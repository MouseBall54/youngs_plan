import {
  assetSaleRestrictionFormState,
  type FieldErrors,
  liquidFromForSaleRestrictionForm,
  liquidFromForSaleRestrictionLot,
  normalizeNumberFields,
  purchaseFxRateForLot
} from "./assetFormState";
import type { Account, AssetPosition, AssetTransaction, AssetValuation } from "./types";
import { type AssetForm, chooseAccountId, emptyAssetForm, type TransactionMode } from "./model";
import { assetAggregationKey, normalizeAssetName } from "./assetRows";
import { isFixedType, localDateString, toNumberOrNull } from "./format";

export function numericAssetForm(mode: TransactionMode, form: AssetForm) {
  const hasFxRate = form.currency !== "KRW" || form.market === "other";

  return normalizeNumberFields(form, {
    fee: "수수료·세금",
    ...(mode === "buy" && { averageCost: "매수 단가" }),
    currentValue: mode === "sell" ? "매도 단가" : mode === "dividend" ? "배당금" : "현재가·평가액",
    ...(mode !== "dividend" && { quantity: "수량" }),
    ...(mode === "buy" && hasFxRate && { purchaseFxRateToKrw: "매수 환율" }),
    ...(hasFxRate && { fxRateToKrw: "환율" }),
    ...(mode === "buy" && form.type === "bond" && { maturityAmount: "만기 상환금액", maturityFxRateToKrw: "상환 환율" })
  });
}

/** Saved without its ticker, a stock or bond gets no prices and stands apart from what is already held. */
export function isTickerMissing(form: AssetForm) {
  return (form.type === "stock" || form.type === "dividend" || form.type === "bond") && !form.ticker.trim();
}

/** What is already held under the name in the form; one with a ticker comes first. */
export function heldByName(form: AssetForm, positions: AssetPosition[]) {
  const held = positions.filter((position) => position.type !== "cash" && normalizeAssetName(position.name) === normalizeAssetName(form.name));
  return held.find((position) => position.ticker) ?? held[0];
}

export function checkAssetForm(mode: TransactionMode, input: AssetForm, isPurchaseLocked: boolean) {
  const { form, errors: numberErrors } = numericAssetForm(mode, input);
  // A house is bought whole; there is no quantity to ask for.
  if (mode === "buy" && isFixedType(form.type) && form.averageCost !== "" && form.quantity === "") form.quantity = "1";
  const errors: FieldErrors = {};
  const require = (field: keyof AssetForm, isValid: boolean, message: string) => {
    if (!isValid) errors[field] = message;
  };
  const isPositive = (value: string) => Number(value) > 0;

  require("valuationDate", Boolean(form.valuationDate), "날짜를 입력해 주세요.");
  if (form.valuationDate > localDateString()) errors.valuationDate = "오늘보다 뒤의 날짜는 입력할 수 없습니다.";
  if (form.currency === "USD") require("fxRateToKrw", Number(form.fxRateToKrw) > 1, "환율을 입력해 주세요.");

  if (mode !== "buy") {
    require("positionKey", Boolean(form.positionKey), "보유 자산을 선택해 주세요.");
    require("currentValue", isPositive(form.currentValue), mode === "sell" ? "매도 단가를 입력해 주세요." : "배당금을 입력해 주세요.");
    if (mode === "sell") require("quantity", isPositive(form.quantity), "매도 수량을 입력해 주세요.");
    return { form, errors: { ...errors, ...numberErrors } };
  }

  require("accountId", Boolean(form.accountId), "계좌를 선택해 주세요.");
  require("name", Boolean(form.name.trim()), "자산명을 입력해 주세요.");
  require("currency", form.currency.length === 3, "통화를 세 글자로 입력해 주세요. 예: KRW");
  if (form.isSaleRestricted) require("liquidFrom", Boolean(form.liquidFrom), "매도 가능일을 입력해 주세요.");
  if (!isPurchaseLocked) {
    if (form.currency === "USD") require("purchaseFxRateToKrw", Number(form.purchaseFxRateToKrw) > 1, "매수 환율을 입력해 주세요.");
    if (form.type === "stock" || form.type === "dividend" || isFixedType(form.type) || form.quantity !== "" || form.averageCost !== "") {
      require("averageCost", form.averageCost !== "", isFixedType(form.type) ? "매수 금액을 입력해 주세요." : "매수 단가를 입력해 주세요.");
      require("quantity", isPositive(form.quantity), "수량을 입력해 주세요.");
    } else {
      require("currentValue", form.currentValue !== "", "평가액을 입력해 주세요.");
    }
  }
  return { form, errors: { ...errors, ...numberErrors } };
}

export function assetPayload(form: AssetForm) {
  // Fee and cash belong to the trade, not to the asset.
  const { isSaleRestricted, fee: _fee, creditCash: _creditCash, ...payload } = form;
  const isKrwAsset = form.currency === "KRW" && form.market !== "other";

  return {
    ...payload,
    liquidFrom: liquidFromForSaleRestrictionForm(form),
    ticker: form.ticker.trim() || null,
    quantity: toNumberOrNull(form.quantity),
    averageCost: toNumberOrNull(form.averageCost),
    currentValue: toNumberOrNull(form.currentValue),
    purchaseFxRateToKrw: isKrwAsset ? 1 : Number(form.purchaseFxRateToKrw || 1),
    fxRateToKrw: isKrwAsset ? 1 : Number(form.fxRateToKrw || 1),
    maturityDate: form.type === "bond" && form.maturityDate ? form.maturityDate : null,
    maturityAmount: form.type === "bond" ? toNumberOrNull(form.maturityAmount) : null,
    maturityCurrency: form.type === "bond" ? (form.maturityCurrency || form.currency).toUpperCase() : null,
    maturityFxRateToKrw:
      form.type === "bond"
        ? (form.maturityCurrency || form.currency) === "KRW"
          ? 1
          : Number(form.maturityFxRateToKrw || form.fxRateToKrw || 1)
        : null,
    autoConvertOnMaturity: form.type === "bond" ? form.autoConvertOnMaturity : true
  };
}

export function assetLinkagePayload(asset: AssetValuation, form: AssetForm, updateSaleRestriction = false) {
  const isKrwAsset = form.currency === "KRW" && form.market !== "other";

  return {
    accountId: asset.accountId,
    type: form.type,
    name: asset.name,
    market: form.market,
    ticker: form.ticker.trim() || null,
    currency: form.currency,
    quantity: asset.quantity,
    averageCost: asset.averageCost,
    currentValue: asset.currentValue,
    valuationDate: asset.valuationDate,
    purchaseFxRateToKrw: purchaseFxRateForLot(asset, form),
    fxRateToKrw: isKrwAsset ? 1 : Number(form.fxRateToKrw || asset.fxRateToKrw || 1),
    liquidFrom: updateSaleRestriction ? liquidFromForSaleRestrictionLot(asset, form) : asset.liquidFrom,
    maturityDate: asset.maturityDate,
    maturityAmount: asset.maturityAmount,
    maturityCurrency: asset.maturityCurrency,
    maturityFxRateToKrw: asset.maturityFxRateToKrw,
    autoConvertOnMaturity: asset.autoConvertOnMaturity,
    notes: asset.notes
  };
}

export function buyTransactionPayload(form: AssetForm) {
  const payload = assetPayload(form);
  const amount = payload.quantity !== null && payload.averageCost !== null ? null : payload.currentValue;
  return {
    transactionType: "buy",
    accountId: payload.accountId,
    type: payload.type,
    name: payload.name,
    market: payload.market,
    ticker: payload.ticker,
    currency: payload.currency,
    quantity: payload.quantity,
    price: payload.averageCost,
    amount,
    fee: toNumberOrNull(form.fee) ?? 0,
    creditCash: form.creditCash,
    currentValue: payload.currentValue ?? payload.averageCost,
    transactionDate: payload.valuationDate,
    purchaseFxRateToKrw: payload.purchaseFxRateToKrw,
    fxRateToKrw: payload.fxRateToKrw,
    liquidFrom: payload.liquidFrom,
    maturityDate: payload.maturityDate,
    maturityAmount: payload.maturityAmount,
    maturityCurrency: payload.maturityCurrency,
    maturityFxRateToKrw: payload.maturityFxRateToKrw,
    autoConvertOnMaturity: payload.autoConvertOnMaturity,
    notes: payload.notes
  };
}

export function sellTransactionPayload(form: AssetForm) {
  return {
    transactionType: "sell",
    positionKey: form.positionKey,
    quantity: toNumberOrNull(form.quantity),
    price: toNumberOrNull(form.currentValue),
    fee: toNumberOrNull(form.fee) ?? 0,
    creditCash: form.creditCash,
    currency: form.currency,
    fxRateToKrw: Number(form.fxRateToKrw || 1),
    transactionDate: form.valuationDate,
    notes: form.notes
  };
}

export function dividendTransactionPayload(form: AssetForm) {
  return {
    transactionType: "dividend",
    positionKey: form.positionKey,
    amount: toNumberOrNull(form.currentValue),
    fee: toNumberOrNull(form.fee) ?? 0,
    currency: form.currency,
    fxRateToKrw: Number(form.fxRateToKrw || 1),
    transactionDate: form.valuationDate,
    creditCash: form.creditCash,
    notes: form.notes
  };
}

export function formFromAsset(asset: AssetValuation, lots: AssetValuation[] = [asset]): AssetForm {
  const saleRestriction = assetSaleRestrictionFormState(lots);

  return {
    accountId: asset.accountId,
    type: asset.type,
    name: asset.name,
    market: asset.market,
    ticker: asset.ticker ?? "",
    currency: asset.currency,
    quantity: asset.quantity?.toString() ?? "",
    averageCost: asset.averageCost?.toString() ?? "",
    currentValue: asset.currentValue?.toString() ?? "",
    fee: "",
    valuationDate: asset.valuationDate,
    purchaseFxRateToKrw: asset.purchaseFxRateToKrw.toString(),
    fxRateToKrw: asset.fxRateToKrw.toString(),
    isSaleRestricted: saleRestriction.isSaleRestricted,
    liquidFrom: saleRestriction.liquidFrom || asset.liquidFrom,
    maturityDate: asset.maturityDate ?? "",
    maturityAmount: asset.maturityAmount?.toString() ?? "",
    maturityCurrency: asset.maturityCurrency ?? asset.currency,
    maturityFxRateToKrw: (asset.maturityFxRateToKrw ?? asset.fxRateToKrw).toString(),
    autoConvertOnMaturity: asset.autoConvertOnMaturity,
    maturedAt: asset.maturedAt,
    notes: asset.notes ?? "",
    creditCash: true,
    assetId: asset.id,
    positionKey: assetAggregationKey(asset)
  };
}

export function formFromSelectedPosition(form: AssetForm, positions: AssetPosition[], positionKey: string): AssetForm {
  const position = positions.find((item) => item.positionKey === positionKey);
  if (!position) return { ...form, positionKey };

  return {
    ...form,
    positionKey,
    assetId: position.lotIds[0] ?? "",
    accountId: position.accountId,
    type: position.type,
    name: position.name,
    market: position.market,
    ticker: position.ticker ?? "",
    currency: position.currency,
    averageCost: position.averageCost?.toString() ?? "",
    fxRateToKrw: position.fxRateToKrw.toString(),
    purchaseFxRateToKrw: position.purchaseFxRateToKrw.toString()
  };
}

export function formFromTransaction(transaction: AssetTransaction, positions: AssetPosition[], accounts: Account[], assets: AssetValuation[]): AssetForm {
  const linkedAsset = transaction.assetId ? assets.find((asset) => asset.id === transaction.assetId) ?? null : null;
  const position =
    positions.find((item) => item.positionKey === transaction.positionKey) ??
    positions.find((item) => item.lotIds.includes(transaction.assetId ?? ""));

  const base = transaction.transactionType === "buy" && linkedAsset
    ? formFromAsset(linkedAsset)
    : position
      ? formFromSelectedPosition(emptyAssetForm, positions, position.positionKey)
      : emptyAssetForm;
  return {
    ...base,
    accountId: transaction.accountId || base.accountId || chooseAccountId(accounts),
    type: linkedAsset?.type ?? position?.type ?? transaction.assetType ?? base.type,
    market: linkedAsset?.market ?? position?.market ?? transaction.assetMarket ?? base.market,
    name: linkedAsset?.name ?? position?.name ?? transaction.assetName ?? "",
    ticker: linkedAsset?.ticker ?? position?.ticker ?? transaction.ticker ?? "",
    currency: transaction.currency,
    quantity: transaction.quantity?.toString() ?? "",
    averageCost: transaction.transactionType === "buy" ? transaction.price?.toString() ?? "" : base.averageCost,
    currentValue:
      transaction.transactionType === "buy"
        ? (linkedAsset?.type === "cash" ? transaction.amount : linkedAsset?.currentValue)?.toString() ?? transaction.price?.toString() ?? ""
        : transaction.transactionType === "dividend"
          ? transaction.amount?.toString() ?? ""
          : transaction.price?.toString() ?? "",
    fee: transaction.fee ? transaction.fee.toString() : "",
    valuationDate: transaction.transactionDate,
    fxRateToKrw: transaction.transactionType === "buy" ? linkedAsset?.fxRateToKrw.toString() ?? transaction.fxRateToKrw.toString() : transaction.fxRateToKrw.toString(),
    purchaseFxRateToKrw:
      transaction.transactionType === "buy" ? transaction.fxRateToKrw.toString() : base.purchaseFxRateToKrw,
    liquidFrom: base.liquidFrom || transaction.transactionDate,
    notes: transaction.notes ?? "",
    creditCash: transaction.affectsCash,
    assetId: transaction.assetId ?? base.assetId,
    positionKey: transaction.positionKey ?? base.positionKey
  };
}

/** A new trade of something already held: only price, quantity and date are left to fill in. */
export function formForHeldAsset(mode: TransactionMode, base: AssetForm, position: AssetPosition): AssetForm {
  if (mode !== "buy") {
    const form = formFromSelectedPosition(base, [position], position.positionKey);
    return mode === "sell" && isFixedType(position.type) ? { ...form, quantity: position.quantity?.toString() ?? "" } : form;
  }
  return {
    ...base,
    accountId: position.accountId,
    type: position.type,
    name: position.name,
    market: position.market,
    ticker: position.ticker ?? "",
    currency: position.currency,
    currentValue: position.ticker ? position.currentValue?.toString() ?? "" : "",
    maturityDate: position.maturityDate ?? "",
    maturityCurrency: position.maturityCurrency ?? position.currency
  };
}
