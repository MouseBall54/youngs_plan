import { FormEvent } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Archive, Pencil, Plus, Trash2 } from "lucide-react";
import type { FieldErrors } from "./assetFormState";
import { formatKrw, formatUsd } from "./format";
import { type AccountForm, accountIconOptionFor, accountIconOptions, type AccountCashSummary } from "./model";
import type { Account } from "./types";
import { DateField, errorStatus, FormError } from "./ui";

export function AccountsView({
  openAccounts,
  archivedAccounts,
  form,
  errors,
  isEditing,
  isSaving,
  accountAssetCounts,
  accountValueById,
  accountCashById,
  onFormChange,
  onReset,
  onSubmit,
  onEdit,
  onArchive,
  onDelete
}: {
  openAccounts: Account[];
  archivedAccounts: Account[];
  form: AccountForm;
  errors: FieldErrors;
  isEditing: boolean;
  isSaving: boolean;
  accountAssetCounts: Map<string, number>;
  accountValueById: Map<string, number>;
  accountCashById: Map<string, AccountCashSummary>;
  onFormChange: (form: AccountForm) => void;
  onReset: () => void;
  onSubmit: (event: FormEvent) => void;
  onEdit: (account: Account) => void;
  onArchive: (account: Account, archived: boolean) => void;
  onDelete: (account: Account) => void;
}) {
  const restrictedAccountCount = openAccounts.filter((account) => account.liquidityRestricted).length;

  return (
    <section className="accountsPage">
      <section className="accountsWorkspace">
        <section className="panel accountFormPanel">
          <div className="sectionHeader">
            <div>
              <h2>{isEditing ? "계좌 수정" : "계좌 등록"}</h2>
              <span>계좌명, 기관, 현금화 제한 조건을 저장합니다.</span>
            </div>
            {isEditing && (
              <Button label="신규 입력" variant="secondary" onClick={onReset} />
            )}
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

        <section className="panel accountListPanel">
          <div className="sectionHeader">
            <div>
              <h2>계좌 목록</h2>
              <span>{openAccounts.length.toLocaleString("ko-KR")}개 계좌 · 제한 {restrictedAccountCount.toLocaleString("ko-KR")}개</span>
            </div>
          </div>
          <div className="accountList accountCardGrid">
            {openAccounts.length === 0 ? (
              <span className="emptyText">등록된 계좌 없음</span>
            ) : (
              openAccounts.map((account) => {
                const accountAssetCount = accountAssetCounts.get(account.id) ?? 0;
                const accountValueKrw = accountValueById.get(account.id) ?? 0;
                const accountCash = accountCashById.get(account.id);
                const iconOption = accountIconOptionFor(account.iconKey);
                const AccountIcon = iconOption.Icon;

                return (
                  <article className={account.liquidityRestricted ? "accountItem accountCard restricted" : "accountItem accountCard"} key={account.id}>
                    <div className="accountCardTop">
                      <div className="accountIdentity">
                        <span className="accountIcon" aria-hidden="true">
                          <AccountIcon />
                        </span>
                        <div>
                          <strong>{account.name}</strong>
                          <span>{account.institution || "기관 미입력"}</span>
                        </div>
                      </div>
                      <div className="rowActions accountCardActions">
                        <IconButton
                          label={`${account.name} 수정`}
                          icon={<Pencil size={16} />}
                          variant="ghost"
                          onClick={() => onEdit(account)}
                        />
                        <IconButton
                          label={`${account.name} 보관`}
                          icon={<Archive size={16} />}
                          variant="ghost"
                          onClick={() => onArchive(account, true)}
                        />
                        <IconButton
                          label={`${account.name} 삭제`}
                          icon={<Trash2 size={16} />}
                          variant="ghost"
                          onClick={() => onDelete(account)}
                        />
                      </div>
                    </div>
                    <div className="accountCardStats">
                      <span>
                        <small>평가액</small>
                        <b>{formatKrw(accountValueKrw)}</b>
                      </span>
                      <span>
                        <small>연결 자산</small>
                        <b>{accountAssetCount.toLocaleString("ko-KR")}개</b>
                      </span>
                    </div>
                    <div className="accountCashStats">
                      <span>
                        <small>KRW 현금</small>
                        <b>{formatKrw(accountCash?.cashKrw ?? 0)}</b>
                      </span>
                      <span>
                        <small>USD 현금</small>
                        <b>{formatUsd(accountCash?.cashUsd ?? 0)}</b>
                      </span>
                    </div>
                    {account.liquidityRestricted && (
                      <div className="accountRestrictionStatus">
                        <span>현금화 제한</span>
                        <strong>{account.liquidityUnlockDate ? `${account.liquidityUnlockDate} 이후` : "해지일 미입력"}</strong>
                        {account.liquidityRestrictionReason && <small>{account.liquidityRestrictionReason}</small>}
                      </div>
                    )}
                  </article>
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
      </section>
    </section>
  );
}
