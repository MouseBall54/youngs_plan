import { IconButton } from "@astryxdesign/core/IconButton";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useEffect, useState } from "react";
import { Pencil, Search, Trash2 } from "lucide-react";
import type { AssetTransaction, AssetValuation, TransactionType } from "./types";
import type { TransactionMode } from "./model";
import {
  assetLabels,
  formatDisplayDate,
  formatFxRate,
  formatKrw,
  formatPercent,
  formatQuantity,
  formatSignedKrw,
  formatSignedPercent,
  formatSignedUsd,
  formatUsd,
  gainClass,
  isFixedType,
  isZeroQuantityTrade,
  marketLabels,
  nativeTransactionAmount,
  transactionLabel,
  transactionListPageSize
} from "./format";
import { realizedGainDetailRows } from "./metricDetailGroups";
import { fetchStockPrices } from "./api";
import { ChartButton, type StockPick, StockButton, TradeRows } from "./StockChart";
import { DetailViewControl, useDetailView } from "./ui";
import type { SoldRow } from "./stockTrades";
import { assetDisplayValue, assetTickers, type CompanyRow, formatAssetPurchaseDates, formatBondMaturityMeta, formatNativeAmount, priceSourceLabel } from "./assetRows";

type AssetRowActions = {
  totalValueKrw: number;
  showKrwForUsd: boolean;
  onTrade: (mode: TransactionMode, asset: AssetValuation) => void;
  onEdit: (asset: AssetValuation) => void;
  onDelete: (asset: AssetValuation) => void;
};

export function AssetList({ assets, ...actions }: { assets: CompanyRow[] } & AssetRowActions) {
  if (assets.length === 0) {
    return <span className="emptyText">등록된 자산 없음</span>;
  }

  return (
    <div className="assetList">
      {assets.map((asset) =>
        asset.positions.length > 1 ? (
          <CompanyItem key={asset.id} row={asset} {...actions} />
        ) : (
          <PositionItem key={asset.id} asset={asset.positions[0]} hasChart {...actions} />
        )
      )}
    </div>
  );
}

/** A stock held in several accounts, with the position in each of them inside. */
function CompanyItem({ row, ...actions }: { row: CompanyRow } & AssetRowActions) {
  const accountCount = new Set(row.positions.map((position) => position.accountId)).size;

  return (
    <details className="assetItem foldedRow">
      <AssetSummary asset={row} tickers={assetTickers(row.positions)} place={accountCount > 1 ? `계좌 ${accountCount}개` : row.accountName} {...actions} />
      <div className="companyPositions">
        {row.positions.map((position) => (
          <PositionItem key={position.id} asset={position} isPart {...actions} />
        ))}
      </div>
    </details>
  );
}

/** A name on a row that opens on tap, with its own button for the price chart. */
export function FoldedName(pick: StockPick) {
  return (
    <span className="foldedName">
      <strong>{pick.name}</strong>
      <ChartButton {...pick} />
    </span>
  );
}

function AssetSummary({ asset, title = asset.name, place, tickers = [], accountId, totalValueKrw, showKrwForUsd }: { asset: AssetValuation; title?: string; place: string; tickers?: string[]; accountId?: string } & AssetRowActions) {
  const display = assetDisplayValue(asset, showKrwForUsd);
  // Share classes of one company have different prices, so their average means nothing.
  const hasShares = asset.quantity !== null && asset.averageCost !== null && !isFixedType(asset.type) && tickers.length < 2;
  return (
    <summary>
      <span>
        <FoldedName name={title} tickers={tickers} accountId={accountId} />
        <small>
          {hasShares && `${formatQuantity(asset.quantity!)}주 · `}
          {place} · 비중 {formatPercent(totalValueKrw > 0 ? (asset.valueKrw / totalValueKrw) * 100 : 0)}
          {asset.lastPriceError && <em className="errorText"> · 시세 오류</em>}
        </small>
        {hasShares && (
          <small className="shareFigures">
            평균 {formatNativeAmount(asset.averageCost!, asset.currency)}
            {asset.currentValue !== null && ` · 시세 ${formatNativeAmount(asset.currentValue, asset.currency)}`}
          </small>
        )}
      </span>
      <span>
        <b>{display.value}</b>
        <small className={gainClass(display.gainValue)}>
          {display.gain} · {formatSignedPercent(display.gainRate)}
        </small>
      </span>
    </summary>
  );
}

