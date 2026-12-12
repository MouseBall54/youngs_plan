import { Fragment, ReactNode, useState } from "react";
import { buildOverviewCurrencyBreakdown } from "./currencySummary";
import type { AssetValuation, BreakdownItem } from "./types";
import {
  allocationColors,
  compactKrw,
  compactSignedKrw,
  formatKrw,
  formatPercent,
  formatSignedKrw,
  formatSignedPercent,
  formatSignedUsd,
  formatUsd,
  gainClass
} from "./format";
import type { OverviewCurrencyBreakdown, RealizedGainCurrencyView } from "./model";
import { aggregateAssetGroup, assetDetailAggregationKey, roundNumber } from "./assetRows";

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
        {visibleItems.map((item, index) => {
          const length = (item.valueKrw / total) * 263.89;
          const color = allocationColors[index % allocationColors.length];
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
        {visibleItems.map((item, index) => {
          const color = allocationColors[index % allocationColors.length];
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
                <span className="allocationAmount">{allocationBreakdownAmount(groupAssets, item.valueKrw, currencyView)}</span>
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
        const gainDisplay = allocationDetailGainAmount(detail, currencyView, signedAmountFormatter);
        const gainTextClass = currencyView === "native" ? "gain" : gainClass(detail.gainKrw);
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
                  <b>{allocationDetailAmount(detail, "value", currencyView, amountFormatter)}</b>
                </span>
                <span>
                  <em>수익률</em>
                  <b className={gainClass(detail.gainKrw)}>{formatPercent(detail.gainRate)}</b>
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
                  <b>{allocationDetailAmount(detail, "cost", currencyView, amountFormatter)}</b>
                </span>
                <span>
                  <em>평가</em>
                  <b>{allocationDetailAmount(detail, "value", currencyView, amountFormatter)}</b>
                </span>
                <span>
                  <em>손익</em>
                  <b className={gainTextClass}>{gainDisplay}</b>
                </span>
                <span>
                  <em>수익률</em>
                  <b className={gainClass(detail.gainKrw)}>{formatPercent(detail.gainRate)}</b>
                </span>
              </span>
            </>
          );

        return (
          <div className="allocationDetailRow" key={detail.key}>
            {rowContent}
          </div>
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

export type AssetDetailItem = {
  key: string;
  name: string;
  costKrw: number;
  valueKrw: number;
  gainKrw: number;
  gainRate: number | null;
  groupShare: number | null;
  totalShare: number | null;
  currencyBreakdown: OverviewCurrencyBreakdown;
};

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

export function assetDetailItems(assets: AssetValuation[], groupValueKrw: number, totalValueKrw: number) {
  const grouped = assets.reduce<Map<string, AssetValuation[]>>((groups, asset) => {
    const key = assetDetailAggregationKey(asset);
    groups.set(key, [...(groups.get(key) ?? []), asset]);
    return groups;
  }, new Map());

  return Array.from(grouped.entries())
    .map(([key, group]) => {
      const asset = aggregateAssetGroup(group);
      const currencyBreakdown = buildOverviewCurrencyBreakdown(group, asset.valueKrw, asset.costKrw);
      return {
        key,
        name: asset.name,
        costKrw: asset.costKrw,
        valueKrw: asset.valueKrw,
        gainKrw: asset.gainKrw,
        gainRate: asset.gainRate,
        groupShare: groupValueKrw > 0 ? roundNumber((asset.valueKrw / groupValueKrw) * 100, 1) : null,
        totalShare: totalValueKrw > 0 ? roundNumber((asset.valueKrw / totalValueKrw) * 100, 1) : null,
        currencyBreakdown
      };
    })
    .sort((a, b) => b.valueKrw - a.valueKrw);
}

type AllocationDetailAmountKind = "cost" | "value";

function allocationBreakdownAmount(assets: AssetValuation[], valueKrw: number, currencyView: RealizedGainCurrencyView) {
  if (currencyView === "krw") {
    return formatKrw(valueKrw);
  }

  const breakdown = buildOverviewCurrencyBreakdown(assets, valueKrw);
  return formatAllocationCurrencySplitValue(breakdown.krw.valueKrw, breakdown.usd.valueNative);
}

function allocationDetailAmount(
  detail: AssetDetailItem,
  amountKind: AllocationDetailAmountKind,
  currencyView: RealizedGainCurrencyView,
  krwFormatter: (value: number) => ReactNode
) {
  if (currencyView === "krw") {
    return krwFormatter(amountKind === "cost" ? detail.costKrw : detail.valueKrw);
  }

  const breakdown = detail.currencyBreakdown;
  const krwAmount = amountKind === "cost" ? breakdown.krw.costKrw : breakdown.krw.valueKrw;
  const usdAmount = amountKind === "cost" ? breakdown.usd.costNative : breakdown.usd.valueNative;
  return formatAllocationCurrencySplitValue(krwAmount, usdAmount);
}

function allocationDetailGainAmount(
  detail: AssetDetailItem,
  currencyView: RealizedGainCurrencyView,
  signedKrwFormatter: (value: number) => ReactNode
) {
  if (currencyView === "krw") {
    return signedKrwFormatter(detail.gainKrw);
  }

  return formatAllocationCurrencySplitGain(detail.currencyBreakdown.krw.gainKrw, detail.currencyBreakdown.usd.gainNative);
}

function formatAllocationCurrencySplitValue(krwAmount: number, usdAmount: number) {
  return formatAllocationCurrencySplit([
    { key: "usd", value: usdAmount, text: formatUsd(usdAmount) },
    { key: "krw", value: krwAmount, text: compactKrw(krwAmount) }
  ]);
}

function formatAllocationCurrencySplitGain(krwGainKrw: number, usdGainNative: number) {
  return formatAllocationCurrencySplit([
    { key: "usd", value: usdGainNative, text: formatSignedUsd(usdGainNative), toneValue: usdGainNative },
    { key: "krw", value: krwGainKrw, text: compactSignedKrw(krwGainKrw), toneValue: krwGainKrw }
  ]);
}

function formatAllocationCurrencySplit(
  rawParts: Array<{ key: string; value: number; text: string; toneValue?: number }>
) {
  const parts = rawParts.filter((part) => Math.abs(part.value) > (part.key === "usd" ? 0.005 : 0.5));
  const visibleParts = parts.length > 0 ? parts : [rawParts.at(-1) ?? { key: "krw", value: 0, text: compactKrw(0) }];

  return (
    <span className="allocationCurrencySplitValue">
      {visibleParts.map((part, index) => (
        <Fragment key={part.key}>
          {index > 0 && <span className="allocationCurrencySplitDivider">·</span>}
          <span className={`allocationCurrencySplitAmount ${part.toneValue === undefined ? "" : gainClass(part.toneValue)}`.trim()}>
            {part.text}
          </span>
        </Fragment>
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
              <span className="allocationAmount">{allocationBreakdownAmount(groupAssets, item.valueKrw, currencyView)}</span>
              <b className={gainClass(item.gainKrw)}>{formatSignedPercent(item.gainRate)}</b>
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

export function LiquiditySplitBar({ liquidRatio }: { liquidRatio: number }) {
  const safeLiquidRatio = Math.max(0, Math.min(100, liquidRatio));

  return (
    <div className="liquiditySplitBar" role="presentation">
      <span style={{ width: `${safeLiquidRatio}%` }} />
      <i style={{ width: `${100 - safeLiquidRatio}%` }} />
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
