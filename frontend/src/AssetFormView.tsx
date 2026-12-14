import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent } from "react";
import { Plus } from "lucide-react";
import { estimateFifoSale, type FieldErrors, holdingAfterTrade, lotsBeforeSale } from "./assetFormState";
import type { Account, AssetMarket, AssetPosition, AssetTransaction, AssetType, AssetValuation, TickerSearchResult } from "./types";
import {
  assetLabels,
  formatKrw,
  formatQuantity,
  formatSignedKrw,
  formatSignedPercent,
  gainClass,
  isFixedType,
  marketLabels,
  quantityInputValue,
  toNumberOrNull,
  transactionLabels
} from "./format";
import type { AccountCashSummary, AssetForm, TransactionMode } from "./model";
import { DateField, errorStatus, FormError, labelOptions } from "./ui";
import { estimateMaturityGain, formatNativeAmount } from "./assetRows";
import { formFromSelectedPosition, heldByName, isTickerMissing, numericAssetForm } from "./assetPayload";

export function AssetFormView({
  accounts,
  assets,
  positions,
  mode,
  form,
  isSaving,
  isSearchingTickers,
  isLoadingFx,
  isAggregateAssetEdit,
  isAssetEdit,
  editingTransaction,
  transactions,
  cashByAccount,
  purchases,
  errors,
  tickerResults,
  onChange,
  onSearchTicker,
  onSelectTicker,
  isUnlisted,
  onUnlisted,
  onEditPurchase,
  onSubmit
}: {
  accounts: Account[];
  assets: AssetValuation[];
  positions: AssetPosition[];
  mode: TransactionMode;
  form: AssetForm;
  isSaving: boolean;
  isSearchingTickers: boolean;
  isLoadingFx: boolean;
  isAggregateAssetEdit: boolean;
  isAssetEdit: boolean;
  editingTransaction: AssetTransaction | null;
  transactions: AssetTransaction[];
  cashByAccount: Map<string, AccountCashSummary>;
  purchases: AssetTransaction[];
  errors: FieldErrors;
  /** Null until a search has finished. */
  tickerResults: TickerSearchResult[] | null;
  onChange: (form: AssetForm) => void;
  onSearchTicker: () => void;
  onSelectTicker: (ticker: TickerSearchResult) => void;
  /** The user said the typed name is not among the search results. */
  isUnlisted: boolean;
  onUnlisted: () => void;
  onEditPurchase: (transaction: AssetTransaction) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const selectedPosition = positions.find((position) => position.positionKey === form.positionKey) ?? null;
  const isTransactionEdit = editingTransaction !== null;
  const { form: numericForm } = numericAssetForm(mode, form);
  const ownLots = mode === "sell" ? editingTransaction?.lots ?? [] : [];
  const estimatedSale =
    mode === "sell" && (selectedPosition || ownLots.length > 0)
      ? estimateFifoSale(
          lotsBeforeSale(assets.filter((asset) => selectedPosition?.lotIds.includes(asset.id)), ownLots),
          {
            fee: toNumberOrNull(numericForm.fee) ?? 0,
            date: form.valuationDate,
            quantity: toNumberOrNull(numericForm.quantity) ?? 0,
            price: toNumberOrNull(numericForm.currentValue) ?? 0,
            fxRateToKrw: Number(numericForm.fxRateToKrw || selectedPosition?.fxRateToKrw || 1)
          }
        )
      : null;
  const estimatedDividend = mode === "dividend" ? (toNumberOrNull(numericForm.currentValue) ?? 0) - (toNumberOrNull(numericForm.fee) ?? 0) : 0;
  const fxRate = Number(numericForm.fxRateToKrw || selectedPosition?.fxRateToKrw || 1);
  const hasForeignCurrency = form.currency !== "KRW";
  const fxRateLabel = mode === "sell" ? "매도 환율" : mode === "dividend" ? "배당 환율" : "현재 환율";
  const fxRateHelp = isLoadingFx ? "환율 조회 중" : "날짜에 맞는 환율을 자동으로 채웁니다. 실제 적용된 환율로 고칠 수 있습니다.";
  // A lot's quantity, price, date and rate belong to its buy record and are edited there.
  const isPurchaseLocked = isAssetEdit && purchases.length > 0;
  const valueLabel =
    mode === "dividend" ? "배당금" : mode === "sell" ? "매도 단가" : form.type === "cash" ? "잔액" : isFixedType(form.type) ? "현재 평가액" : "현재가";
  const isWholeAsset = isFixedType(form.type) && (form.quantity === "" || Number(form.quantity) === 1);
  // With a ticker the price comes from the market; asking for it would only invite a stale number.
  const needsValue = mode !== "buy" || isAssetEdit || !form.ticker;
  const needsPurchase = mode === "buy" && !isPurchaseLocked && form.type !== "cash";
  const hasTradeMoney = !isAssetEdit && form.type !== "cash";
  const soldOutPositions = mode === "dividend" && !isTransactionEdit ? listSoldOutPositions(transactions, positions) : [];
  const tradablePositions = positions.filter((position) => position.type !== "cash" && (mode !== "dividend" || position.type !== "real_estate"));
  const isOddCurrency = form.market === "other" || form.currency !== (form.market === "us" ? "USD" : "KRW");
  const isLinkOnlyEdit = isAggregateAssetEdit && mode === "buy";
  const sellAllQuantity =
    mode === "sell" && (selectedPosition || ownLots.length > 0)
      ? (selectedPosition?.quantity ?? 0) + ownLots.reduce((sum, lot) => sum + lot.quantity, 0)
      : null;
  const isSellAllSelected =
    sellAllQuantity !== null && Math.abs((toNumberOrNull(numericForm.quantity) ?? -1) - sellAllQuantity) < 0.000001;
  const canSellAll = sellAllQuantity !== null && sellAllQuantity > 0 && !isLinkOnlyEdit;

  // A buy only needs its own price, so today's price is extra.
  const isValueOptional = needsPurchase;
  const valueField = needsValue && (
    <TextInput
      label={isValueOptional ? `${valueLabel} (선택)` : valueLabel}
      status={errorStatus(errors.currentValue)}
      htmlName={mode === "dividend" ? "dividendAmount" : mode === "sell" ? "sellPrice" : "currentValue"}
      inputMode="decimal"
      value={form.currentValue}
      onChange={(value) => onChange({ ...form, currentValue: value })}
    />
  );

  return (
    <form className={isAssetEdit ? "assetForm isAssetEdit" : "assetForm"} noValidate onSubmit={onSubmit}>
      {isLinkOnlyEdit && (
        <div className="formNotice">여러 번 나눠 산 자산입니다. 분류, 시장, 티커, 통화, 매도 제한만 한꺼번에 바뀝니다.</div>
      )}
      <section className="formSection">
        {mode !== "buy" ? (
          <>
            <Selector
              label="보유 자산"
              status={errorStatus(errors.positionKey)}
              htmlName="positionKey"
              placeholder="보유 자산 선택"
              hasSearch
              searchPlaceholder="자산, 계좌, 티커 검색"
              value={form.positionKey || undefined}
              options={[
                ...(form.positionKey && !selectedPosition ? [{ value: form.positionKey, label: form.name || "기존 거래 포지션" }] : []),
                ...tradablePositions.map((position) => ({
                  value: position.positionKey,
                  label: `${position.name} · ${position.accountName}${position.ticker ? ` · ${position.ticker}` : ""}`,
                  description: `${position.quantity?.toLocaleString("ko-KR") ?? "-"}주 · 평균 ${formatNativeAmount(position.averageCost ?? 0, position.currency)}`
                })),
                ...soldOutPositions.map((sold) => ({
                  value: sold.positionKey!,
                  label: `${sold.assetName} · ${sold.accountName}`,
                  description: "모두 판 종목"
                }))
              ]}
              onChange={(value) => {
                const sold = soldOutPositions.find((item) => item.positionKey === value);
                onChange(
                  sold
                    ? { ...form, positionKey: value, accountId: sold.accountId, type: sold.assetType ?? "stock", name: sold.assetName ?? "", market: sold.assetMarket ?? "domestic", currency: sold.currency, fxRateToKrw: "1" }
                    : formFromSelectedPosition(form, positions, value)
                );
              }}
            />
            {selectedPosition && (
              <div className="holdingSnapshot">
                <span>보유 {selectedPosition.quantity?.toLocaleString("ko-KR") ?? "-"}주 · 매수 {selectedPosition.lotCount}건</span>
                <span>
                  평균 {formatNativeAmount(selectedPosition.averageCost ?? 0, selectedPosition.currency)} · 현재{" "}
                  {formatNativeAmount(selectedPosition.currentValue ?? 0, selectedPosition.currency)}
                </span>
                <b>평가액 {formatKrw(selectedPosition.valueKrw)}</b>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="searchField">
              <TextInput
                label="종목·자산 이름"
                status={errorStatus(errors.name)}
                htmlName="assetName"
                hasAutoFocus={!isAssetEdit && !isTransactionEdit && !form.name}
                placeholder="예: 애플, 삼성전자"
                value={form.name}
                isDisabled={isLinkOnlyEdit}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && form.name.trim().length >= 2 && !form.ticker && !isSearchingTickers) {
                      event.preventDefault();
                      onSearchTicker();
                    }
                  }}
                onChange={(value) => onChange({ ...form, name: value, ...(!isAssetEdit && !isTransactionEdit && { ticker: "" }) })}
              />
              <Button
                label={isSearchingTickers ? "검색 중" : "종목 검색"}
                variant="secondary"
                isDisabled={form.name.trim().length < 2 || isSearchingTickers}
                onClick={onSearchTicker}
              />
            </div>
            {tickerResults && tickerResults.length > 0 && (
              <div className="tickerResults">
                {tickerResults.map((ticker) => (
                  <button key={`${ticker.symbol}-${ticker.exchange ?? ""}`} type="button" onClick={() => onSelectTicker(ticker)}>
                    <strong>{ticker.symbol}</strong>
                    <span>
                      {ticker.name} · {ticker.exchange ?? marketLabels[ticker.market]} · {ticker.currency}
                    </span>
                  </button>
                ))}
                {!isAssetEdit && !isTransactionEdit && isTickerMissing(form) && !heldByName(form, positions)?.ticker && (
                  <button type="button" onClick={onUnlisted}>
                    <strong>목록에 없음</strong>
                    <span>시세 없이 등록</span>
                  </button>
                )}
              </div>
            )}
            {(isUnlisted || tickerResults?.length === 0) && !isSearchingTickers && isTickerMissing(form) && (
              <p className="fieldHelp">{isUnlisted ? "시세 없이 등록합니다." : "찾은 종목이 없습니다."} 이대로 저장하면 시세가 자동으로 바뀌지 않습니다.</p>
            )}
            <div className="formGrid two">
              <Selector
                label="계좌"
                status={errorStatus(errors.accountId)}
                htmlName="accountId"
                placeholder="계좌 선택"
                value={form.accountId || undefined}
                isDisabled={isLinkOnlyEdit || isPurchaseLocked}
                options={accounts
                  .filter((account) => !account.archivedAt || account.id === form.accountId)
                  .map((account) => ({ value: account.id, label: account.name }))}
                onChange={(value) => onChange({ ...form, accountId: value })}
              />
              <Selector
                label="분류"
                htmlName="assetType"
                value={form.type}
                options={labelOptions(assetLabels)}
                onChange={(value) => {
                  const type = value as AssetType;
                  onChange({
                    ...form,
                    type,
                    maturityCurrency: type === "bond" ? form.maturityCurrency || form.currency : form.maturityCurrency
                  });
                }}
              />
            </div>
            <details className="formMore" open={isAssetEdit || form.market === "other" || Boolean(errors.ticker || errors.currency) || undefined}>
              <summary>
                시장·티커
                <small>
                  {marketLabels[form.market]} · {form.ticker || "시세 연결 없음"} · {form.currency}
                </small>
              </summary>
              <div className="formGrid two">
              <Selector
                label="시장"
                htmlName="market"
                value={form.market}
                options={labelOptions(marketLabels)}
                onChange={(value) => {
                  const market = value as AssetMarket;
                  onChange({
                    ...form,
                    market,
                    currency: market === "us" ? "USD" : "KRW",
                    maturityCurrency: market === "us" ? "USD" : "KRW",
                    purchaseFxRateToKrw: market === "us" ? form.purchaseFxRateToKrw : "1",
                    fxRateToKrw: market === "us" ? form.fxRateToKrw : "1",
                    maturityFxRateToKrw: market === "us" ? form.maturityFxRateToKrw : "1"
                  });
                }}
              />
              <TextInput
                label="티커 (시세 연결)"
                status={errorStatus(errors.ticker)}
                htmlName="ticker"
                placeholder="예: AAPL, 005930.KS"
                value={form.ticker}
                onChange={(value) => onChange({ ...form, ticker: value.toUpperCase() })}
              />
                {isOddCurrency && (
              <TextInput
                label="통화"
                status={errorStatus(errors.currency)}
                htmlName="currency"
                value={form.currency}
                onChange={(value) => {
                    const currency = value.toUpperCase().slice(0, 3);
                    onChange({
                      ...form,
                      currency,
                      maturityCurrency: form.type === "bond" ? currency : form.maturityCurrency
                    });
                  }}
              />
                )}
              </div>
            </details>
          </>
        )}
      </section>

      {!isLinkOnlyEdit && (
        <section className="formSection">
          <div className="priceQuantityGrid">
            {needsPurchase && (
              <TextInput
                label={isWholeAsset ? "매수 금액" : "매수 단가"}
                status={errorStatus(errors.averageCost)}
                htmlName="averageCost"
                inputMode="decimal"
                value={form.averageCost}
                onChange={(value) => onChange({ ...form, averageCost: value })}
              />
            )}
            {mode !== "dividend" && !isPurchaseLocked && form.type !== "cash" && !(mode === "buy" && isWholeAsset) && (
              <div className={mode === "sell" ? "sellQuantityControl" : undefined}>
                <TextInput
                  label="수량"
                  status={errorStatus(errors.quantity)}
                  htmlName="quantity"
                  inputMode="decimal"
                  value={form.quantity}
                  onChange={(value) => onChange({ ...form, quantity: value })}
                />
                {mode === "sell" && (
                  <Button
                    label="전량 매도"
                    variant="secondary"
                    aria-pressed={isSellAllSelected}
                    isDisabled={!canSellAll}
                    onClick={() => {
                      if (sellAllQuantity !== null) {
                        onChange({ ...form, quantity: quantityInputValue(sellAllQuantity) });
                      }
                    }}
                  />
                )}
              </div>
            )}
            {!isValueOptional && valueField}
          </div>
          {isPurchaseLocked && !form.ticker && <p className="fieldHelp">오늘의 값으로 저장합니다. 지난 날짜의 값은 그대로 남습니다.</p>}
          {hasForeignCurrency && (
            <>
              <div className="formGrid equal">
                {mode === "buy" && !isPurchaseLocked && (
                  <TextInput
                    label="매수 환율"
                    status={errorStatus(errors.purchaseFxRateToKrw)}
                    htmlName="purchaseFxRateToKrw"
                    inputMode="decimal"
                    value={form.purchaseFxRateToKrw}
                    onChange={(value) => onChange({ ...form, purchaseFxRateToKrw: value })}
                  />
                )}
                <TextInput
                  label={fxRateLabel}
                  status={errorStatus(errors.fxRateToKrw)}
                  htmlName="fxRateToKrw"
                  inputMode="decimal"
                  value={form.fxRateToKrw}
                  onChange={(value) => onChange({ ...form, fxRateToKrw: value })}
                />
              </div>
              {form.currency === "USD" && <p className="fieldHelp">{fxRateHelp}</p>}
            </>
          )}
        </section>
      )}

      <section className="formSection">
        {!isLinkOnlyEdit && !isPurchaseLocked && (
          <DateField
            label={mode === "sell" ? "매도일" : mode === "dividend" ? "배당일" : "매수일"}
            error={errors.valuationDate}
            value={form.valuationDate}
            onChange={(value) => onChange({ ...form, valuationDate: value })}
          />
        )}
        {hasTradeMoney && (
          <CheckboxInput
            label={mode === "buy" ? "계좌 현금에서 빼기" : "계좌 현금에 더하기"}
            description={mode === "buy" ? "예전부터 갖고 있던 자산이면 끄세요." : undefined}
            htmlName="creditCash"
            value={form.creditCash}
            onChange={(checked) => onChange({ ...form, creditCash: checked })}
          />
        )}
        {mode === "buy" && (
          <>
            {form.type === "bond" && !isLinkOnlyEdit && (
              <div className="maturityPanel">
                <CheckboxInput
                  label="만기 자동 현금 전환"
                  htmlName="autoConvertOnMaturity"
                  value={form.autoConvertOnMaturity}
                  onChange={(checked) => onChange({ ...form, autoConvertOnMaturity: checked })}
                />
                <DateField
                  label="만기일"
                  error={errors.maturityDate}
                  value={form.maturityDate}
                  onChange={(value) => onChange({ ...form, maturityDate: value })}
                />
                <div className="priceQuantityGrid">
                  <TextInput
                    label="만기 상환금액"
                    status={errorStatus(errors.maturityAmount)}
                    htmlName="maturityAmount"
                    inputMode="decimal"
                    value={form.maturityAmount}
                    onChange={(value) => onChange({ ...form, maturityAmount: value })}
                  />
                  <TextInput
                    label="상환 통화"
                    htmlName="maturityCurrency"
                    value={form.maturityCurrency}
                    onChange={(value) => onChange({ ...form, maturityCurrency: value.toUpperCase().slice(0, 3) })}
                  />
                  <TextInput
                    label="상환 환율"
                    status={errorStatus(errors.maturityFxRateToKrw)}
                    htmlName="maturityFxRateToKrw"
                    inputMode="decimal"
                    value={form.maturityFxRateToKrw}
                    onChange={(value) => onChange({ ...form, maturityFxRateToKrw: value })}
                  />
                </div>
                <div className="tradePreview compact">
                  <span>예상 만기 상환 {formatNativeAmount(toNumberOrNull(numericForm.maturityAmount) ?? 0, form.maturityCurrency || form.currency)}</span>
                  <b className={gainClass(estimateMaturityGain(numericForm))}>예상 확정손익 {formatSignedKrw(estimateMaturityGain(numericForm))}</b>
                </div>
              </div>
            )}
          </>
        )}
        <details className="formMore" open={isAssetEdit || form.isSaleRestricted || Boolean(form.notes || form.fee || errors.fee || errors.liquidFrom || (isValueOptional && errors.currentValue)) || undefined}>
          <summary>
            더 입력하기
            <small>{[hasTradeMoney && "수수료", isValueOptional && needsValue && "현재가", mode === "buy" && "매도 제한", "메모"].filter(Boolean).join("·")}</small>
          </summary>
          <div className="priceQuantityGrid">
            {hasTradeMoney && (
              <TextInput
                label="수수료·세금 (선택)"
                status={errorStatus(errors.fee)}
                htmlName="fee"
                inputMode="decimal"
                value={form.fee}
                onChange={(value) => onChange({ ...form, fee: value })}
              />
            )}
            {isValueOptional && valueField}
          </div>
          {mode === "buy" && (
            <>
            <CheckboxInput
              label="매도 제한"
              htmlName="isSaleRestricted"
              value={form.isSaleRestricted}
              onChange={(checked) =>
                  onChange({
                    ...form,
                    isSaleRestricted: checked,
                    liquidFrom: checked ? form.liquidFrom : form.valuationDate
                  })
                }
            />
            {form.isSaleRestricted && (
              <DateField
                label="매도 가능일"
                error={errors.liquidFrom}
                value={form.liquidFrom}
                onChange={(value) => onChange({ ...form, liquidFrom: value })}
              />
            )}
            </>
          )}
        {!isLinkOnlyEdit && (
          <TextArea label="메모" htmlName="notes" value={form.notes} onChange={(value) => onChange({ ...form, notes: value })} />
        )}
        </details>
      </section>

      {isPurchaseLocked && (
        <section className="formSection">
          <div className="formStepHeader">
            <div>
              <strong>매수 기록 {purchases.length.toLocaleString("ko-KR")}건</strong>
              <p>수량, 매수 단가, 매수일, 매수 환율은 매수 기록에서 고칩니다.</p>
            </div>
          </div>
          <ul className="purchaseList">
            {purchases.map((purchase) => (
              <li key={purchase.id}>
                <span>
                  {purchase.transactionDate}
                  {purchase.quantity !== null ? ` · ${formatQuantity(purchase.quantity)}주` : ""}
                  {purchase.price !== null ? ` · ${formatNativeAmount(purchase.price, purchase.currency)}` : ""}
                </span>
                <Button label="기록 수정" variant="secondary" onClick={() => onEditPurchase(purchase)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isAssetEdit && (
        <TradeSaveSummary
          mode={mode}
          form={numericForm}
          positions={positions}
          cashByAccount={cashByAccount}
          isEdit={isTransactionEdit}
          estimatedSellGain={estimatedSale?.gainKrw ?? null}
          estimatedSellRate={estimatedSale?.rate ?? null}
          estimatedDividendKrw={estimatedDividend * fxRate}
        />
      )}
      <FormError message={errors.assetForm} />
      <Button
        type="submit"
        variant="primary"
        isDisabled={!accounts.length || isSaving || isLoadingFx}
        icon={!isAssetEdit && !isTransactionEdit ? <Plus size={18} /> : undefined}
        label={
          isSaving
            ? "저장 중"
            : isLoadingFx
              ? "환율 조회 중"
              : isAssetEdit
                ? "자산 정보 저장"
                : `${transactionLabels[mode]} ${isTransactionEdit ? "기록 수정" : "등록"}`
        }
      />
    </form>
  );
}

/** Sold out positions still receive dividends; they only live on in their trades. */
function listSoldOutPositions(transactions: AssetTransaction[], positions: AssetPosition[]) {
  const seen = new Set(positions.map((position) => position.positionKey));
  return transactions.filter((item) => {
    if (item.transactionType !== "sell" || !item.positionKey || seen.has(item.positionKey)) return false;
    seen.add(item.positionKey);
    return true;
  });
}

function TradeSaveSummary({
  mode,
  form,
  positions,
  cashByAccount,
  isEdit,
  estimatedSellGain,
  estimatedSellRate,
  estimatedDividendKrw
}: {
  mode: TransactionMode;
  form: AssetForm;
  positions: AssetPosition[];
  cashByAccount: Map<string, AccountCashSummary>;
  isEdit: boolean;
  estimatedSellGain: number | null;
  estimatedSellRate: number | null;
  estimatedDividendKrw: number;
}) {
  const unitValue = toNumberOrNull(form.currentValue) ?? 0;
  const quantity = toNumberOrNull(form.quantity) ?? (isFixedType(form.type) ? 1 : 0);
  const price = mode === "buy" ? toNumberOrNull(form.averageCost) ?? 0 : unitValue;
  const fee = toNumberOrNull(form.fee) ?? 0;
  const amount = mode === "dividend" || form.type === "cash" ? unitValue : quantity * price;
  const fxRate = Number((mode === "buy" ? form.purchaseFxRateToKrw : form.fxRateToKrw) || 1);
  const held = positions.find((position) =>
    mode !== "buy"
      ? position.positionKey === form.positionKey
      : position.accountId === form.accountId &&
        (form.ticker ? position.ticker?.toUpperCase() === form.ticker && position.market === form.market : !position.ticker && position.type === form.type && position.name === form.name.trim())
  );
  const accountCash = cashByAccount.get(form.accountId);
  const cash = !form.creditCash || form.type === "cash" || !form.accountId ? null : (form.currency === "USD" ? accountCash?.cashUsd : accountCash?.cashKrw) ?? 0;
  // While editing, today's holdings already include this trade.
  const after = isEdit || amount <= 0 ? null : holdingAfterTrade(mode, held ? { quantity: held.quantity ?? 0, averageCost: held.averageCost ?? 0 } : null, { quantity, price, amount, fee }, cash);

  return (
    <section className="tradePreview saveSummary" aria-label="저장 전 요약">
      <strong>저장 전 요약</strong>
      <dl>
        <div>
          <dt>대상</dt>
          <dd>{form.name || "미입력"}</dd>
        </div>
        {mode !== "dividend" && (
          <div>
            <dt>{transactionLabels[mode]} 금액</dt>
            <dd>
              {form.currency !== "KRW" && `${formatNativeAmount(amount, form.currency)} · `}
              {formatKrw(Math.round(amount * fxRate))}
            </dd>
          </div>
        )}
        {mode === "sell" && (
          <div>
            <dt>예상 손익</dt>
            <dd className={gainClass(estimatedSellGain ?? 0)}>
              {estimatedSellGain === null ? "-" : `${formatSignedKrw(estimatedSellGain)} · ${formatSignedPercent(estimatedSellRate)}`}
            </dd>
          </div>
        )}
        {mode === "dividend" && (
          <div>
            <dt>배당 수익</dt>
            <dd>{formatKrw(Math.round(estimatedDividendKrw))}</dd>
          </div>
        )}
        {after && mode !== "dividend" && form.type !== "cash" && !isFixedType(form.type) && (
          <div>
            <dt>저장 후 보유</dt>
            <dd>
              {formatQuantity(after.quantity)}주{after.quantity > 0 && ` · 평균 ${formatNativeAmount(after.averageCost, form.currency)}`}
            </dd>
          </div>
        )}
        {after && after.cash !== null && (
          <div>
            <dt>저장 후 계좌 현금</dt>
            <dd>{after.cash < 0 ? `${formatNativeAmount(-after.cash, form.currency)} 부족` : formatNativeAmount(after.cash, form.currency)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