function PositionItem({ asset, hasChart = false, isPart = false, ...actions }: { asset: AssetValuation; hasChart?: boolean; isPart?: boolean } & AssetRowActions) {
  const { onTrade, onEdit, onDelete } = actions;
  const lotCount = asset.lotCount ?? 1;
  const canModify = lotCount === 1;

  return (
    <details className="assetItem foldedRow">
      <AssetSummary asset={asset} tickers={hasChart ? assetTickers([asset]) : []} accountId={asset.accountId} title={isPart ? asset.accountName : asset.name} place={isPart ? asset.ticker ?? asset.name : asset.accountName} {...actions} />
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
                {formatQuantity(asset.quantity)}{isFixedType(asset.type) ? "건" : "주"}{lotCount > 1 ? ` · 매수 ${lotCount}건` : ""}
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
          {tradeModes(asset).map(([mode, label]) => (
            <Button key={mode} label={`${asset.name} ${label}`} variant="secondary" onClick={() => onTrade(mode, asset)}>
              {label}
            </Button>
          ))}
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
}

/** Sold assets, one line each, or with every sale written out. */
export function SoldList({ rows, accountId, showKrwForUsd }: { rows: SoldRow[]; accountId?: string; showKrwForUsd: boolean }) {
  const [detailView, setDetailView] = useDetailView();
  if (rows.length === 0) return <span className="emptyText">조건에 맞는 매도 기록이 없습니다.</span>;
  return (
    <>
      <DetailViewControl value={detailView} onChange={setDetailView} />
      <div className="assetList">
        {rows.map((row) => (
          <SoldItem key={`${row.key}:${detailView}`} row={row} accountId={accountId} isDetailed={detailView === "detail"} showKrwForUsd={showKrwForUsd} />
        ))}
      </div>
    </>
  );
}

function SoldItem({ row, accountId, isDetailed, showKrwForUsd }: { row: SoldRow; accountId?: string; isDetailed: boolean; showKrwForUsd: boolean }) {
  const [isOpen, setIsOpen] = useState(isDetailed);
  const [latestPrice, setLatestPrice] = useState<number | null>(null);
  const isDollar = row.currency === "USD" && !showKrwForUsd;
  const gain = isDollar ? row.gainNative : row.gainKrw;
  const accountNames = [...new Set(row.sales.map((sale) => sale.accountName))];

  useEffect(() => {
    if (!isOpen || !row.ticker) return;
    let isCurrent = true;
    // Without prices only the move after the sale is missing; the chart itself reports the error.
    fetchStockPrices(row.ticker)
      .then((prices) => isCurrent && setLatestPrice(prices.at(-1)?.price ?? null))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [isOpen, row.ticker]);

  return (
    <details className="assetItem foldedRow" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <FoldedName name={row.name} tickers={row.ticker ? [row.ticker] : []} accountId={accountId} />
          <small>
            {formatDisplayDate(row.sales[0].transactionDate)} · {row.sales.length > 1 ? `${row.sales.length}건 · ` : ""}
            {accountNames.length > 1 ? `계좌 ${accountNames.length}개` : accountNames[0]}
          </small>
        </span>
        <span>
          <b className={gainClass(gain)}>{isDollar ? formatSignedUsd(gain) : formatSignedKrw(gain)}</b>
          <small className={gainClass(gain)}>{formatSignedPercent(isDollar ? row.gainRateNative : row.gainRateKrw)}</small>
        </span>
      </summary>
      {isOpen && (
        <div className="stockTrades">
          <TradeRows trades={row.sales} latestPrice={latestPrice} />
        </div>
      )}
    </details>
  );
}

function tradeModes(asset: AssetValuation): Array<[TransactionMode, string]> {
  if (asset.type === "cash") return [];
  if (asset.type === "real_estate") return [["sell", "매도"]];
  if (asset.type === "savings") return [["buy", "추가 납입"], ["sell", "해지"], ["dividend", "이자"]];
  return [
    ["buy", "추가 매수"],
    ["sell", "매도"],
    ["dividend", asset.type === "bond" ? "이자" : "배당"]
  ];
}

export function TransactionList({
  transactions,
  showKrwForUsd,
  onEdit,
  onDelete
}: {
  transactions: AssetTransaction[];
  showKrwForUsd: boolean;
  onEdit: (transaction: AssetTransaction) => void;
  onDelete: (transaction: AssetTransaction) => void;
}) {
  const [transactionFilter, setTransactionFilter] = useState<"all" | TransactionType>("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [visibleTransactionCount, setVisibleTransactionCount] = useState(transactionListPageSize);

  useEffect(() => {
    setVisibleTransactionCount(transactionListPageSize);
  }, [accountFilter, transactionFilter, search, transactions]);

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
  const keyword = search.trim().toLocaleLowerCase("ko-KR");
  const accountFilteredTransactions = transactions.filter(
    (transaction) =>
      (accountFilter === "all" || transaction.accountId === accountFilter) &&
      [transaction.assetName, transaction.ticker, transaction.notes].some((text) => (text ?? "").toLocaleLowerCase("ko-KR").includes(keyword))
  );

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
      <TextInput
        label="거래 검색"
        isLabelHidden
        htmlName="transactionSearch"
        type="search"
        hasClear
        startIcon={<Search size={16} />}
        placeholder="종목명, 티커, 메모 검색"
        value={search}
        onChange={setSearch}
      />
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
          const isDollar = transaction.currency === "USD" && !showKrwForUsd;
          const amount = nativeTransactionAmount(transaction);
          const amountKrw = amount * transaction.fxRateToKrw;
          const isSigned = transaction.transactionType === "deposit";
          const displayAmount = isDollar
            ? (isSigned ? formatSignedUsd : formatUsd)(amount)
            : (isSigned ? formatSignedKrw : formatKrw)(amountKrw);
          const assetName = transaction.assetName ?? (transaction.transactionType === "deposit" ? "현금" : "자산");
          const isZeroTrade = isZeroQuantityTrade(transaction);
          return (
            <article className={isZeroTrade ? "transactionItem warning" : "transactionItem"} key={transaction.id}>
              <div>
                <StockButton className="stockName" name={assetName} tickers={transaction.ticker ? [transaction.ticker.toUpperCase()] : []}>
                  <strong>
                    {transactionLabel(transaction)} · {assetName}
                    {isZeroTrade && <em className="transactionWarningBadge">0주 거래 · 삭제 필요</em>}
                  </strong>
                </StockButton>
                <span>
                  {transaction.transactionDate} · {transactionFacts(transaction)}
                </span>
              </div>
              <div className="transactionAmount">
                <b>{displayAmount}</b>
                <TransactionGain transaction={transaction} isDollar={isDollar} />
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

/** "account · 10주 × price · fee" under a trade's name. */
export function transactionFacts({ accountName, quantity, assetType, price, fee, currency }: AssetTransaction) {
  const count = quantity === null ? "" : `${quantity.toLocaleString("ko-KR")}${assetType && isFixedType(assetType) ? "건" : "주"}`;
  const each = quantity !== null && price !== null ? ` × ${formatNativeAmount(price, currency)}` : "";
  return [accountName, count + each, fee > 0 && `수수료·세금 ${formatNativeAmount(fee, currency)}`].filter(Boolean).join(" · ");
}

export function TransactionGain({ transaction, isDollar }: { transaction: AssetTransaction; isDollar: boolean }) {
  // Dollars spent on a buy gain only won, so those stay in won.
  const dollarGain = isDollar ? realizedGainDetailRows([transaction]).find((row) => !row.isCashExchange) : undefined;
  if (dollarGain) {
    return (
      <>
        <small className={gainClass(dollarGain.gainNative)}>실현손익 {formatSignedUsd(dollarGain.gainNative)}</small>
        <small className={gainClass(dollarGain.exchangeGainKrw)}>환율 손익 {formatSignedKrw(dollarGain.exchangeGainKrw)}</small>
      </>
    );
  }
  if (transaction.realizedGainKrw === 0) return null;
  return (
    <small className={gainClass(transaction.realizedGainKrw)}>
      {gainLabel(transaction)} {formatSignedKrw(transaction.realizedGainKrw)}
    </small>
  );
}

function gainLabel(transaction: AssetTransaction) {
  if (transaction.transactionType === "deposit") return "환차익";
  if (transaction.transactionType !== "buy") return "실현손익";
  return transaction.fee > 0 ? "환차익·수수료" : "환차익";
}
