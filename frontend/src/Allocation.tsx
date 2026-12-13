import { ReactNode, useState } from "react";
import { CurrencyAmount } from "./CurrencyAmount";
import { StockButton } from "./StockChart";
import { assetAmounts, breakdownAmounts, buildOverviewCurrencyBreakdown } from "./currencySummary";
import type { AssetType, AssetValuation, BreakdownItem } from "./types";
import {
  allocationColors,
  compactKrw,
  compactSignedKrw,
  formatKrw,
  formatPercent,
  formatSignedKrw,
  formatSignedPercent,
  formatUsd,
  gainClass,
  typeColors
} from "./format";
import type { OverviewCurrencyBreakdown, RealizedGainCurrencyView } from "./model";
import { type AssetDetailItem, assetDetailItems, roundNumber } from "./assetRows";

function AllocationPie({
  items,
  labels = {},
  activeCategory,
  activeDetails,
  activeCategoryLabel,
  onToggle
}: {
  items: BreakdownItem[];
  labels?: Record<string, string>;
  activeCategory: string | null;
  activeDetails: AssetDetailItem[];
  activeCategoryLabel: string | null;
  onToggle: (category: string) => void;
}) {
  const visibleItems = items.filter((item) => item.valueKrw > 0);
  const total = visibleItems.reduce((sum, item) => sum + item.valueKrw, 0);
  let offset = 25;

  if (visibleItems.length === 0 || total <= 0) {
    return <span className="emptyText">등록된 자산 없음</span>;
  }

  return (
    <div className="pieBlock">
      <svg viewBox="0 0 120 120" className="pieChart" role="img" aria-label="자산 점유율 파이차트">
        <circle className="pieBase" cx="60" cy="60" r="42" />
        {visibleItems.map((item) => {
          const length = (item.valueKrw / total) * 263.89;
          const color = typeColors[item.key as AssetType];
          const circle = (
            <circle
              className={activeCategory === item.key ? "pieSlice active" : "pieSlice"}
              key={item.key}
              cx="60"
              cy="60"
              r="42"
              stroke={color}
              strokeDasharray={`${length} ${263.89 - length}`}
              strokeDashoffset={offset}
              onClick={() => onToggle(item.key)}
            />
          );
          offset -= length;
          return circle;
        })}
        <text x="60" y="57" textAnchor="middle">
          전체
        </text>
        <text x="60" y="73" textAnchor="middle">
          {compactKrw(total)}
        </text>
      </svg>
      {activeCategory && <AllocationSubPie details={activeDetails} categoryLabel={activeCategoryLabel ?? "선택 분류"} />}
    </div>
  );
}

