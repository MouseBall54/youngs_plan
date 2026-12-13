import { FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Archive, Pencil, Plus, Trash2 } from "lucide-react";
import type { FieldErrors } from "./assetFormState";
import { formatNativeAmount } from "./assetRows";
import { CashFlowForm, type CashFlowKind } from "./CashFlowForm";
import { formatDisplayDate, formatKrw, formatUsd, nativeTransactionAmount, transactionLabel } from "./format";
import { type AccountForm, accountIconOptionFor, accountIconOptions, type AccountCashSummary } from "./model";
import type { Account, AssetTransaction } from "./types";
import { DateField, errorStatus, FormError } from "./ui";

export function AccountsView({
  openAccounts,
  archivedAccounts,
  form,
  errors,
  isFormOpen,
  editingAccountId,
  isSaving,
  accountAssetCounts,
  accountValueById,
  accountCashById,
  transactions,
  onCashSaved,
  onDeleteTransaction,
  onFormChange,
  onAdd,
  onCloseForm,
  onSubmit,
  onEdit,
  onArchive,
  onDelete
}: {
  openAccounts: Account[];
  archivedAccounts: Account[];
  form: AccountForm;
  errors: FieldErrors;
  isFormOpen: boolean;
  editingAccountId: string | null;
  isSaving: boolean;
  accountAssetCounts: Map<string, number>;
  accountValueById: Map<string, number>;
  accountCashById: Map<string, AccountCashSummary>;
  transactions: AssetTransaction[];
  onCashSaved: (message: string) => void;
  onDeleteTransaction: (transaction: AssetTransaction) => void;
  onFormChange: (form: AccountForm) => void;
  onAdd: () => void;
  onCloseForm: () => void;
  onSubmit: (event: FormEvent) => void;
  onEdit: (account: Account) => void;
  onArchive: (account: Account, archived: boolean) => void;
  onDelete: (account: Account) => void;
}) {
  const sortedAccounts = [...openAccounts].sort((a, b) => (accountValueById.get(b.id) ?? 0) - (accountValueById.get(a.id) ?? 0));
  const restrictedAccountCount = openAccounts.filter((account) => account.liquidityRestricted).length;
  const [cashEntry, setCashEntry] = useState<{ kind: CashFlowKind; accountId: string } | null>(null);
  const isCashDirtyRef = useRef(false);

  function changeCashEntry(next: typeof cashEntry) {
    if (cashEntry && isCashDirtyRef.current && !window.confirm("입력하던 내용이 사라집니다. 계속할까요?")) return;
    isCashDirtyRef.current = false;
    setCashEntry(next);
  }

  return (
    <section className="panel accountListPanel">
      <div className="sectionHeader">
        <div>
          <h2>계좌 목록</h2>
          <span>{openAccounts.length.toLocaleString("ko-KR")}개 계좌 · 제한 {restrictedAccountCount.toLocaleString("ko-KR")}개</span>
        </div>
        <Button label="입출금" variant="secondary" onClick={() => changeCashEntry({ kind: "deposit", accountId: "" })} />
        <Button label="계좌 등록" variant="primary" icon={<Plus size={17} />} onClick={onAdd} />
      </div>
      {cashEntry && (
        <CashEntryPanel key={`${cashEntry.accountId}-${cashEntry.kind}`} onClose={() => changeCashEntry(null)}>
          <CashFlowForm
            accounts={openAccounts}
            cashByAccount={accountCashById}
            initialKind={cashEntry.kind}
            initialAccountId={cashEntry.accountId}
            onDirty={(isDirty) => {
              isCashDirtyRef.current = isDirty;
            }}
            onSaved={(message) => {
              isCashDirtyRef.current = false;
              setCashEntry(null);
              onCashSaved(message);
            }}
          />
        </CashEntryPanel>
      )}
      {isFormOpen && (
        <AccountFormPanel
          key={editingAccountId ?? "new"}
          form={form}
          errors={errors}
          isEditing={editingAccountId !== null}
          isSaving={isSaving}
          onFormChange={onFormChange}
          onClose={onCloseForm}
          onSubmit={onSubmit}
        />
      )}
      <div className="accountList">
        {openAccounts.length === 0 ? (
          <span className="emptyText">등록된 계좌 없음</span>
        ) : (
          sortedAccounts.map((account) => {
            const accountAssetCount = accountAssetCounts.get(account.id) ?? 0;
            const accountValueKrw = accountValueById.get(account.id) ?? 0;
            const accountCash = accountCashById.get(account.id);
            const cashParts = [
              accountCash?.cashKrw ? formatKrw(accountCash.cashKrw) : "",
              accountCash?.cashUsd ? formatUsd(accountCash.cashUsd) : ""
            ].filter(Boolean);
            const iconOption = accountIconOptionFor(account.iconKey);
            const AccountIcon = iconOption.Icon;

            return (
              <details className="accountItem foldedRow" key={account.id}>
                <summary>
                  <span className="accountIcon" aria-hidden="true">
                    <AccountIcon />
                  </span>
                  <span>
                    <strong>{account.name}</strong>
                    <small>
                      {account.institution || "기관 미입력"}
                      {account.liquidityRestricted && <em className="accountRestrictionBadge"> · 현금화 제한</em>}
                    </small>
                  </span>
                  <span>
                    <b>{formatKrw(accountValueKrw)}</b>
                    <small>{cashParts.length > 0 ? `현금 ${cashParts.join(" + ")}` : "현금 없음"}</small>
                  </span>
                </summary>
                <dl className="foldedRowDetails">
                  <div>
                    <dt>연결 자산</dt>
                    <dd>{accountAssetCount.toLocaleString("ko-KR")}개</dd>
                  </div>
                  {account.liquidityRestricted && (
                    <div>
                      <dt>현금화 가능</dt>
                      <dd className="accountRestrictionBadge">
                        {account.liquidityUnlockDate ? `${formatDisplayDate(account.liquidityUnlockDate)}부터` : "해지일 미입력"}
                        {account.liquidityRestrictionReason ? ` · ${account.liquidityRestrictionReason}` : ""}
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="foldedRowActions">
                  <Button label={`${account.name} 입금`} variant="secondary" onClick={() => changeCashEntry({ kind: "deposit", accountId: account.id })}>
                    입금
                  </Button>
                  <Button label={`${account.name} 출금`} variant="secondary" onClick={() => changeCashEntry({ kind: "withdraw", accountId: account.id })}>
                    출금
                  </Button>
                  <Button label={`${account.name} 이체`} variant="secondary" onClick={() => changeCashEntry({ kind: "transfer", accountId: account.id })}>
                    이체
                  </Button>
                </div>
                <CashHistory
                  accountId={account.id}
                  transactions={transactions}
                  onDelete={onDeleteTransaction}
                />
                <div className="foldedRowActions">
                  <Button label={`${account.name} 수정`} variant="secondary" icon={<Pencil size={16} />} onClick={() => onEdit(account)}>
                    수정
                  </Button>
                  <Button label={`${account.name} 보관`} variant="secondary" icon={<Archive size={16} />} onClick={() => onArchive(account, true)}>
                    보관
                  </Button>
                  <Button label={`${account.name} 삭제`} variant="secondary" icon={<Trash2 size={16} />} onClick={() => onDelete(account)}>
                    삭제
                  </Button>
                </div>
              </details>
            );
          })
        )}
      </div>
      {archivedAccounts.length > 0 && (
        <details className="archivedAccounts">
          <summary>보관한 계좌 {archivedAccounts.length.toLocaleString("ko-KR")}개</summary>
          <ul>
            {archivedAccounts.map((account) => (
              <li key={account.id}>
                <span>{account.name}</span>
                <Button label="보관 해제" variant="secondary" onClick={() => onArchive(account, false)} />
                <Button label="삭제" variant="secondary" onClick={() => onDelete(account)} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const cashHistoryPageSize = 5;

function CashHistory({
  accountId,
  transactions,
  onDelete
}: {
  accountId: string;
  transactions: AssetTransaction[];
  onDelete: (transaction: AssetTransaction) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const records = transactions.filter((item) => item.accountId === accountId && item.transactionType === "deposit");

  /** The other account of a transfer; its record has the same id with the other ending. */
  function transferPartner({ id }: AssetTransaction) {
    if (!id.startsWith("transfer-")) return "";
    const isOut = id.endsWith("-out");
    const partner = transactions.find((item) => item.id === id.replace(/-(in|out)$/, isOut ? "-in" : "-out"));
    return partner ? ` ${isOut ? "→" : "←"} ${partner.accountName}` : "";
  }

  return (
    <section className="cashHistory">
      <h3>입출금 이력{records.length > 0 && ` ${records.length.toLocaleString("ko-KR")}건`}</h3>
      {records.length === 0 && <span className="emptyText">입출금 기록이 없습니다.</span>}
      <ul>
        {records.slice(0, isExpanded ? undefined : cashHistoryPageSize).map((transaction) => {
          const label = transactionLabel(transaction);
          const amount = nativeTransactionAmount(transaction);
          return (
            <li key={transaction.id}>
              <span>
                <strong>
                  {label}
                  {transferPartner(transaction)}
                </strong>
                <small>
                  {formatDisplayDate(transaction.transactionDate)}
                  {transaction.notes && transaction.notes !== label && ` · ${transaction.notes}`}
                </small>
              </span>
              <b>
                {amount > 0 ? "+" : "-"}
                {formatNativeAmount(Math.abs(amount), transaction.currency)}
              </b>
              <IconButton
                label={`${formatDisplayDate(transaction.transactionDate)} ${label} 기록 삭제`}
                icon={<Trash2 size={15} />}
                variant="ghost"
                onClick={() => onDelete(transaction)}
              />
            </li>
          );
        })}
      </ul>
      {!isExpanded && records.length > cashHistoryPageSize && (
        <Button label={`전체 ${records.length.toLocaleString("ko-KR")}건 보기`} variant="secondary" onClick={() => setIsExpanded(true)} />
      )}
    </section>
  );
}

function CashEntryPanel({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const panelRef = useRef<HTMLElement | null>(null);

  // It can be opened from a row further down; with the account known, the amount is the first thing to type.
  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: "start" });
    panelRef.current?.querySelector<HTMLElement>('[name="cashAmount"]')?.focus({ preventScroll: true });
  }, []);

  return (
    <section className="panel tradeEntryPanel" ref={panelRef}>
      <div className="sectionHeader">
        <div>
          <h2>입출금 기록</h2>
          <span>입금, 출금, 이체, 환전을 실제 날짜로 기록합니다.</span>
        </div>
        <Button label="닫기" variant="secondary" onClick={onClose} />
      </div>
      {children}
    </section>
  );
}

function AccountFormPanel({
  form,
  errors,
  isEditing,
  isSaving,
  onFormChange,
  onClose,
  onSubmit
}: {
  form: AccountForm;
  errors: FieldErrors;
  isEditing: boolean;
  isSaving: boolean;
  onFormChange: (form: AccountForm) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const panelRef = useRef<HTMLElement | null>(null);

  // Editing starts from a row further down, so bring the form into view.
  useEffect(() => panelRef.current?.scrollIntoView({ block: "nearest" }), []);

  return (
    <section className="panel tradeEntryPanel" ref={panelRef}>
      <div className="sectionHeader">
        <div>
          <h2>{isEditing ? "계좌 수정" : "계좌 등록"}</h2>
          <span>계좌명, 기관, 현금화 제한 조건을 저장합니다.</span>
        </div>
        <Button label="닫기" variant="secondary" onClick={onClose} />
      </div>
      <form className="accountForm" noValidate onSubmit={onSubmit}>
        <div className="accountFormGrid">
          <TextInput
            label="계좌명"
            status={errorStatus(errors.accountName)}
            htmlName="accountName"
            placeholder="계좌명"
            value={form.name}
            onChange={(value) => onFormChange({ ...form, name: value })}
          />
          <TextInput
            label="기관"
            htmlName="institution"
            placeholder="기관"
            value={form.institution}
            onChange={(value) => onFormChange({ ...form, institution: value })}
          />
        </div>
        <div className="accountCashEditor">
          <TextInput
            label="원화 현금"
            status={errorStatus(errors.cashKrw)}
            htmlName="cashKrw"
            inputMode="decimal"
            placeholder="0"
            value={form.cashKrw}
            onChange={(value) => onFormChange({ ...form, cashKrw: value })}
          />
          <TextInput
            label="달러 현금"
            status={errorStatus(errors.cashUsd)}
            htmlName="cashUsd"
            inputMode="decimal"
            placeholder="0"
            value={form.cashUsd}
            onChange={(value) => onFormChange({ ...form, cashUsd: value })}
          />
        </div>
        <div className="fieldGroup accountIconField">
          <span>계좌 아이콘</span>
          <div className="accountIconSelector" role="radiogroup" aria-label="계좌 아이콘">
            {accountIconOptions.map((option) => {
              const AccountIcon = option.Icon;
              const isSelected = form.iconKey === option.key;

              return (
                <label
                  className={isSelected ? "accountIconChoice selected" : "accountIconChoice"}
                  key={option.key}
                >
                  <input
                    type="radio"
                    name="accountIconKey"
                    value={option.key}
                    checked={isSelected}
                    onChange={() => onFormChange({ ...form, iconKey: option.key })}
                  />
                  <span className="accountIconPreview" aria-hidden="true">
                    <AccountIcon />
                  </span>
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
        </div>
        <div className="accountRestrictionEditor">
          <CheckboxInput
            label="현금화 제한"
            htmlName="accountLiquidityRestricted"
            value={form.liquidityRestricted}
            onChange={(checked) =>
                onFormChange({
                  ...form,
                  liquidityRestricted: checked,
                  liquidityUnlockDate: checked ? form.liquidityUnlockDate : ""
                })
              }
          />
          {form.liquidityRestricted && (
            <div className="accountRestrictionFields">
              <DateField
                label="해지 가능일"
                error={errors.accountUnlockDate}
                value={form.liquidityUnlockDate}
                onChange={(value) => onFormChange({ ...form, liquidityUnlockDate: value })}
              />
              <TextInput
                label="제한 사유"
                htmlName="liquidityRestrictionReason"
                placeholder="예: ISA, 연금"
                value={form.liquidityRestrictionReason}
                onChange={(value) => onFormChange({ ...form, liquidityRestrictionReason: value })}
              />
            </div>
          )}
        </div>
        <FormError message={errors.accountForm} />
        <Button
          type="submit"
          variant="primary"
          isDisabled={isSaving}
          icon={isEditing ? undefined : <Plus size={18} />}
          label={isSaving ? "저장 중" : isEditing ? "계좌 수정 저장" : "계좌 추가"}
        />
      </form>
    </section>
  );
}
