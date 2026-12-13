import { IconButton } from "@astryxdesign/core/IconButton";
import { Fragment, ReactNode, useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { MetricDetail, MetricDetailFormat, MetricDetailRow, MetricTile, MetricTone, RealizedGainCurrencyView } from "./model";
import { CurrencyAmount } from "./CurrencyAmount";
import { addAmounts, type CurrencyAmounts } from "./currencySummary";
import { StockButton } from "./StockChart";
import { FoldedName } from "./AssetLists";
import { DetailViewControl, Segmented, useDetailView } from "./ui";
import { formatMetricDetailAmount, metricDetailRowClass } from "./metricDetails";
import { formatDisplayDate, formatSignedKrw, gainClass } from "./format";

function Metric({
  title,
  value,
  detail,
  icon,
  tone = "neutral",
  selected = false,
  expanded = false,
  controlsId,
  onClick
}: {
  title: string;
  value: ReactNode;
  detail?: string;
  icon: ReactNode;
  tone?: MetricTone;
  selected?: boolean;
  expanded?: boolean;
  controlsId?: string;
  onClick?: () => void;
}) {
  const className = `metric ${tone}${onClick ? " clickable" : ""}${selected ? " selected" : ""}`;
  const content = (
    <>
      <span>{icon}</span>
      <p>{title}</p>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </>
  );

  if (onClick) {
    return (
      <button className={className} type="button" aria-pressed={selected} aria-expanded={expanded} aria-controls={controlsId} onClick={onClick}>
        {content}
      </button>
    );
  }

  return (
    <article className={className}>
      {content}
    </article>
  );
}

export function MetricGrid({
  className,
  ariaLabel,
  metrics,
  activeMetric,
  activeDetail,
  detailPanelIdPrefix,
  onToggle,
  onClose
}: {
  className: string;
  ariaLabel: string;
  metrics: MetricTile[];
  activeMetric: string | null;
  activeDetail: MetricDetail | null;
  detailPanelIdPrefix: string;
  onToggle: (metricKey: string) => void;
  onClose: () => void;
}) {
  return (
    <section className={className} aria-label={ariaLabel}>
      {metrics.map((metric) => {
        const isSelected = Boolean(
          metric.detailKey && activeMetric && (activeMetric === metric.detailKey || metric.detailViews?.[activeMetric])
        );
        const panelId = metric.detailKey ? `${detailPanelIdPrefix}-${metric.detailKey}` : undefined;
        const showDetail = Boolean(isSelected && activeDetail);

        return (
          <Fragment key={metric.key}>
            <Metric
              title={metric.title}
              value={metric.value}
              detail={metric.detail}
              icon={metric.icon}
              tone={metric.tone}
              selected={showDetail}
              expanded={showDetail}
              controlsId={showDetail ? panelId : undefined}
              onClick={metric.detailKey && !metric.disabled ? () => (isSelected ? onClose() : onToggle(metric.detailKey as string)) : undefined}
            />
            {showDetail && activeDetail && panelId && (
              <div className="metricDetailInlineSlot">
                <MetricDetailPanel id={panelId} detail={activeDetail} views={metric.detailViews} onSelectView={onToggle} onClose={onClose} />
              </div>
            )}
          </Fragment>
        );
      })}
    </section>
  );
}

export function MetricDetailPanel({
  id,
  detail,
  views,
  currencyView = null,
  onSelectView = () => undefined,
  onClose
}: {
  id?: string;
  detail: MetricDetail;
  views?: Record<string, string>;
  currencyView?: RealizedGainCurrencyView | null;
  onSelectView?: (metricKey: string) => void;
  /** Left out where something around the panel closes it, such as a dialog. */
  onClose?: () => void;
}) {
  const panelRef = useRef<HTMLElement | null>(null);
  const sumKrw = detail.rows.reduce((sum, row) => sum + row.amountKrw, 0);
  const isNative = currencyView === "native";
  const rowSections = metricDetailRowSections(detail, currencyView);
  const [detailView, setDetailView] = useDetailView();

  useEffect(() => {
    if (!onClose) return;
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;

      const rect = panel.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      if (rect.top < 76 || rect.bottom > viewportHeight - 18) {
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [id, detail.key]);

  return (
    <section id={id} ref={panelRef} className="metricDetailPanel" aria-label={`${detail.title} 상세 내역`}>
      {views && <Segmented label="상세 내역 종류" options={views} value={detail.key} onChange={onSelectView} />}
      <div className="metricDetailHeader">
        <div>
          {onClose && <span>{formatDisplayDate(detail.basisDate)} 기준</span>}
          <strong>{detail.title}</strong>
          {detail.note && <small>{detail.note}</small>}
        </div>
        <div>
          <b className={detail.format === "signed" && !isNative ? gainClass(detail.totalKrw) : ""}>
            <MetricDetailAmount rows={detail.rows} totalKrw={detail.totalKrw} totalAmounts={detail.totalAmounts} format={detail.format} currencyView={currencyView} />
          </b>
          {onClose && <IconButton label="상세 내역 닫기" icon={<X size={16} />} variant="ghost" onClick={onClose} />}
        </div>
      </div>

      {detail.summaryItems && detail.summaryItems.length > 0 && (
        <dl className="metricDetailSummary">
          {detail.summaryItems.map((item) => (
            <div key={`${detail.key}-${item.label}`}>
              <dt>{item.label}</dt>
              <dd className={item.tone === "positive" || item.tone === "negative" ? gainClass(item.toneValue ?? 0) : ""}>{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {isNative && Boolean(detail.exchangeGainKrw) && (
        <div className="metricDetailCurrencyNote">
          <small>환율 손익 {formatSignedKrw(detail.exchangeGainKrw ?? 0)}은 통화별 금액에 넣지 않았습니다. 원화로 환산한 합계는 {formatSignedKrw(detail.totalKrw)}입니다.</small>
        </div>
      )}

      {detail.rows.length === 0 ? (
        <span className="emptyText">{detail.emptyText}</span>
      ) : (
        <>
          {detail.rows.some((row) => row.details) && <DetailViewControl value={detailView} onChange={setDetailView} />}
          <div className="metricDetailList" role="region" aria-label={`${detail.title} 목록`}>
            {rowSections.map((section) => (
              <div className="metricDetailSection" key={section.key}>
                {section.label && (
                  <div className={`metricDetailSectionHeader ${section.tone}`}>
                    <span>{section.label}</span>
                    <b>
                      <MetricDetailAmount rows={section.rows} totalKrw={section.totalKrw} format={detail.format} currencyView={currencyView} /> ·{" "}
                      {section.rows.length.toLocaleString("ko-KR")}개
                    </b>
                  </div>
                )}
                {section.rows.map((row) => (
                  <MetricDetailRowItem
                    key={`${row.id}:${detailView}`}
                    row={row}
                    isDetailed={detailView === "detail"}
                    format={detail.format}
                    currencyView={currencyView}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="metricDetailFooter">
            <span>상세 합계</span>
            <b className={detail.format === "signed" && !isNative ? gainClass(sumKrw) : ""}>
              <MetricDetailAmount rows={detail.rows} totalKrw={detail.totalKrw} totalAmounts={detail.totalAmounts} format={detail.format} currencyView={currencyView} />
            </b>
          </div>
        </>
      )}
    </section>
  );
}

function MetricDetailRowItem({
  row,
  isDetailed,
  format,
  currencyView
}: {
  row: MetricDetailRow;
  isDetailed: boolean;
  format: MetricDetailFormat;
  currencyView: RealizedGainCurrencyView | null;
}) {
  const display = currencyView === "native" ? row.native : undefined;
  const details = display?.details ?? row.details;
  const amountClass = format === "signed" && display ? gainClass(metricDetailRowToneValue(row, currencyView)) : metricDetailRowClass(row, format);
  const rateText = display?.rateText ?? row.rateText;

  const tickers = row.ticker ? [row.ticker.toUpperCase()] : [];
  const amount = <MetricDetailAmount rows={[row]} totalKrw={row.amountKrw} format={format} currencyView={currencyView} />;

  if (details) {
    return (
      <details className="assetItem foldedRow" open={isDetailed}>
        <summary>
          <span>
            <FoldedName name={row.label} tickers={tickers} />
            <small>{row.meta}</small>
          </span>
          <span>
            <b className={amountClass}>{amount}</b>
            {rateText && <small className={amountClass}>{rateText}</small>}
          </span>
        </summary>
        <dl className="metricDetailBreakdown">
          {details.map((item) => (
            <div key={`${row.id}-${currencyView ?? "default"}-${item.label}`}>
              <dt>{item.label}</dt>
              <dd className={item.tone === "positive" || item.tone === "negative" ? gainClass(item.toneValue ?? row.amountKrw) : ""}>
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    );
  }

  return (
    <div className="metricDetailItem">
      <span>
        <StockButton className="stockName" name={row.label} tickers={tickers}>
          <strong>{row.label}</strong>
        </StockButton>
        <small>{row.meta}</small>
      </span>
      <div>
        <b className={amountClass}>{amount}</b>
        {rateText && <em className={amountClass}>{rateText}</em>}
      </div>
    </div>
  );
}

function metricDetailRowSections(detail: MetricDetail, currencyView: RealizedGainCurrencyView | null = null) {
  if (!detail.groupRowsByTone) {
    return [{ key: "all", label: "", tone: "neutral", rows: detail.rows, totalKrw: detail.rows.reduce((sum, row) => sum + row.amountKrw, 0) }];
  }

  const rows =
    currencyView === "native" ? [...detail.rows].sort((a, b) => (b.native?.orderKrw ?? 0) - (a.native?.orderKrw ?? 0)) : detail.rows;
  const sections = [
    { key: "positive", label: "수익 합계", tone: "positive", rows: rows.filter((row) => metricDetailRowToneValue(row, currencyView) > 0) },
    { key: "negative", label: "손실 합계", tone: "negative", rows: rows.filter((row) => metricDetailRowToneValue(row, currencyView) < 0) },
    { key: "neutral", label: "변동 없음", tone: "neutral", rows: rows.filter((row) => metricDetailRowToneValue(row, currencyView) === 0) }
  ];

  return sections
    .filter((section) => section.rows.length > 0)
    .map((section) => ({
      ...section,
      totalKrw: section.rows.reduce((sum, row) => sum + row.amountKrw, 0)
    }));
}

function metricDetailRowToneValue(row: MetricDetailRow, currencyView: RealizedGainCurrencyView | null) {
  const native = currencyView === "native" ? row.native?.amounts : undefined;
  return native ? native.krw || native.usd || 0 : row.amountKrw;
}

function MetricDetailAmount({
  rows,
  totalKrw,
  totalAmounts = addAmounts(rows.map((row) => row.native?.amounts ?? { krw: row.amountKrw })),
  format,
  currencyView
}: {
  rows: MetricDetailRow[];
  totalKrw: number;
  totalAmounts?: CurrencyAmounts;
  format: MetricDetailFormat;
  currencyView: RealizedGainCurrencyView | null;
}) {
  if (currencyView !== "native") return formatMetricDetailAmount(totalKrw, format);
  return <CurrencyAmount amounts={totalAmounts} signed={format === "signed"} isExact />;
}
