import { IconButton } from "@astryxdesign/core/IconButton";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { AssetTransaction, AssetValuation, TransactionType } from "./types";
import {
  assetLabels,
  formatDisplayDate,
  formatFxRate,
  formatKrw,
  formatPercent,
  formatQuantity,
  formatSignedKrw,
  formatSignedPercent,
  gainClass,
  marketLabels,
  nativeTransactionAmount,
  transactionLabel,
  transactionListPageSize
} from "./format";
import { assetDisplayValue, formatAssetPurchaseDates, formatBondMaturityMeta, formatNativeAmount, priceSourceLabel } from "./assetRows";

export function AssetList({
  assets,
  totalValueKrw,
  showKrwForUsd,
  onEdit,
  onDelete
}: {
  assets: AssetValuation[];
  totalValueKrw: number;
  showKrwForUsd: boolean;
  onEdit: (asset: AssetValuation) => void;
  onDelete: (asset: AssetValuation) => void;
}) {
  if (assets.length === 0) {
    return <span className="emptyText">등록된 자산 없음</span>;
  }

  return (
    <div className="assetList">
      {assets.map((asset) => {
        const display = assetDisplayValue(asset, showKrwForUsd);
        const lotCount = asset.lotCount ?? 1;
        const canModify = lotCount === 1;

        return (
          <details className="assetItem foldedRow" key={asset.id}>
            <summary>
              <span>
                <strong>{asset.name}</strong>
                <small>
                  {asset.accountName} · 비중 {formatPercent(totalValueKrw > 0 ? (asset.valueKrw / totalValueKrw) * 100 : 0)}
                  {asset.lastPriceError && <em className="errorText"> · 시세 오류</em>}
                </small>
              </span>
              <span>
                <b>{display.value}</b>
                <small className={gainClass(display.gainValue)}>
                  {display.gain} · {formatSignedPercent(display.gainRate)}
                </small>
              </span>
            </summary>
            <dl className="foldedRowDetails">
              <div>
                <dt>분류</dt>
                <dd>
                  {assetLabels[asset.type]} · {marketLabels[asset.market]}
                  {asset.ticker ? ` · ${asset.ticker}` : ""}
                </dd>
              </div>
              {asset.quantity !== null && (
                <div>
                  <dt>수량</dt>
                  <dd>
                    {formatQuantity(asset.quantity)}주{lotCount > 1 ? ` · 매수 ${lotCount}건` : ""}
                  </dd>
                </div>
              )}
              {asset.averageCost !== null && (
                <div>
                  <dt>평균단가</dt>
                  <dd>{formatNativeAmount(asset.averageCost, asset.currency)}</dd>
                </div>
              )}
              {asset.currency !== "KRW" && (
                <div>
                  <dt>환율</dt>
                  <dd>
                    매수 {formatFxRate(asset.purchaseFxRateToKrw)} · 현재 {formatFxRate(asset.fxRateToKrw)}
                  </dd>
                </div>
              )}
              <div>
                <dt>매수일</dt>
                <dd>{formatAssetPurchaseDates(asset)}</dd>
              </div>
              {!asset.isLiquidByDate && (
                <div>
                  <dt>현금화 가능</dt>
                  <dd className="accountRestrictionBadge">
                    {formatDisplayDate(asset.effectiveLiquidFrom)}부터{asset.liquidityBlockReason === "account" ? " · 계좌 제한" : ""}
                  </dd>
                </div>
              )}
              {asset.type === "bond" && asset.maturityDate && (
                <div>
                  <dt>만기</dt>
                  <dd>{formatBondMaturityMeta(asset)}</dd>
                </div>
              )}
              <div>
                <dt>시세</dt>
                <dd>
                  {priceSourceLabel(asset.priceSource)}
                  {asset.lastPriceError && <span className="errorText"> · {asset.lastPriceError}</span>}
                </dd>
              </div>
            </dl>
            <div className="foldedRowActions">
              <Button label={`${asset.name} 수정`} variant="secondary" icon={<Pencil size={16} />} onClick={() => onEdit(asset)}>
                수정
              </Button>
              {canModify ? (
                <Button label={`${asset.name} 삭제`} variant="secondary" icon={<Trash2 size={16} />} onClick={() => onDelete(asset)}>
                  삭제
                </Button>
              ) : (
                <small>여러 번 나눠 산 자산은 아래 거래 히스토리에서 건별로 지웁니다.</small>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

export function TransactionList({
  transactions,
  onEdit,
  onDelete
}: {
  transactions: AssetTransaction[];
  onEdit: (transaction: AssetTransaction) => void;
  onDelete: (transaction: AssetTransaction) => void;
}) {
  const [transactionFilter, setTransactionFilter] = useState<"all" | TransactionType>("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [visibleTransactionCount, setVisibleTransactionCount] = useState(transactionListPageSize);

  useEffect(() => {
    setVisibleTransactionCount(transactionListPageSize);
  }, [accountFilter, transactionFilter, transactions]);

  if (transactions.length === 0) {
    return <span className="emptyText">거래 이력이 없습니다.</span>;
  }

  const accountOptions = Array.from(
    transactions.reduce<Map<string, string>>((acc, transaction) => {
      acc.set(transaction.accountId, transaction.accountName);
      return acc;
    }, new Map())
  )
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko-KR"));
  const accountFilteredTransactions =
    accountFilter === "all" ? transactions : transactions.filter((transaction) => transaction.accountId === accountFilter);

  const counts = accountFilteredTransactions.reduce(
    (acc, transaction) => {
      acc[transaction.transactionType] = (acc[transaction.transactionType] ?? 0) + 1;
      return acc;
    },
    {} as Record<TransactionType, number>
  );
  const allFilterOptions: Array<{ key: "all" | TransactionType; label: string; count: number }> = [
    { key: "all", label: "전체", count: accountFilteredTransactions.length },
    { key: "buy", label: "매수", count: counts.buy ?? 0 },
    { key: "sell", label: "매도", count: counts.sell ?? 0 },
    { key: "dividend", label: "배당", count: counts.dividend ?? 0 },
    { key: "deposit", label: "입출금", count: counts.deposit ?? 0 }
  ];
  const filterOptions = allFilterOptions.filter(
    (option) => option.key !== "deposit" || option.count > 0 || transactionFilter === "deposit"
  );
  const filteredTransactions =
    transactionFilter === "all"
      ? accountFilteredTransactions
      : accountFilteredTransactions.filter((transaction) => transaction.transactionType === transactionFilter);
  const visibleTransactions = filteredTransactions.slice(0, visibleTransactionCount);
  const remainingTransactionCount = filteredTransactions.length - visibleTransactions.length;

  return (
    <>
      <div className="transactionFilters">
        <div className="transactionSummary" role="group" aria-label="거래 유형 필터">
          {filterOptions.map((option) => (
            <ToggleButton
              key={option.key}
              label={`${option.label} ${option.count.toLocaleString("ko-KR")}건`}
              isPressed={transactionFilter === option.key}
              onPressedChange={() => setTransactionFilter(option.key)}
            />
          ))}
        </div>
        <Selector
          label="계좌"
          htmlName="transactionAccountFilter"
          value={accountFilter}
          options={[{ value: "all", label: "전체 계좌" }, ...accountOptions.map((account) => ({ value: account.id, label: account.name }))]}
          onChange={setAccountFilter}
        />
      </div>
      <div className="transactionList">
        {filteredTransactions.length === 0 && <span className="emptyText">선택한 조건의 거래가 없습니다.</span>}
        {visibleTransactions.map((transaction) => {
          const amountKrw = nativeTransactionAmount(transaction) * transaction.fxRateToKrw;
          const displayAmount = transaction.transactionType === "deposit" ? formatSignedKrw(amountKrw) : formatKrw(amountKrw);
          const assetName = transaction.assetName ?? (transaction.transactionType === "deposit" ? "현금" : "자산");
          const isZeroTrade = isZeroQuantityTrade(transaction);
          return (
            <article className={isZeroTrade ? "transactionItem warning" : "transactionItem"} key={transaction.id}>
              <div>
                <strong>
                  {transactionLabel(transaction)} · {assetName}
                  {isZeroTrade && <em className="transactionWarningBadge">0주 거래 · 삭제 필요</em>}
                </strong>
                <span>
                  {transaction.transactionDate} · {transaction.accountName}
                  {transaction.quantity !== null ? ` · ${transaction.quantity.toLocaleString("ko-KR")}주` : ""}
                </span>
              </div>
              <div className="transactionAmount">
                <b>{displayAmount}</b>
                {transaction.realizedGainKrw !== 0 && (
                  <small className={gainClass(transaction.realizedGainKrw)}>
                    {transaction.transactionType === "buy" ? "환차익" : "실현손익"} {formatSignedKrw(transaction.realizedGainKrw)}
                  </small>
                )}
              </div>
              <div className="rowActions">
                {transaction.transactionType !== "maturity" && transaction.transactionType !== "deposit" && (
                  <IconButton label="거래 수정" icon={<Pencil size={15} />} variant="ghost" onClick={() => onEdit(transaction)} />
                )}
                <IconButton label="거래 삭제" icon={<Trash2 size={15} />} variant="ghost" onClick={() => onDelete(transaction)} />
              </div>
            </article>
          );
        })}
        {remainingTransactionCount > 0 && (
          <Button
            label={`더 보기 ${Math.min(transactionListPageSize, remainingTransactionCount).toLocaleString("ko-KR")}건 · 남은 거래 ${remainingTransactionCount.toLocaleString("ko-KR")}건`}
            variant="secondary"
            onClick={() => setVisibleTransactionCount((count) => count + transactionListPageSize)}
          />
        )}
      </div>
    </>
  );
}

export function isZeroQuantityTrade(transaction: AssetTransaction) {
  return (transaction.transactionType === "buy" || transaction.transactionType === "sell") && transaction.quantity === 0;
}
