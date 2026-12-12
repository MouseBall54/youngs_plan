type SaleRestrictionAsset = {
  valuationDate: string;
  liquidFrom: string;
};

type SaleRestrictionForm = {
  valuationDate: string;
  liquidFrom: string;
  isSaleRestricted: boolean;
};

export function isAssetSaleRestricted(asset: SaleRestrictionAsset) {
  return asset.liquidFrom > asset.valuationDate;
}

export function assetSaleRestrictionFormState(assets: SaleRestrictionAsset[]) {
  const restrictedAssets = assets.filter(isAssetSaleRestricted);
  const sourceAssets = restrictedAssets.length > 0 ? restrictedAssets : assets;
  const liquidFrom = sourceAssets.reduce((latestDate, asset) => (asset.liquidFrom > latestDate ? asset.liquidFrom : latestDate), sourceAssets[0]?.liquidFrom ?? "");

  return {
    isSaleRestricted: restrictedAssets.length > 0,
    liquidFrom
  };
}

export function liquidFromForSaleRestrictionForm(form: SaleRestrictionForm) {
  return form.isSaleRestricted ? form.liquidFrom : form.valuationDate;
}

export function liquidFromForSaleRestrictionLot(asset: SaleRestrictionAsset, form: SaleRestrictionForm) {
  return form.isSaleRestricted ? form.liquidFrom : asset.valuationDate;
}

export function hasSaleRestrictionFormChanged(assets: SaleRestrictionAsset[], form: SaleRestrictionForm) {
  const current = assetSaleRestrictionFormState(assets);
  return current.isSaleRestricted !== form.isSaleRestricted || (form.isSaleRestricted && current.liquidFrom !== form.liquidFrom);
}

/** Message per input, keyed by the form field it belongs next to. */
export type FieldErrors = Record<string, string>;

const numberPattern = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const groupedNumberPattern = /^\d{1,3}(,\d{3})+(\.\d*)?$/;

export function normalizeNumberFields<T extends object>(form: T, labels: Partial<Record<keyof T, string>>): { form: T; errors: FieldErrors } {
  const next = { ...form };
  const errors: FieldErrors = {};

  for (const key of Object.keys(labels) as Array<keyof T>) {
    const text = String(form[key]).trim();
    const isValid = text === "" || numberPattern.test(text) || groupedNumberPattern.test(text);
    if (!isValid) errors[String(key)] = `${labels[key]}: 0 이상의 숫자로 입력해 주세요.`;
    next[key] = (isValid ? text.replaceAll(",", "") : "") as T[keyof T];
  }

  return { form: next, errors };
}

type SaleLot = { valuationDate: string; createdAt: string; quantity: number | null; averageCost: number | null; purchaseFxRateToKrw: number };

/** Same first-in-first-out matching the server applies; null when the lots held on that date cannot cover the sale. */
export function estimateFifoSale(lots: SaleLot[], sale: { date: string; quantity: number; price: number; fxRateToKrw: number }) {
  let remaining = sale.quantity;
  let costKrw = 0;

  for (const lot of lots
    .filter((item) => item.valuationDate <= sale.date)
    .sort((a, b) => a.valuationDate.localeCompare(b.valuationDate) || a.createdAt.localeCompare(b.createdAt))) {
    const quantity = Math.min(lot.quantity ?? 0, remaining);
    costKrw += quantity * (lot.averageCost ?? 0) * lot.purchaseFxRateToKrw;
    remaining -= quantity;
  }
  if (remaining > 0.000001) return null;

  const gainKrw = Math.round(sale.quantity * sale.price * sale.fxRateToKrw - costKrw);
  return { gainKrw, rate: costKrw > 0 ? Math.round((gainKrw / costKrw) * 1000) / 10 : null };
}

export type OriginalFx = { date: string; rate: string };

export function originalFxRate(original: OriginalFx | null, date: string) {
  return original?.date === date ? original.rate : null;
}

export function purchaseFxRateForLot(
  lot: { currency: string; purchaseFxRateToKrw: number },
  form: { currency: string; purchaseFxRateToKrw: string }
) {
  if (lot.currency === form.currency) return lot.purchaseFxRateToKrw;
  return form.currency === "KRW" ? 1 : Number(form.purchaseFxRateToKrw || 1);
}
