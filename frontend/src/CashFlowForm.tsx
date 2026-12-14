import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent, useState } from "react";
import { createCashFlow, fetchUsdKrwRate } from "./api";
import { formatNativeAmount } from "./assetRows";
import { type FieldErrors, normalizeNumberFields } from "./assetFormState";
import { localDateString } from "./format";
import type { AccountCashSummary } from "./model";
import type { Account } from "./types";
import { DateField, errorStatus, FormError, Segmented } from "./ui";

export type CashFlowKind = "deposit" | "withdraw" | "transfer" | "exchange";

const kindLabels: Record<CashFlowKind, string> = { deposit: "입금", withdraw: "출금", transfer: "이체", exchange: "환전" };

export function CashFlowForm({
  accounts,
  cashByAccount,
  initialKind = "deposit",
  initialAccountId = "",
  onDirty,
  onSaved
}: {
  accounts: Account[];
  cashByAccount: Map<string, AccountCashSummary>;
  initialKind?: CashFlowKind;
  initialAccountId?: string;
  onDirty: (isDirty: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const [kind, setKind] = useState(initialKind);
  const [currency, setCurrency] = useState("KRW");
  const [form, setForm] = useState({ accountId: initialAccountId, toAccountId: "", date: localDateString(), amount: "", receivedAmount: "", notes: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const receivedCurrency = currency === "KRW" ? "USD" : "KRW";
  const amounts = normalizeNumberFields(form, { amount: "금액", receivedAmount: "받은 금액" });
  const amount = Number(amounts.form.amount);
  const currencyLabel = currency === "USD" ? "달러" : "원화";
  const accountOptions = accounts.filter((account) => !account.archivedAt).map((account) => ({ value: account.id, label: account.name }));
  const received = Number(amounts.form.receivedAmount);
  const balanceOf = (accountId: string) => cashByAccount.get(accountId)?.[currency === "USD" ? "cashUsd" : "cashKrw"] ?? 0;
  const balance = balanceOf(form.accountId);
  const rate = currency === "KRW" ? amount / received : received / amount;

  function change(next: Partial<typeof form>) {
    setForm({ ...form, ...next });
    setErrors({});
    onDirty(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: FieldErrors = { ...amounts.errors };
    if (!form.accountId) found.accountId = "계좌를 선택해 주세요.";
    if (kind === "transfer" && (!form.toAccountId || form.toAccountId === form.accountId)) found.toAccountId = "돈을 받을 다른 계좌를 선택해 주세요.";
    if (!form.date) found.date = "날짜를 입력해 주세요.";
    if (form.date > localDateString()) found.date = "오늘보다 뒤의 날짜는 입력할 수 없습니다.";
    if (!(amount > 0)) found.amount = "금액을 입력해 주세요.";
    if (kind === "exchange" && !(received > 0)) found.receivedAmount = "받은 금액을 입력해 주세요.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    try {
      setIsSaving(true);
      const fxRateToKrw = currency === "USD" && kind !== "exchange" ? (await fetchUsdKrwRate(form.date)).rate : 1;
      await createCashFlow({
        kind,
        accountId: form.accountId,
        toAccountId: kind === "transfer" ? form.toAccountId : null,
        date: form.date,
        currency,
        amount,
        receivedAmount: kind === "exchange" ? received : null,
        fxRateToKrw,
        notes: form.notes
      });
      onSaved(`${kindLabels[kind]} 기록 완료`);
    } catch (error) {
      setErrors({ form: error instanceof Error ? error.message : "저장하지 못했습니다." });
      setIsSaving(false);
    }
  }

  return (
    <form className="assetForm" noValidate onSubmit={(event) => void submit(event)}>
      <Segmented label="입출금 종류" options={kindLabels} value={kind} onChange={(value) => setKind(value as CashFlowKind)} />
      <Selector
        label={kind === "transfer" ? "보내는 계좌" : "계좌"}
        htmlName="cashAccountId"
        status={errorStatus(errors.accountId)}
        placeholder="계좌 선택"
        value={form.accountId || undefined}
        options={accountOptions}
        onChange={(accountId) => change({ accountId })}
      />
      {kind === "transfer" && (
        <Selector
          label="받는 계좌"
          htmlName="cashToAccountId"
          status={errorStatus(errors.toAccountId)}
          placeholder="계좌 선택"
          value={form.toAccountId || undefined}
          options={accountOptions.filter((option) => option.value !== form.accountId)}
          onChange={(toAccountId) => change({ toAccountId })}
        />
      )}
      <Segmented
        label={kind === "exchange" ? "환전 방향" : "통화"}
        options={kind === "exchange" ? { KRW: "원 → 달러", USD: "달러 → 원" } : { KRW: "원", USD: "달러" }}
        value={currency}
        onChange={setCurrency}
      />
      <div className="priceQuantityGrid">
        <TextInput
          label={`${kind === "exchange" ? "낸 금액" : "금액"} (${currency})`}
          status={errorStatus(errors.amount)}
          htmlName="cashAmount"
          hasAutoFocus={Boolean(initialAccountId)}
          inputMode="decimal"
          value={form.amount}
          onChange={(value) => change({ amount: value })}
        />
        {kind === "exchange" && (
          <TextInput
            label={`받은 금액 (${receivedCurrency})`}
            status={errorStatus(errors.receivedAmount)}
            htmlName="cashReceivedAmount"
            inputMode="decimal"
            value={form.receivedAmount}
            onChange={(value) => change({ receivedAmount: value })}
          />
        )}
      </div>
      <DateField label="날짜" error={errors.date} value={form.date} onChange={(date) => change({ date })} />
      <TextInput label="메모" htmlName="cashNotes" value={form.notes} onChange={(notes) => change({ notes })} />
      {form.accountId && amount > 0 && (
        <section className="tradePreview saveSummary" aria-label="저장 전 요약">
          <dl>
            <div>
              <dt>저장 후 {kind === "transfer" && "보내는 계좌 "}{currencyLabel} 현금</dt>
              <dd>
                {formatNativeAmount(balance, currency)} → {formatNativeAmount(balance + (kind === "deposit" ? amount : -amount), currency)}
              </dd>
            </div>
            {kind === "transfer" && form.toAccountId && form.toAccountId !== form.accountId && (
              <div>
                <dt>저장 후 받는 계좌 {currencyLabel} 현금</dt>
                <dd>
                  {formatNativeAmount(balanceOf(form.toAccountId), currency)} → {formatNativeAmount(balanceOf(form.toAccountId) + amount, currency)}
                </dd>
              </div>
            )}
            {kind === "exchange" && received > 0 && (
              <div>
                <dt>적용 환율</dt>
                <dd>₩{rate.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
      <FormError message={errors.form} />
      <Button type="submit" variant="primary" isDisabled={isSaving} label={isSaving ? "저장 중" : `${kindLabels[kind]} 기록`} />
    </form>
  );
}
