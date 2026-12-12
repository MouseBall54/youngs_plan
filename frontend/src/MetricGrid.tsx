import { IconButton } from "@astryxdesign/core/IconButton";
import { Fragment, ReactNode, useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { MetricDetail, MetricDetailFormat, MetricDetailRow, MetricTile, MetricTone, RealizedGainCurrencyView } from "./model";
import { Segmented } from "./ui";
import { formatMetricDetailAmount, metricDetailRowClass } from "./metricDetails";
import { formatDisplayDate, formatSignedKrw, formatSignedUsd, gainClass } from "./format";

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
  currencyView = null,
  onToggle,
  onClose
}: {
  className: string;
  ariaLabel: string;
  metrics: MetricTile[];
  activeMetric: string | null;
  activeDetail: MetricDetail | null;
  detailPanelIdPrefix: string;
  currencyView?: RealizedGainCurrencyView | null;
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
                <MetricDetailPanel id={panelId} detail={activeDetail} views={metric.detailViews} currencyView={currencyView} onSelectView={onToggle} onClose={onClose} />
              </div>
            )}
          </Fragment>
        );
      })}
    </section>
  );
}

function MetricDetailPanel({
  id,
  detail,
  views,
  currencyView,
  onSelectView,
  onClose
}: {
  id?: string;
  detail: MetricDetail;
  views?: Record<string, string>;
  currencyView?: RealizedGainCurrencyView | null;
  onSelectView: (metricKey: string) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement | null>(null);
  const realizedGainCurrencyView = currencyView ?? "krw";
  const sumKrw = detail.rows.reduce((sum, row) => sum + row.amountKrw, 0);
  const isRealizedDetail = detail.key === "realized";
  const rowSections = metricDetailRowSections(detail, isRealizedDetail ? realizedGainCurrencyView : null);

  useEffect(() => {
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
          <span>{formatDisplayDate(detail.basisDate)} 기준</span>
          <strong>{detail.title}</strong>
          {detail.note && <small>{detail.note}</small>}
        </div>
        <div>
          <b className={detail.format === "signed" ? gainClass(detail.totalKrw) : ""}>
            {metricDetailTotalText(detail, isRealizedDetail ? realizedGainCurrencyView : null)}
          </b>
          <IconButton label="상세 내역 닫기" icon={<X size={16} />} variant="ghost" onClick={onClose} />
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

      {isRealizedDetail && (
        <div className="metricDetailCurrencyNote" aria-label="실현손익 표시 기준">
          <small>
            {realizedGainCurrencyView === "native"
              ? "메인 통화별 보기 기준입니다. USD 거래는 달러 기준, 원화 거래는 원화 기준으로 표시합니다."
              : "메인 원화 보기 기준입니다. USD 거래는 가격 차익/차손과 환차익/환차손을 함께 표시합니다."}
          </small>
        </div>
      )}

      {detail.rows.length === 0 ? (
        <span className="emptyText">{detail.emptyText}</span>
      ) : (
        <>
          <div className="metricDetailList" role="region" aria-label={`${detail.title} 목록`} tabIndex={0}>
            {rowSections.map((section) => (
              <div className="metricDetailSection" key={section.key}>
                {section.label && (
                  <div className={`metricDetailSectionHeader ${section.tone}`}>
                    <span>{section.label}</span>
                    <b>
                      {metricDetailSectionTotalText(section.rows, detail, isRealizedDetail ? realizedGainCurrencyView : null)} ·{" "}
                      {section.rows.length.toLocaleString("ko-KR")}개
                    </b>
                  </div>
                )}
                {section.rows.map((row) => (
                  <MetricDetailRowItem
                    key={row.id}
                    row={row}
                    format={detail.format}
                    currencyView={isRealizedDetail ? realizedGainCurrencyView : null}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="metricDetailFooter">
            <span>상세 합계</span>
            <b className={detail.format === "signed" ? gainClass(sumKrw) : ""}>
              {metricDetailTotalText(detail, isRealizedDetail ? realizedGainCurrencyView : null)}
            </b>
          </div>
        </>
      )}
    </section>
  );
}

function MetricDetailRowItem({
  row,
  format,
  currencyView
}: {
  row: MetricDetailRow;
  format: MetricDetailFormat;
  currencyView: RealizedGainCurrencyView | null;
}) {
  const display = currencyView ? row.displayByCurrency?.[currencyView] : null;
  const details = display?.details ?? row.details;
  const amountClass = display ? gainClass(display.toneValue) : metricDetailRowClass(row, format);
  const rateText = display?.rateText ?? row.rateText;

  return (
    <div className="metricDetailItem">
      <span>
        <strong>{row.label}</strong>
        <small>{row.meta}</small>
      </span>
      <div>
        <b className={amountClass}>{display?.amountText ?? formatMetricDetailAmount(row.amountKrw, format)}</b>
        {rateText && <em className={amountClass}>{rateText}</em>}
      </div>
      {details && (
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
      )}
    </div>
  );
}

function metricDetailRowSections(detail: MetricDetail, currencyView: RealizedGainCurrencyView | null = null) {
  if (!detail.groupRowsByTone) {
    return [{ key: "all", label: "", tone: "neutral", rows: detail.rows, totalKrw: detail.rows.reduce((sum, row) => sum + row.amountKrw, 0) }];
  }

  const sections = [
    { key: "positive", label: "수익 합계", tone: "positive", rows: detail.rows.filter((row) => metricDetailRowToneValue(row, currencyView) > 0) },
    { key: "negative", label: "손실 합계", tone: "negative", rows: detail.rows.filter((row) => metricDetailRowToneValue(row, currencyView) < 0) },
    { key: "neutral", label: "변동 없음", tone: "neutral", rows: detail.rows.filter((row) => metricDetailRowToneValue(row, currencyView) === 0) }
  ];

  return sections
    .filter((section) => section.rows.length > 0)
    .map((section) => ({
      ...section,
      totalKrw: section.rows.reduce((sum, row) => sum + row.amountKrw, 0)
    }));
}

function metricDetailRowToneValue(row: MetricDetailRow, currencyView: RealizedGainCurrencyView | null) {
  return currencyView === "native" ? row.displayByCurrency?.native?.toneValue ?? row.amountKrw : row.amountKrw;
}

function metricDetailTotalText(detail: MetricDetail, currencyView: RealizedGainCurrencyView | null) {
  if (detail.key === "realized" && currencyView === "native") {
    return formatRealizedNativeTotal(detail.rows);
  }

  return formatMetricDetailAmount(detail.totalKrw, detail.format);
}

function metricDetailSectionTotalText(rows: MetricDetailRow[], detail: MetricDetail, currencyView: RealizedGainCurrencyView | null) {
  if (detail.key === "realized" && currencyView === "native") {
    return formatRealizedNativeTotal(rows);
  }

  const totalKrw = rows.reduce((sum, row) => sum + row.amountKrw, 0);
  return formatMetricDetailAmount(totalKrw, detail.format);
}

function formatRealizedNativeTotal(rows: MetricDetailRow[]) {
  const totals = rows.reduce(
    (acc, row) => {
      if (row.currency === "USD") {
        acc.usd += row.displayByCurrency?.native?.toneValue ?? 0;
      } else {
        acc.krw += row.amountKrw;
      }
      return acc;
    },
    { usd: 0, krw: 0 }
  );

  if (totals.usd !== 0 && totals.krw !== 0) {
    return `USD ${formatSignedUsd(totals.usd)} · KRW ${formatSignedKrw(totals.krw)}`;
  }

  if (totals.usd !== 0) {
    return `USD ${formatSignedUsd(totals.usd)}`;
  }

  return `KRW ${formatSignedKrw(totals.krw)}`;
}