export function AllocationAnalysis({
  items,
  assets,
  labels = {},
  currencyView
}: {
  items: BreakdownItem[];
  assets: AssetValuation[];
  labels?: Record<string, string>;
  currencyView: RealizedGainCurrencyView;
}) {
  const [activeBreakdownCategory, setActiveBreakdownCategory] = useState<string | null>(null);
  const visibleItems = items.filter((item) => item.valueKrw > 0);
  const activeItem = visibleItems.find((item) => item.key === activeBreakdownCategory) ?? null;
  const activeDetails = activeItem ? categoryAssetDetails(assets, activeItem.key, activeItem.valueKrw) : [];
  const activeCategoryLabel = activeItem ? labels[activeItem.key] ?? activeItem.label : null;
  const toggleBreakdownCategory = (category: string) =>
    setActiveBreakdownCategory((current) => (current === category ? null : category));

  if (items.length === 0) {
    return <span className="emptyText">등록된 자산 없음</span>;
  }

  return (
    <div className="allocationAnalysis">
      <AllocationPie
        items={visibleItems}
        labels={labels}
        activeCategory={activeBreakdownCategory}
        activeDetails={activeDetails}
        activeCategoryLabel={activeCategoryLabel}
        onToggle={toggleBreakdownCategory}
      />
      <div className="allocationBreakdownList">
        <AllocationListHeader labels={["분류", "평가액", "비중"]} />
        {visibleItems.map((item) => {
          const color = typeColors[item.key as AssetType];
          const isActive = activeBreakdownCategory === item.key;
          const groupAssets = categoryAssetsForBreakdown(assets, item.key);
          const details = isActive ? activeDetails : [];

          return (
            <div className={isActive ? "allocationBreakdownItem active" : "allocationBreakdownItem"} key={item.key}>
              <button
                type="button"
                aria-expanded={isActive}
                onClick={() => toggleBreakdownCategory(item.key)}
              >
                <span className="allocationName">
                  <i style={{ background: color }} />
                  <strong>{labels[item.key] ?? item.label}</strong>
                </span>
                <span className="allocationAmount">{currencyView === "native" ? <CurrencyAmount amounts={assetAmounts(groupAssets, "value")} /> : formatKrw(item.valueKrw)}</span>
                <b>{formatPercent(item.share)}</b>
                <span className="allocationBar" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, item.share)}%`, background: color }} />
                </span>
              </button>
              {isActive && (
                <AllocationDetailList
                  details={details}
                  groupShareLabel="분류 내"
                  variant="compact"
                  currencyView={currencyView}
                  amountFormatter={compactKrw}
                  signedAmountFormatter={compactSignedKrw}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AllocationListHeader({ labels }: { labels: [string, string, string] }) {
  return (
    <div className="allocationListHeader" aria-hidden="true">
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  );
}

function AllocationDetailList({
  details,
  groupShareLabel,
  variant = "full",
  currencyView = "krw",
  amountFormatter = formatKrw,
  signedAmountFormatter = formatSignedKrw
}: {
  details: AssetDetailItem[];
  groupShareLabel: string;
  variant?: "full" | "compact";
  currencyView?: RealizedGainCurrencyView;
  amountFormatter?: (value: number) => ReactNode;
  signedAmountFormatter?: (value: number) => ReactNode;
}) {
  if (details.length === 0) {
    return <span className="allocationDetailEmpty">세부 자산 없음</span>;
  }

  return (
    <div className="allocationDetails">
      {details.map((detail) => {
        const isNative = currencyView === "native";
        const amount = (figure: "cost" | "value") =>
          isNative ? <CurrencyAmount amounts={breakdownAmounts(detail.currencyBreakdown, figure)} /> : amountFormatter(detail[`${figure}Krw`]);
        const gainDisplay = isNative ? <CurrencyAmount amounts={breakdownAmounts(detail.currencyBreakdown, "gain")} signed /> : signedAmountFormatter(detail.gainKrw);
        const gainTextClass = isNative ? "gain" : gainClass(detail.gainKrw);
        const rateDisplay = isNative ? (
          <b>
            <CurrencyRates breakdown={detail.currencyBreakdown} />
          </b>
        ) : (
          <b className={gainClass(detail.gainKrw)}>{formatPercent(detail.gainRate)}</b>
        );
        const rowContent =
          variant === "compact" ? (
            <>
              <span className="allocationDetailMain">
                <strong>{detail.name}</strong>
                <span className={gainTextClass}>{gainDisplay}</span>
              </span>
              <span className="allocationDetailStats compact">
                <span className="allocationValueStat">
                  <em>평가금</em>
                  <b>{amount("value")}</b>
                </span>
                <span>
                  <em>수익률</em>
                  {rateDisplay}
                </span>
              </span>
            </>
          ) : (
            <>
              <span className="allocationDetailMain">
                <strong>{detail.name}</strong>
                <span>
                  {groupShareLabel} {formatPercent(detail.groupShare)} · 전체 {formatPercent(detail.totalShare)}
                </span>
              </span>
              <span className="allocationDetailStats">
                <span>
                  <em>원금</em>
                  <b>{amount("cost")}</b>
                </span>
                <span>
                  <em>평가</em>
                  <b>{amount("value")}</b>
                </span>
                <span>
                  <em>손익</em>
                  <b className={gainTextClass}>{gainDisplay}</b>
                </span>
                <span>
                  <em>수익률</em>
                  {rateDisplay}
                </span>
              </span>
            </>
          );

        return (
          <StockButton
            className="allocationDetailRow"
            key={detail.key}
            name={detail.name}
            tickers={detail.tickers}
            accountId={detail.accounts.length === 1 ? detail.accounts[0].id : undefined}
          >
            {rowContent}
          </StockButton>
        );
      })}
    </div>
  );
}

function AllocationSubPie({ details, categoryLabel }: { details: AssetDetailItem[]; categoryLabel: string }) {
  const slices = allocationSubPieSlices(details);
  const total = slices.reduce((sum, slice) => sum + slice.valueKrw, 0);
  const circumference = 201.06;
  let offset = 25;

  return (
    <div className="allocationSubChart">
      <div className="allocationSubHeader">
        <strong>{categoryLabel} 구성</strong>
        <span>분류 내 비중</span>
      </div>
      {slices.length === 0 || total <= 0 ? (
        <span className="allocationDetailEmpty">세부 자산 없음</span>
      ) : (
        <div className="allocationSubBody">
          <svg viewBox="0 0 96 96" className="subPieChart" role="img" aria-label={`${categoryLabel} 종목 구성 파이차트`}>
            <circle className="pieBase" cx="48" cy="48" r="32" />
            {slices.map((slice) => {
              const length = (slice.valueKrw / total) * circumference;
              const circle = (
                <circle
                  className="subPieSlice"
                  key={slice.key}
                  cx="48"
                  cy="48"
                  r="32"
                  stroke={slice.color}
                  strokeDasharray={`${length} ${circumference - length}`}
                  strokeDashoffset={offset}
                />
              );
              offset -= length;
              return circle;
            })}
            <text x="48" y="45" textAnchor="middle">
              구성
            </text>
            <text x="48" y="59" textAnchor="middle">
              {slices.length}개
            </text>
          </svg>
          <div className="allocationSubLegend">
            {slices.map((slice) => (
              <div key={slice.key}>
                <span>
                  <i style={{ background: slice.color }} />
                  <strong>{slice.label}</strong>
                </span>
                <b>{formatPercent(slice.share)}</b>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function allocationSubPieSlices(details: AssetDetailItem[]) {
  const visibleDetails = details.filter((detail) => detail.valueKrw > 0);
  const totalValueKrw = visibleDetails.reduce((sum, detail) => sum + detail.valueKrw, 0);
  if (totalValueKrw <= 0) return [];

  const topDetails = visibleDetails.slice(0, 4);
  const otherDetails = visibleDetails.slice(4);
  const rows = topDetails.map((detail, index) => ({
    key: detail.key,
    label: detail.name,
    valueKrw: detail.valueKrw,
    share: roundNumber((detail.valueKrw / totalValueKrw) * 100, 1),
    color: allocationColors[index % allocationColors.length]
  }));
  const otherValueKrw = otherDetails.reduce((sum, detail) => sum + detail.valueKrw, 0);

  if (otherValueKrw > 0) {
    rows.push({
      key: "other",
      label: "기타",
      valueKrw: otherValueKrw,
      share: roundNumber((otherValueKrw / totalValueKrw) * 100, 1),
      color: allocationColors[rows.length % allocationColors.length]
    });
  }

  return rows;
}

function categoryAssetDetails(assets: AssetValuation[], category: string, categoryValueKrw: number) {
  const totalValueKrw = assets.reduce((sum, asset) => sum + Math.max(0, asset.valueKrw), 0);
  return assetDetailItems(
    categoryAssetsForBreakdown(assets, category),
    categoryValueKrw,
    totalValueKrw
  );
}

function accountAssetDetails(assets: AssetValuation[], accountId: string) {
  const accountAssets = accountAssetsForBreakdown(assets, accountId);
  const accountValueKrw = accountAssets.reduce((sum, asset) => sum + asset.valueKrw, 0);
  const totalValueKrw = assets.reduce((sum, asset) => sum + Math.max(0, asset.valueKrw), 0);
  return assetDetailItems(accountAssets, accountValueKrw, totalValueKrw);
}

function categoryAssetsForBreakdown(assets: AssetValuation[], category: string) {
  return assets.filter((asset) => asset.type === category && asset.valueKrw > 0);
}

function accountAssetsForBreakdown(assets: AssetValuation[], accountId: string) {
  return assets.filter((asset) => (asset.accountId === accountId || asset.accountName === accountId) && asset.valueKrw > 0);
}

/** Won and dollar returns differ by the exchange rate, so each amount gets the return of its own currency. */
function CurrencyRates({ breakdown }: { breakdown: OverviewCurrencyBreakdown }) {
  const { usd, krw } = breakdownAmounts(breakdown, "gain");
  const rates = [
    ...(usd === undefined ? [] : [{ symbol: "$", gain: usd, rate: breakdown.usd.gainRateNative }]),
    ...(krw === undefined ? [] : [{ symbol: "₩", gain: krw, rate: breakdown.krw.gainRate }])
  ];
  return (
    <span className="currencyRates">
      {rates.map(({ symbol, gain, rate }) => (
        <span className={gainClass(gain)} key={symbol}>
          {rates.length > 1 && <small>{symbol} </small>}
          {formatSignedPercent(rate)}
        </span>
      ))}
    </span>
  );
}

export function AccountBreakdownList({
  items,
  assets,
  currencyView
}: {
  items: BreakdownItem[];
  assets: AssetValuation[];
  currencyView: RealizedGainCurrencyView;
}) {
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);

  if (items.length === 0) {
    return <span className="emptyText">등록된 자산 없음</span>;
  }

  return (
    <div className="allocationBreakdownList">
      <AllocationListHeader labels={["계좌", "평가액", "수익률"]} />
      {items.map((item, index) => {
        const color = allocationColors[index % allocationColors.length];
        const groupAssets = accountAssetsForBreakdown(assets, item.key);
        const details = accountAssetDetails(assets, item.key);
        const isActive = activeAccountId === item.key;

        return (
          <div className={isActive ? "allocationBreakdownItem active" : "allocationBreakdownItem"} key={item.key}>
            <button type="button" aria-expanded={isActive} onClick={() => setActiveAccountId((current) => (current === item.key ? null : item.key))}>
              <span className="allocationName">
                <i style={{ background: color }} />
                <strong>{item.label}</strong>
              </span>
              <span className="allocationAmount">{currencyView === "native" ? <CurrencyAmount amounts={assetAmounts(groupAssets, "value")} /> : formatKrw(item.valueKrw)}</span>
              {currencyView === "native" ? (
                <b>
                  <CurrencyRates breakdown={buildOverviewCurrencyBreakdown(groupAssets)} />
                </b>
              ) : (
                <b className={gainClass(item.gainKrw)}>{formatSignedPercent(item.gainRate)}</b>
              )}
              <span className="allocationBar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, item.share)}%`, background: color }} />
              </span>
            </button>
            {isActive && (
              <AllocationDetailList
                details={details}
                groupShareLabel="계좌 내"
                currencyView={currencyView}
                amountFormatter={compactKrw}
                signedAmountFormatter={compactSignedKrw}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CurrencyComposition({ breakdown }: { breakdown: OverviewCurrencyBreakdown }) {
  const krwValueKrw = breakdown.krw.valueKrw;
  const usdValueKrw = breakdown.usd.valueKrw;
  const totalValueKrw = krwValueKrw + usdValueKrw;
  const krwRatio = totalValueKrw > 0 ? roundNumber((krwValueKrw / totalValueKrw) * 100, 1) : 0;
  const usdRatio = totalValueKrw > 0 ? roundNumber(100 - krwRatio, 1) : 0;
  const krwWidth = totalValueKrw > 0 ? (krwValueKrw / totalValueKrw) * 100 : 0;
  const usdWidth = totalValueKrw > 0 ? (usdValueKrw / totalValueKrw) * 100 : 0;

  return (
    <div className="heroCurrencyComposition" aria-label="통화별 원화 환산 자산 비율">
      <div className="currencySplitBar" role="img" aria-label={`원화 ${formatPercent(krwRatio)}, 달러 ${formatPercent(usdRatio)}`}>
        <span className="currencySplitBarKrw" style={{ width: `${krwWidth}%` }} />
        <span className="currencySplitBarUsd" style={{ width: `${usdWidth}%` }} />
      </div>
      <dl className="heroCurrencyLegend">
        <div>
          <dt>
            <i className="currencyDotKrw" />
            원화
          </dt>
          <dd>
            {formatPercent(krwRatio)} <small>{formatKrw(krwValueKrw)}</small>
          </dd>
        </div>
        <div>
          <dt>
            <i className="currencyDotUsd" />
            달러
          </dt>
          <dd>
            {formatPercent(usdRatio)}{" "}
            <small>
              {formatUsd(breakdown.usd.valueNative)} · {formatKrw(usdValueKrw)} 환산
            </small>
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** What is held in each currency, in that currency. */
export function CurrencyHoldings({ assets }: { assets: AssetValuation[] }) {
  const totalValueKrw = assets.reduce((sum, asset) => sum + asset.valueKrw, 0);
  return (
    <>
      {[
        { label: "달러 자산", isUsd: true },
        { label: "원화 자산", isUsd: false }
      ].map(({ label, isUsd }) => {
        const group = assets.filter((asset) => (asset.currency.toUpperCase() === "USD") === isUsd && asset.valueKrw > 0);
        if (group.length === 0) return null;
        const groupValueKrw = group.reduce((sum, asset) => sum + asset.valueKrw, 0);
        return (
          <section key={label}>
            <h3>{label}</h3>
            <AllocationDetailList details={assetDetailItems(group, groupValueKrw, totalValueKrw)} groupShareLabel="통화 내" currencyView="native" />
          </section>
        );
      })}
    </>
  );
}
