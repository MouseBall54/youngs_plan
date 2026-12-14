import { useMemo, useState } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Search } from "lucide-react";
import { SoldList, TransactionList } from "./AssetLists";
import { normalizeAssetName } from "./assetRows";
import { TransactionFlowCard } from "./CashFlowPanel";
import { CurrencyAmount } from "./CurrencyAmount";
import { buildRealizedCurrencyBreakdown, realizedAmounts } from "./currencySummary";
import { formatSignedKrw, gainClass } from "./format";
import { buildTransactionFlow } from "./insights";
import { OverseasTaxPanel } from "./OverseasTaxPanel";
import { isSale, soldRows } from "./stockTrades";
import type { Account, AssetTransaction, Summary } from "./types";

/** What was done and what it earned: every trade, by month, the sales, and the tax on them. */
export function TradesView({
  view,
  summary,
  transactions,
  accounts,
  showKrwForUsd,
  onEdit,
  onDelete
}: {
  view: string;
  summary: Summary;
  /** Of the picked types, up to the picked date. */
  transactions: AssetTransaction[];
  accounts: Account[];
  showKrwForUsd: boolean;
  onEdit: (transaction: AssetTransaction) => void;
  onDelete: (transaction: AssetTransaction) => void;
}) {
  if (view === "tax") return <OverseasTaxPanel summary={summary} />;
  if (view === "month") return <TransactionFlowCard flow={buildTransactionFlow(transactions)} />;
  if (view === "sold") return <SoldPanel transactions={transactions} accounts={accounts} showKrwForUsd={showKrwForUsd} />;
  return (
    <section className="panel">
      <h2 className="srOnly">거래 기록</h2>
      <TransactionList transactions={transactions} showKrwForUsd={showKrwForUsd} onEdit={onEdit} onDelete={onDelete} />
    </section>
  );
}

function SoldPanel({ transactions, accounts, showKrwForUsd }: { transactions: AssetTransaction[]; accounts: Account[]; showKrwForUsd: boolean }) {
  const [search, setSearch] = useState("");
  const [accountId, setAccountId] = useState("all");
  const sales = useMemo(() => {
    const keyword = normalizeAssetName(search);
    return transactions.filter(
      (item) =>
        isSale(item) &&
        (accountId === "all" || item.accountId === accountId) &&
        [item.assetName, item.ticker, item.accountName].some((text) => normalizeAssetName(text ?? "").includes(keyword))
    );
  }, [transactions, search, accountId]);
  const breakdown = buildRealizedCurrencyBreakdown(sales);
  const { amounts, exchangeGainKrw } = realizedAmounts(breakdown);
  const totalKrw = breakdown.totalGainKrw;

  return (
    <section className="panel">
      <h2 className="srOnly">실현손익</h2>
      {sales.length > 0 && (
        <div className="soldTotal">
          <span>실현손익 합계 · {sales.length}건</span>
          <b className={showKrwForUsd ? gainClass(totalKrw) : ""}>{showKrwForUsd ? formatSignedKrw(totalKrw) : <CurrencyAmount amounts={amounts} signed isExact />}</b>
          {!showKrwForUsd && exchangeGainKrw !== 0 && (
            <small>
              환율 손익 {formatSignedKrw(exchangeGainKrw)} 별도 · 모두 원화로 {formatSignedKrw(totalKrw)}
            </small>
          )}
        </div>
      )}
      <div className="assetToolbar">
        <TextInput
          label="매도 종목 검색"
          isLabelHidden
          htmlName="soldSearch"
          type="search"
          hasClear
          startIcon={<Search size={16} />}
          placeholder="종목, 계좌, 티커 검색"
          value={search}
          onChange={setSearch}
        />
        <Selector
          label="계좌 필터"
          isLabelHidden
          htmlName="soldAccountFilter"
          value={accountId}
          options={[{ value: "all", label: "전체 계좌" }, ...accounts.map((account) => ({ value: account.id, label: account.name }))]}
          onChange={setAccountId}
        />
      </div>
      <SoldList rows={soldRows(sales)} accountId={accountId === "all" ? undefined : accountId} showKrwForUsd={showKrwForUsd} />
    </section>
  );
}
