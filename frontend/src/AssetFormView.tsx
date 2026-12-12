import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent } from "react";
import { Plus } from "lucide-react";
import { estimateFifoSale, type FieldErrors } from "./assetFormState";
import type { Account, AssetMarket, AssetPosition, AssetTransaction, AssetType, AssetValuation, TickerSearchResult } from "./types";
import {
  assetLabels,
  editableTransactionLabels,
  formatKrw,
  formatPercent,
  formatQuantity,
  formatSignedKrw,
  gainClass,
  marketLabels,
  quantityInputValue,
  toNumberOrNull,
  transactionLabels
} from "./format";
import type { AssetForm, TransactionMode } from "./model";
import { DateField, errorStatus, FormError, labelOptions, Segmented } from "./ui";
import { estimateMaturityGain, formatNativeAmount } from "./assetRows";
import { formFromSelectedPosition, numericAssetForm } from "./assetPayload";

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
  isTransactionEdit,
  purchases,
  errors,
  tickerResults,
  onModeChange,
  onChange,
  onSearchTicker,
  onSelectTicker,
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
  isTransactionEdit: boolean;
  purchases: AssetTransaction[];
  errors: FieldErrors;
  tickerResults: TickerSearchResult[];
  onModeChange: (mode: TransactionMode) => void;
  onChange: (form: AssetForm) => void;
  onSearchTicker: () => void;
  onSelectTicker: (ticker: TickerSearchResult) => void;
  onEditPurchase: (transaction: AssetTransaction) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const selectedPosition = positions.find((position) => position.positionKey === form.positionKey) ?? null;
  const { form: numericForm } = numericAssetForm(mode, form);
  const estimatedSale =
    mode === "sell" && selectedPosition
      ? estimateFifoSale(
          assets.filter((asset) => selectedPosition.lotIds.includes(asset.id)),
          {
            date: form.valuationDate,
            quantity: toNumberOrNull(numericForm.quantity) ?? 0,
            price: toNumberOrNull(numericForm.currentValue) ?? 0,
            fxRateToKrw: Number(numericForm.fxRateToKrw || selectedPosition.fxRateToKrw || 1)
          }
        )
      : null;
  const estimatedDividend = mode === "dividend" ? toNumberOrNull(numericForm.currentValue) ?? 0 : 0;
  const fxRate = Number(numericForm.fxRateToKrw || selectedPosition?.fxRateToKrw || 1);
  const hasForeignCurrency = form.currency !== "KRW";
  const fxRateLabel = mode === "sell" ? "매도 환율" : mode === "dividend" ? "배당 환율" : "현재 환율";
  const fxRateHelp = isLoadingFx ? "환율 조회 중" : "날짜에 맞는 환율을 자동으로 채웁니다. 실제 적용된 환율로 고칠 수 있습니다.";
  // A lot's quantity, price, date and rate belong to its buy record and are edited there.
  const isPurchaseLocked = isAssetEdit && purchases.length > 0;
  const valueLabel =
    mode === "dividend" ? "배당금" : mode === "sell" ? "매도 단가" : form.ticker || form.quantity ? "현재가" : form.type === "cash" ? "잔액" : "평가액";
  const isLinkOnlyEdit = isAggregateAssetEdit && mode === "buy";
  const sellAllQuantity = mode === "sell" ? selectedPosition?.quantity ?? null : null;
  const isSellAllSelected =
    sellAllQuantity !== null && Math.abs((toNumberOrNull(numericForm.quantity) ?? -1) - sellAllQuantity) < 0.000001;
  const canSellAll = sellAllQuantity !== null && sellAllQuantity > 0 && !isLinkOnlyEdit;

  return (
    <form className={isAssetEdit ? "assetForm isAssetEdit" : "assetForm"} noValidate onSubmit={onSubmit}>
      {isLinkOnlyEdit && (
        <div className="formNotice">여러 번 나눠 산 자산입니다. 분류, 시장, 티커, 통화, 매도 제한만 한꺼번에 바뀝니다.</div>
      )}
      {!isAssetEdit && !isTransactionEdit && (
        <section className="formSection">
          <div className="formStepHeader">
            <span>1</span>
            <div>
              <strong>거래 유형</strong>
              <p>매수, 매도, 배당 중 하나를 선택합니다.</p>
            </div>
          </div>
          <div className="transactionMode">
            <Segmented label="거래 유형" options={editableTransactionLabels} value={mode} onChange={(value) => onModeChange(value as TransactionMode)} />
          </div>
        </section>
      )}

      <section className="formSection">
        <div className="formStepHeader">
          <span>2</span>
          <div>
            <strong>{isAssetEdit ? "자산 정보" : "대상"}</strong>
            <p>
              {isAssetEdit ? "이름, 분류, 시세 연결을 바꿉니다." : mode === "buy" ? "계좌와 자산 정보를 입력합니다." : "거래할 보유 자산을 선택합니다."}
            </p>
          </div>
        </div>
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
                ...positions.map((position) => ({
                  value: position.positionKey,
                  label: `${position.name} · ${position.accountName}${position.ticker ? ` · ${position.ticker}` : ""}`,
                  description: `${position.quantity?.toLocaleString("ko-KR") ?? "-"}주 · 평균 ${formatNativeAmount(position.averageCost ?? 0, position.currency)}`
                }))
              ]}
              onChange={(value) => onChange(formFromSelectedPosition(form, positions, value))}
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
            <div className="formGrid three">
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
                    currency: market === "us" ? "USD" : form.currency === "USD" ? "KRW" : form.currency,
                    maturityCurrency: market === "us" ? "USD" : form.currency === "USD" ? "KRW" : form.maturityCurrency,
                    purchaseFxRateToKrw: market === "us" ? form.purchaseFxRateToKrw : "1",
                    fxRateToKrw: market === "us" ? form.fxRateToKrw : "1",
                    maturityFxRateToKrw: market === "us" ? form.maturityFxRateToKrw : "1"
                  });
                }}
              />
            </div>
            <div className="searchField">
              <TextInput
                label="자산명"
                status={errorStatus(errors.name)}
                htmlName="assetName"
                placeholder="종목명이나 자산 이름"
                value={form.name}
                isDisabled={isLinkOnlyEdit}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && form.name.trim().length >= 2 && !isSearchingTickers) {
                      event.preventDefault();
                      onSearchTicker();
                    }
                  }}
                onChange={(value) => onChange({ ...form, name: value })}
              />
              <Button
                label={isSearchingTickers ? "검색 중" : "종목 검색"}
                variant="secondary"
                isDisabled={form.name.trim().length < 2 || isSearchingTickers}
                onClick={onSearchTicker}
              />
            </div>
            {tickerResults.length > 0 && (
              <div className="tickerResults">
                {tickerResults.map((ticker) => (
                  <button key={`${ticker.symbol}-${ticker.exchange ?? ""}`} type="button" onClick={() => onSelectTicker(ticker)}>
                    <strong>{ticker.symbol}</strong>
                    <span>
                      {ticker.name} · {ticker.exchange ?? marketLabels[ticker.market]} · {ticker.currency}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="formGrid two">
              <TextInput
                label="티커 (시세 연결)"
                status={errorStatus(errors.ticker)}
                htmlName="ticker"
                placeholder="예: AAPL, 005930.KS"
                value={form.ticker}
                onChange={(value) => onChange({ ...form, ticker: value.toUpperCase() })}
              />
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
            </div>
          </>
        )}
      </section>

      {!isLinkOnlyEdit && (
        <section className="formSection">
          <div className="formStepHeader">
            <span>3</span>
            <div>
              <strong>{isPurchaseLocked ? "현재가" : "금액"}</strong>
              <p>{isPurchaseLocked ? "티커가 있으면 새로고침할 때 자동으로 바뀝니다." : "단가, 수량, 환율을 입력합니다."}</p>
            </div>
          </div>
          <div className="priceQuantityGrid">
            {mode === "buy" && !isPurchaseLocked && (
              <TextInput
                label="매수 단가"
                status={errorStatus(errors.averageCost)}
                htmlName="averageCost"
                inputMode="decimal"
                value={form.averageCost}
                onChange={(value) => onChange({ ...form, averageCost: value })}
              />
            )}
            {mode !== "dividend" && !isPurchaseLocked && (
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
            <TextInput
              label={mode === "buy" && form.quantity && !isPurchaseLocked ? `${valueLabel} (비우면 매수 단가)` : valueLabel}
              status={errorStatus(errors.currentValue)}
              htmlName={mode === "dividend" ? "dividendAmount" : mode === "sell" ? "sellPrice" : "currentValue"}
              inputMode="decimal"
              value={form.currentValue}
              onChange={(value) => onChange({ ...form, currentValue: value })}
            />
          </div>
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
        <div className="formStepHeader">
          <span>4</span>
          <div>
            <strong>{isAssetEdit ? "매도 제한과 메모" : "날짜와 조건"}</strong>
            <p>{mode === "buy" ? "바로 팔 수 없는 자산이면 매도 제한을 켭니다." : "거래한 날짜를 입력합니다."}</p>
          </div>
        </div>
        {!isLinkOnlyEdit && !isPurchaseLocked && (
          <DateField
            label={mode === "sell" ? "매도일" : mode === "dividend" ? "배당일" : "매수일"}
            error={errors.valuationDate}
            value={form.valuationDate}
            onChange={(value) => onChange({ ...form, valuationDate: value })}
          />
        )}
        {mode === "dividend" && (
          <CheckboxInput
            label="계좌 현금에 더하기"
            htmlName="creditCash"
            value={form.creditCash}
            onChange={(checked) => onChange({ ...form, creditCash: checked })}
          />
        )}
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
        {!isLinkOnlyEdit && (
          <TextArea label="메모" htmlName="notes" value={form.notes} onChange={(value) => onChange({ ...form, notes: value })} />
        )}
      </section>

      {isPurchaseLocked && (
        <section className="formSection">
          <div className="formStepHeader">
            <span>5</span>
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
          selectedPosition={selectedPosition}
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

function TradeSaveSummary({
  mode,
  form,
  selectedPosition,
  estimatedSellGain,
  estimatedSellRate,
  estimatedDividendKrw
}: {
  mode: TransactionMode;
  form: AssetForm;
  selectedPosition: AssetPosition | null;
  estimatedSellGain: number | null;
  estimatedSellRate: number | null;
  estimatedDividendKrw: number;
}) {
  const quantity = toNumberOrNull(form.quantity);
  const unitValue = toNumberOrNull(form.currentValue);
  const averageCost = toNumberOrNull(form.averageCost);
  const fxRate = Number(form.fxRateToKrw || 1);
  const buyAmount = quantity !== null && averageCost !== null ? quantity * averageCost * fxRate : (unitValue ?? 0) * fxRate;
  const sellAmount = (quantity ?? 0) * (unitValue ?? 0) * fxRate;

  return (
    <section className="tradePreview saveSummary" aria-label="저장 전 요약">
      <div className="formStepHeader">
        <span>5</span>
        <div>
          <strong>저장 전 요약</strong>
          <p>{transactionLabels[mode]} 저장 후 반영될 금액을 확인합니다.</p>
        </div>
      </div>
      <dl>
        <div>
          <dt>대상</dt>
          <dd>{mode === "buy" ? form.name || "자산명 미입력" : selectedPosition?.name ?? "보유 자산 미선택"}</dd>
        </div>
        <div>
          <dt>거래일</dt>
          <dd>{form.valuationDate}</dd>
        </div>
        {mode === "buy" && (
          <div>
            <dt>매수 금액</dt>
            <dd>{formatKrw(Math.round(buyAmount))}</dd>
          </div>
        )}
        {mode === "sell" && (
          <>
            <div>
              <dt>매도 금액</dt>
              <dd>{formatKrw(Math.round(sellAmount))}</dd>
            </div>
            <div>
              <dt>예상 손익</dt>
              <dd className={gainClass(estimatedSellGain ?? 0)}>
                {formatSignedKrw(estimatedSellGain ?? 0)} · {formatPercent(estimatedSellRate)}
              </dd>
            </div>
          </>
        )}
        {mode === "dividend" && (
          <div>
            <dt>배당 수익</dt>
            <dd>{formatKrw(Math.round(estimatedDividendKrw))}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
