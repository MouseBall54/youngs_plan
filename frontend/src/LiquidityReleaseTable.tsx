import type { AssetValuation, HistoryPoint } from "./types";
import { compactKrw, compactSignedKrw, formatDisplayDate, formatKrw, summaryAssetNames } from "./format";

export function LiquidityReleaseTable({ assets, points }: { assets: AssetValuation[]; points: HistoryPoint[] }) {
  const pointByDate = new Map(points.map((point) => [point.date, point]));
  const rangeStart = points[0]?.date;
  const rangeEnd = points[points.length - 1]?.date;
  const releaseGroups = assets
    .filter((asset) => asset.liquidFrom > asset.valuationDate)
    .filter((asset) => (!rangeStart || asset.liquidFrom >= rangeStart) && (!rangeEnd || asset.liquidFrom <= rangeEnd))
    .reduce<Record<string, AssetValuation[]>>((groups, asset) => {
      groups[asset.liquidFrom] = [...(groups[asset.liquidFrom] ?? []), asset];
      return groups;
    }, {});

  const rows = Object.entries(releaseGroups)
    .map(([date, releasedAssets]) => ({
      date,
      releasedAssets,
      point: pointByDate.get(date),
      releasedValueKrw: releasedAssets.reduce((sum, asset) => sum + asset.valueKrw, 0)
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (rows.length === 0) {
    return <span className="emptyText">선택한 기간 안에 매도 제한이 풀리는 자산이 없습니다.</span>;
  }

  return (
    <>
      <div className="releaseCardList" aria-label="매도 제한 해제 요약">
        {rows.map((row) => (
          <article className="mobileSummaryCard" key={row.date}>
            <div className="mobileSummaryCardHeader">
              <strong>{formatDisplayDate(row.date)}</strong>
              <span>{row.releasedAssets.length}개 해제</span>
            </div>
            <div className="mobileSummaryPrimary">
              <span>총자산</span>
              <b>{formatKrw(row.point?.totalValueKrw ?? 0)}</b>
            </div>
            <div className="mobileSummaryMeta">
              <span>손익 {compactSignedKrw(row.point?.totalIncomeKrw ?? row.point?.gainKrw ?? 0)}</span>
              <span>현금화 {compactKrw(row.point?.liquidValueKrw ?? 0)}</span>
              <span>제한 {compactKrw(row.point?.lockedValueKrw ?? 0)}</span>
            </div>
            <div className="mobileSummaryAssets">
              <b>해제분 {formatKrw(row.releasedValueKrw)}</b>
              <span>{summaryAssetNames(row.releasedAssets)}</span>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
