import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormEvent, KeyboardEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Banknote, BarChart3, CircleDollarSign, Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import { type FieldErrors, normalizeNumberFields } from "./assetFormState";
import type { Account, SimulationAvailability, SimulationIncome, SimulationIncomeType } from "./types";
import {
  compactKrw,
  compactSignedKrw,
  formatAxisKrw,
  formatDisplayDate,
  formatDisplayMonth,
  formatKrw,
  formatPercent,
  gainClass,
  today
} from "./format";
import {
  type MetricTile,
  type SimulationIncomeForm,
  type SimulationPoint,
  type SimulationRange,
  simulationRangeLabels,
  type SimulationResult
} from "./model";
import { DateField, errorStatus, FormError, Segmented } from "./ui";
import { chartAxisPoints, chartYAxisTicks, visibleTimelineMarkerIndexes } from "./TimelineChart";
import { buildSimulationMetricDetails } from "./metricDetails";
import { LiquiditySplitBar } from "./Allocation";
import { MetricGrid } from "./MetricGrid";
import {
  buildSimulationAssumptionGroups,
  buildSimulationAssumptionSummary,
  simulationAssetStateText,
  simulationIncomeEventMeta,
  simulationIncomeMeta,
  simulationLockedItemMeta
} from "./simulationModel";

export function SimulationView({
  result,
  incomes,
  accounts,
  editingIncomeId,
  range,
  endDate,
  monthlyForm,
  oneTimeForm,
  errors,
  onRangeChange,
  onEndDateChange,
  onMonthlyFormChange,
  onOneTimeFormChange,
  onAddMonthlyIncome,
  onAddOneTimeIncome,
  onCancelIncomeEdit,
  onEditIncome,
  onRemoveIncome
}: {
  result: SimulationResult;
  incomes: SimulationIncome[];
  accounts: Account[];
  editingIncomeId: string | null;
  range: SimulationRange;
  endDate: string;
  monthlyForm: SimulationIncomeForm;
  oneTimeForm: SimulationIncomeForm;
  errors: FieldErrors;
  onRangeChange: (range: string) => void;
  onEndDateChange: (dateValue: string) => void;
  onMonthlyFormChange: (form: SimulationIncomeForm) => void;
  onOneTimeFormChange: (form: SimulationIncomeForm) => void;
  onAddMonthlyIncome: (event: FormEvent) => void;
  onAddOneTimeIncome: (event: FormEvent) => void;
  onCancelIncomeEdit: () => void;
  onEditIncome: (income: SimulationIncome) => void;
  onRemoveIncome: (id: string) => void;
}) {
  const finalPoint = result.finalPoint;
  const liquidityRatio = finalPoint.totalValueKrw > 0 ? (finalPoint.liquidValueKrw / finalPoint.totalValueKrw) * 100 : 0;
  const editingIncome = editingIncomeId ? incomes.find((income) => income.id === editingIncomeId) ?? null : null;
  const [selectedSimulationDate, setSelectedSimulationDate] = useState(finalPoint.date);
  const [activeIncomeFormType, setActiveIncomeFormType] = useState<SimulationIncomeType | null>(null);
  const selectedPointIndex = Math.max(
    0,
    result.points.findIndex((point) => point.date === selectedSimulationDate)
  );
  const selectedPoint = result.points[selectedPointIndex] ?? finalPoint;
  const previousSelectedPoint = selectedPointIndex > 0 ? result.points[selectedPointIndex - 1] : null;
  const finalDeltaKrw = finalPoint.totalValueKrw - result.startingAssetsKrw;
  const assumptionSummary = buildSimulationAssumptionSummary(result.assetRows);
  const assumptionGroups = buildSimulationAssumptionGroups(result.assetRows);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const [activeSimulationMetric, setActiveSimulationMetric] = useState<string | null>(null);
  const simulationMetricDetails = useMemo(
    () => buildSimulationMetricDetails(result, incomes, accounts, today, endDate),
    [result, incomes, accounts, endDate]
  );
  const activeSimulationDetail = activeSimulationMetric ? simulationMetricDetails.get(activeSimulationMetric) ?? null : null;
  const toggleSimulationMetric = (metricKey: string) =>
    setActiveSimulationMetric((current) => (current === metricKey ? null : metricKey));

  useEffect(() => {
    if (!result.points.some((point) => point.date === selectedSimulationDate)) {
      setSelectedSimulationDate(finalPoint.date);
    }
  }, [finalPoint.date, result.points, selectedSimulationDate]);

  useEffect(() => {
    if (editingIncome) {
      setActiveIncomeFormType(editingIncome.type);
    }
  }, [editingIncome?.id, editingIncome?.type]);

  function openIncomeEditor(type: SimulationIncomeType) {
    if (editingIncome) onCancelIncomeEdit();
    setActiveIncomeFormType(type);
  }

  function closeIncomeEditor() {
    if (editingIncome) onCancelIncomeEdit();
    setActiveIncomeFormType(null);
  }

  const simulationMetrics: MetricTile[] = [
    {
      key: "simulation-total",
      detailKey: "simulation-total",
      title: "예상 총자산",
      value: compactKrw(finalPoint.totalValueKrw),
      detail: `시작 대비 ${compactSignedKrw(finalDeltaKrw)}`,
      icon: <BarChart3 />
    },
    {
      key: "simulation-liquid",
      detailKey: "simulation-liquid",
      title: "현금화 가능",
      value: compactKrw(finalPoint.liquidValueKrw),
      icon: <CircleDollarSign />
    },
    {
      key: "simulation-locked",
      detailKey: "simulation-locked",
      title: "제한 자산",
      value: compactKrw(finalPoint.lockedValueKrw),
      detail: `계좌 ${compactKrw(finalPoint.accountLockedValueKrw)} · 자산 ${compactKrw(finalPoint.assetLockedValueKrw)}`,
      icon: <Landmark />,
      tone: "warning"
    },
    {
      key: "simulation-income",
      detailKey: "simulation-income",
      title: "누적 예상 수입",
      value: compactKrw(result.cumulativeIncomeKrw),
      detail: `입력값 ${incomes.length}개`,
      icon: <Banknote />
    }
  ];

  return (
    <section className="simulationPage">
      <section className="simulationHero">
        <div>
          <span>종료 시점 예상 총자산</span>
          <strong>{formatKrw(finalPoint.totalValueKrw)}</strong>
          <p>
            시작 대비 {compactSignedKrw(finalDeltaKrw)} · 시작 자산 {compactKrw(result.startingAssetsKrw)} · 예상 수입{" "}
            {compactKrw(result.cumulativeIncomeKrw)}
          </p>
        </div>
        <div className="simulationLiquidity">
          <div>
            <span>현금화 가능</span>
            <b>{formatPercent(liquidityRatio)}</b>
          </div>
          <LiquiditySplitBar liquidRatio={liquidityRatio} />
          <small>
            {compactKrw(finalPoint.liquidValueKrw)} 가능 · {compactKrw(finalPoint.lockedValueKrw)} 제한
          </small>
          {finalPoint.lockedValueKrw > 0 && (
            <small>
              계좌 {compactKrw(finalPoint.accountLockedValueKrw)} · 자산 {compactKrw(finalPoint.assetLockedValueKrw)}
            </small>
          )}
        </div>
      </section>

      <MetricGrid
        className="metricGrid"
        ariaLabel="시뮬레이션 요약"
        metrics={simulationMetrics}
        activeMetric={activeSimulationMetric}
        activeDetail={activeSimulationDetail}
        detailPanelIdPrefix="simulation-metric-detail"
        onToggle={toggleSimulationMetric}
        onClose={() => setActiveSimulationMetric(null)}
      />

      <section className="panel simulationChartPanel">
        <div className="sectionHeader">
          <div>
            <h2>미래 추이</h2>
            <span>현재 자산은 평가금액 고정, 월별 기준에 수입일과 제한 해제일을 함께 반영합니다.</span>
          </div>
          <div className="sectionControls">
            <Segmented label="예상 기간" options={simulationRangeLabels} value={range} onChange={onRangeChange} />
            <DateField
              label="종료일"
              min={today}
              value={endDate}
              onChange={(value) => value && onEndDateChange(value)}
            />
          </div>
        </div>
        <SimulationChart points={result.points} selectedDate={selectedPoint.date} onSelectDate={setSelectedSimulationDate} />
        <SimulationPointDetailPanel point={selectedPoint} previousPoint={previousSelectedPoint} />
      </section>

      <section className="panel simulationTablePanel">
        <div className="sectionHeader">
          <div>
            <h2>기간별 예상 변동</h2>
            <span>월별 기준에 수입일과 제한 해제일을 함께 반영합니다.</span>
          </div>
        </div>
        <SimulationTable
          points={result.points}
          selectedDate={selectedPoint.date}
          onSelectDate={setSelectedSimulationDate}
        />
      </section>

      <section className="panel simulationAssumptionPanel">
        <div className="sectionHeader">
          <div>
            <h2>현재 자산 가정</h2>
            <span>시작 자산을 현금화 가능 상태와 제한 사유별로 정리합니다.</span>
          </div>
        </div>
        {result.assetRows.length === 0 ? (
          <span className="emptyText">시뮬레이션에 반영할 자산이 없습니다.</span>
        ) : (
          <>
            <div className="simulationAssumptionSummary">
              {assumptionSummary.map((item) => (
                <span key={item.key}>
                  <b>{item.label}</b>
                  <strong>{compactKrw(item.valueKrw)}</strong>
                  <small>{item.count}개</small>
                </span>
              ))}
            </div>
            <div className="simulationAssumptionGroups">
              {assumptionGroups.map((group) => (
                <details className="simulationAssumptionGroup" key={group.key}>
                  <summary>
                    <span>
                      <strong>{group.label}</strong>
                      <small>{group.assets.length}개 자산</small>
                    </span>
                    <b>{formatKrw(group.valueKrw)}</b>
                  </summary>
                  <div className="simulationAssumptionList">
                    {group.assets.map((asset) => (
                      <div className="simulationAssumptionRow" key={`${group.key}-${asset.id}`}>
                        <div>
                          <strong>{asset.name}</strong>
                          <span>
                            {asset.accountName} · {simulationAssetStateText(asset)}
                          </span>
                          {asset.state !== "liquid" && <small>{asset.restrictionText}</small>}
                        </div>
                        <b>{formatKrw(asset.valueKrw)}</b>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="panel simulationIncomePanel">
        <div className="sectionHeader">
          <div>
            <h2>입력값 관리</h2>
            <span>{incomes.length}개 예상 수입 · 저장 시 미래 추이에 바로 반영됩니다.</span>
          </div>
          <div className="simulationIncomeToolbar">
            <Button
              label="월 반복"
              variant="secondary"
              icon={<Plus size={16} />}
              aria-pressed={activeIncomeFormType === "monthly" && !editingIncome}
              onClick={() => openIncomeEditor("monthly")}
            />
            <Button
              label="일회성"
              variant="secondary"
              icon={<Plus size={16} />}
              aria-pressed={activeIncomeFormType === "one_time" && !editingIncome}
              onClick={() => openIncomeEditor("one_time")}
            />
          </div>
        </div>
        <SimulationIncomeList
          accountById={accountById}
          incomes={incomes}
          editingIncomeId={editingIncomeId}
          onEdit={onEditIncome}
          onRemove={onRemoveIncome}
        />
        {activeIncomeFormType && (
          <div className="simulationFormPanel">
            <div className="simulationFormPanelHeader">
              <strong>
                {editingIncome
                  ? `${editingIncome.name} 수정 중`
                  : activeIncomeFormType === "monthly"
                    ? "월 반복 수입 추가"
                    : "일회성 수입 추가"}
              </strong>
              <span>입력한 조건의 금액과 현금화 가능일을 미리 확인하고 저장합니다.</span>
            </div>
            <SimulationIncomeFormView
              type={activeIncomeFormType}
              accounts={accounts}
              form={activeIncomeFormType === "monthly" ? monthlyForm : oneTimeForm}
              isEditing={editingIncome?.type === activeIncomeFormType}
              errors={errors}
              onChange={activeIncomeFormType === "monthly" ? onMonthlyFormChange : onOneTimeFormChange}
              onCancelEdit={closeIncomeEditor}
              onSubmit={activeIncomeFormType === "monthly" ? onAddMonthlyIncome : onAddOneTimeIncome}
            />
          </div>
        )}
      </section>
    </section>
  );
}

function SimulationChart({
  points,
  selectedDate,
  onSelectDate
}: {
  points: SimulationPoint[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
}) {
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const width = 340;
  const height = 180;
  const leftPadding = 46;
  const rightPadding = 14;
  const topPadding = 16;
  const bottomPadding = 26;
  const chartBottom = height - bottomPadding;
  const rawMaxValue = Math.max(
    1,
    ...points.flatMap((point) => [point.totalValueKrw, point.liquidValueKrw, point.lockedValueKrw, point.cumulativeIncomeKrw])
  );
  const yTicks = chartYAxisTicks(rawMaxValue);
  const maxValue = yTicks[yTicks.length - 1]?.value ?? rawMaxValue;
  const xStep = points.length > 1 ? (width - leftPadding - rightPadding) / (points.length - 1) : 0;
  const toX = (index: number) => (points.length > 1 ? leftPadding + index * xStep : (leftPadding + width - rightPadding) / 2);
  const toY = (value: number) => chartBottom - (value / maxValue) * (chartBottom - topPadding);
  const linePoints = (selector: (point: SimulationPoint) => number) =>
    points.map((point, index) => `${toX(index)},${toY(selector(point))}`).join(" ");
  const selectedIndex = points.findIndex((point) => point.date === selectedDate);
  const activeIndex = hoverIndex ?? (selectedIndex >= 0 ? selectedIndex : Math.max(0, points.length - 1));
  const activePoint = points[activeIndex] ?? null;
  const activeX = activePoint ? toX(activeIndex) : 0;
  const labelX = activeX > width / 2 ? activeX - 123 : activeX + 8;
  const markerIndexes = visibleTimelineMarkerIndexes(points.length, activeIndex);

  function moveSelectedPoint(delta: number) {
    if (points.length === 0) return;
    const nextIndex = Math.max(0, Math.min(points.length - 1, activeIndex + delta));
    onSelectDate(points[nextIndex].date);
  }

  function handleChartKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    moveSelectedPoint(event.key === "ArrowRight" ? 1 : -1);
  }

  function pointIndexAt(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const chartRight = width - rightPadding;
    const x = Math.max(leftPadding, Math.min(chartRight, ((event.clientX - rect.left) / rect.width) * width));
    const index = points.length > 1 ? Math.round((x - leftPadding) / (xStep || 1)) : 0;
    return Math.max(0, Math.min(points.length - 1, index));
  }

  function selectPoint(event: PointerEvent<SVGSVGElement>, shouldFocus = false) {
    if (points.length === 0) return;
    if (shouldFocus) chartRef.current?.focus({ preventScroll: true });
    setHoverIndex(null);
    onSelectDate(points[pointIndexAt(event)].date);
  }

  function hoverPoint(event: PointerEvent<SVGSVGElement>) {
    if (points.length === 0) return;
    setHoverIndex(pointIndexAt(event));
  }

  if (points.length === 0) {
    return <span className="emptyText">표시할 시뮬레이션 데이터가 없습니다.</span>;
  }

  return (
    <div
      ref={chartRef}
      className="simulationChartWrap"
      aria-label="시뮬레이션 미래 추이 그래프"
      onKeyDown={handleChartKeyDown}
      role="group"
      tabIndex={0}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="시뮬레이션 미래 추이 그래프"
        onPointerDown={(event) => selectPoint(event, true)}
        onPointerMove={(event) => {
          if (event.pointerType === "touch") {
            if (event.buttons > 0) selectPoint(event);
            return;
          }
          hoverPoint(event);
        }}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <g className="chartGrid">
          {yTicks.map((tick, index) => (
            <g className="chartYAxisTick" key={`${tick.value}-${index}`}>
              <line x1={leftPadding} x2={width - rightPadding} y1={toY(tick.value)} y2={toY(tick.value)} />
              <text x="4" y={toY(tick.value)} dominantBaseline="middle">
                {formatAxisKrw(tick.value)}
              </text>
            </g>
          ))}
        </g>
        <polyline points={linePoints((point) => point.totalValueKrw)} className="simulationLine total" vectorEffect="non-scaling-stroke" />
        <polyline points={linePoints((point) => point.liquidValueKrw)} className="simulationLine liquid" vectorEffect="non-scaling-stroke" />
        <polyline points={linePoints((point) => point.lockedValueKrw)} className="simulationLine locked" vectorEffect="non-scaling-stroke" />
        <polyline points={linePoints((point) => point.cumulativeIncomeKrw)} className="simulationLine income" vectorEffect="non-scaling-stroke" />
        {markerIndexes.map((index) => (
          <circle className="chartMarker" key={points[index].date} cx={toX(index)} cy={toY(points[index].totalValueKrw)} r="1.6" />
        ))}
        {activePoint && (
          <g className="chartTooltip">
            <line x1={activeX} x2={activeX} y1={topPadding} y2={chartBottom} vectorEffect="non-scaling-stroke" />
            <circle className="activeTotalPoint" cx={activeX} cy={toY(activePoint.totalValueKrw)} r="4.2" />
            <circle className="activeLiquidPoint" cx={activeX} cy={toY(activePoint.liquidValueKrw)} r="4.2" />
            <rect x={labelX} y="12" width="115" height="86" rx="8" />
            <text className="tooltipDate" x={labelX + 9} y="29">
              {formatDisplayDate(activePoint.date)}
            </text>
            <text x={labelX + 9} y="47">전체 {compactKrw(activePoint.totalValueKrw)}</text>
            <text x={labelX + 9} y="62">현금화 {compactKrw(activePoint.liquidValueKrw)}</text>
            <text x={labelX + 9} y="77">제한 {compactKrw(activePoint.lockedValueKrw)}</text>
            <text x={labelX + 9} y="92">수입 {compactKrw(activePoint.cumulativeIncomeKrw)}</text>
          </g>
        )}
      </svg>
      <div className="chartAxis">
        {chartAxisPoints(points).map((point) => (
          <span key={`${point.date}-${point.align}`} className={point.align}>
            {formatDisplayDate(point.date)}
          </span>
        ))}
      </div>
      <div className="simulationLegend">
        <span><i className="legendTotal" /> 총자산</span>
        <span><i className="legendLiquid" /> 현금화</span>
        <span><i className="legendLocked" /> 제한</span>
        <span><i className="legendIncome" /> 수입</span>
      </div>
    </div>
  );
}

function SimulationTable({
  points,
  selectedDate,
  onSelectDate
}: {
  points: SimulationPoint[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
}) {
  const [expandedCardDate, setExpandedCardDate] = useState<string | null>(null);
  const rows = points.map((point, index) => ({
    point,
    previousPoint: index === 0 ? null : points[index - 1],
    deltaKrw: index === 0 ? 0 : point.totalValueKrw - points[index - 1].totalValueKrw
  }));

  return (
    <>
      <div className="simulationCardList" aria-label="기간별 시뮬레이션 요약">
        {rows.map(({ point, previousPoint, deltaKrw }) => {
          const isExpanded = point.date === expandedCardDate;
          return (
            <article
              className={isExpanded ? "mobileSummaryCard simulationPeriodCard active" : "mobileSummaryCard simulationPeriodCard"}
              key={point.date}
            >
              <button
                className="simulationPeriodButton"
                type="button"
                aria-expanded={isExpanded}
                onClick={() => {
                  onSelectDate(point.date);
                  setExpandedCardDate(isExpanded ? null : point.date);
                }}
              >
                <div className="mobileSummaryCardHeader">
                  <strong>{formatDisplayDate(point.date)}</strong>
                  <span className={gainClass(deltaKrw)}>
                    {deltaKrw === 0 ? "시작값" : `변동 ${compactSignedKrw(deltaKrw)}`}
                  </span>
                </div>
                <div className="mobileSummaryPrimary">
                  <span>예상 총자산</span>
                  <b>{formatKrw(point.totalValueKrw)}</b>
                </div>
                <div className="mobileSummaryMeta">
                  <span>현금화 {compactKrw(point.liquidValueKrw)}</span>
                  <span>제한 {compactKrw(point.lockedValueKrw)}</span>
                  <span>수입 {compactKrw(point.cumulativeIncomeKrw)}</span>
                </div>
              </button>
              {isExpanded && <SimulationPointDetailPanel point={point} previousPoint={previousPoint} compact />}
            </article>
          );
        })}
      </div>
    </>
  );
}

function SimulationPointDetailPanel({
  point,
  previousPoint,
  compact = false
}: {
  point: SimulationPoint;
  previousPoint: SimulationPoint | null;
  compact?: boolean;
}) {
  const isMonthlyPoint = Boolean(point.periodStartDate && point.periodEndDate);
  const releasedValueKrw =
    point.detail.releasedAssets.reduce((sum, asset) => sum + asset.valueKrw, 0) +
    point.detail.releasedIncomes.reduce((sum, event) => sum + event.amountKrw, 0);
  const deltaTotalKrw = previousPoint ? point.totalValueKrw - previousPoint.totalValueKrw : 0;
  const deltaLiquidKrw = previousPoint ? point.liquidValueKrw - previousPoint.liquidValueKrw : 0;
  const deltaLockedKrw = previousPoint ? point.lockedValueKrw - previousPoint.lockedValueKrw : 0;
  const hasDetail =
    point.detail.newIncomes.length > 0 ||
    point.detail.releasedAssets.length > 0 ||
    point.detail.releasedIncomes.length > 0 ||
    point.detail.accountLockedItems.length > 0 ||
    point.detail.assetLockedItems.length > 0;

  return (
    <div className={compact ? "simulationPointDetail compact" : "simulationPointDetail"}>
      <div className="simulationPointDetailHeader">
        <div>
          <span>{isMonthlyPoint ? "선택월 상세" : "선택일 상세"}</span>
          <strong>{isMonthlyPoint ? formatDisplayMonth(point.date) : formatDisplayDate(point.date)}</strong>
          {isMonthlyPoint && <small>기준일 {formatDisplayDate(point.periodEndDate ?? point.date)}</small>}
        </div>
        <div>
          <span>직전 대비</span>
          <b className={gainClass(deltaTotalKrw)}>{previousPoint ? compactSignedKrw(deltaTotalKrw) : "시작값"}</b>
        </div>
      </div>
      <div className="simulationDetailMetrics">
        <span>
          <b>{compactKrw(point.incomeKrw)}</b>
          <small>신규 수입</small>
        </span>
        <span>
          <b>{compactKrw(releasedValueKrw)}</b>
          <small>현금화 전환</small>
        </span>
        <span>
          <b>{compactKrw(point.cumulativeIncomeKrw)}</b>
          <small>누적 수입</small>
        </span>
        <span>
          <b>{compactSignedKrw(deltaLiquidKrw)}</b>
          <small>현금화 변화</small>
        </span>
        <span>
          <b>{compactSignedKrw(deltaLockedKrw)}</b>
          <small>제한 변화</small>
        </span>
      </div>
      {!hasDetail ? (
        <span className="emptyText">이 날짜에는 신규 수입이나 제한 해제 내역이 없습니다.</span>
      ) : (
        <div className="simulationDetailSections">
          <SimulationDetailSection
            title="신규 수입"
            emptyText="신규 수입 없음"
            items={point.detail.newIncomes.map((event) => ({
              id: event.id,
              name: event.name,
              amountKrw: event.amountKrw,
              meta: simulationIncomeEventMeta(event)
            }))}
          />
          <SimulationDetailSection
            title="제한 해제"
            emptyText="해제 내역 없음"
            items={[
              ...point.detail.releasedAssets.map((asset) => ({
                id: asset.id,
                name: asset.name,
                amountKrw: asset.valueKrw,
                meta: `${asset.accountName} · ${asset.restrictionText}`
              })),
              ...point.detail.releasedIncomes.map((event) => ({
                id: event.id,
                name: event.name,
                amountKrw: event.amountKrw,
                meta: simulationIncomeEventMeta(event)
              }))
            ]}
          />
          <SimulationDetailSection
            title="계좌 제한"
            emptyText="계좌 제한 없음"
            items={point.detail.accountLockedItems.slice(0, compact ? 2 : 4).map((item) => ({
              key: item.key,
              id: item.id,
              name: item.name,
              amountKrw: item.amountKrw,
              meta: simulationLockedItemMeta(item)
            }))}
            totalValueKrw={point.accountLockedValueKrw}
          />
          <SimulationDetailSection
            title="자산 제한"
            emptyText="자산 제한 없음"
            items={point.detail.assetLockedItems.map((item) => ({
              key: item.key,
              id: item.id,
              name: item.name,
              amountKrw: item.amountKrw,
              meta: simulationLockedItemMeta(item)
            }))}
            totalValueKrw={point.assetLockedValueKrw}
          />
        </div>
      )}
    </div>
  );
}

function SimulationDetailSection({
  title,
  items,
  emptyText,
  totalValueKrw
}: {
  title: string;
  items: Array<{ key?: string; id: string; name: string; amountKrw: number; meta: string }>;
  emptyText: string;
  totalValueKrw?: number;
}) {
  return (
    <section className="simulationDetailSection">
      <div className="simulationDetailSectionHeader">
        <strong>{title}</strong>
        {totalValueKrw !== undefined && <span>{compactKrw(totalValueKrw)}</span>}
      </div>
      {items.length === 0 ? (
        <small>{emptyText}</small>
      ) : (
        items.map((item) => (
          <div className="simulationDetailItem" key={item.key ?? `${item.id}-${item.meta}`}>
            <span>
              <b>{item.name}</b>
              <small>{item.meta}</small>
            </span>
            <strong>{compactKrw(item.amountKrw)}</strong>
          </div>
        ))
      )}
    </section>
  );
}

function SimulationIncomeFormView({
  type,
  accounts,
  form,
  isEditing,
  errors,
  onChange,
  onCancelEdit,
  onSubmit
}: {
  type: SimulationIncomeType;
  accounts: Account[];
  form: SimulationIncomeForm;
  isEditing: boolean;
  errors: FieldErrors;
  onChange: (form: SimulationIncomeForm) => void;
  onCancelEdit: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const isMonthly = type === "monthly";
  const amountKrw = Number(normalizeNumberFields({ amount: form.amount }, { amount: "금액" }).form.amount);
  const account = form.accountId ? accounts.find((item) => item.id === form.accountId) ?? null : null;
  const dateText = isMonthly
    ? form.repeatsIndefinitely
      ? `${form.startDate || "시작일"}부터 계속`
      : `${form.startDate || "시작일"}~${form.endDate || "종료일"}`
    : form.startDate || "입금일";
  const availabilityText =
    form.availability === "immediate"
      ? "즉시 현금화 가능"
      : form.availability === "unlock_date"
        ? `${form.unlockDate || "해제일"} 이후 가능`
        : "기간 내 현금화 불가";

  return (
    <form className="simulationForm" noValidate onSubmit={onSubmit}>
      <TextInput
        label="이름"
        status={errorStatus(errors[`${type}Name`])}
        htmlName={`${type}Name`}
        placeholder={isMonthly ? "예: 월급" : "예: 성과급"}
        value={form.name}
        onChange={(value) => onChange({ ...form, name: value })}
      />
      <TextInput
        label="금액 (원)"
        status={errorStatus(errors[`${type}Amount`])}
        htmlName={`${type}Amount`}
        inputMode="numeric"
        value={form.amount}
        onChange={(value) => onChange({ ...form, amount: value })}
      />
      <DateField
        label={isMonthly ? "시작일" : "입금일"}
        error={errors[`${type}StartDate`]}
        value={form.startDate}
        onChange={(value) => onChange({ ...form, startDate: value })}
      />
      <Selector
        label="입금 계좌"
        htmlName={`${type}Account`}
        placeholder="계좌 제한 없음"
        hasClear
        value={form.accountId || null}
        options={accounts
          .filter((item) => !item.archivedAt || item.id === form.accountId)
          .map((item) => ({
            value: item.id,
            label: item.liquidityRestricted && item.liquidityUnlockDate ? `${item.name} · ${item.liquidityUnlockDate} 이후` : item.name
          }))}
        onChange={(value) => onChange({ ...form, accountId: value ?? "" })}
      />
      {isMonthly && (
        <>
          <CheckboxInput
            label="계속 반복"
            htmlName={`${type}RepeatsIndefinitely`}
            value={form.repeatsIndefinitely}
            onChange={(checked) => onChange({ ...form, repeatsIndefinitely: checked })}
          />
          {!form.repeatsIndefinitely && (
            <DateField
              label="종료일"
              error={errors.monthlyEndDate}
              value={form.endDate}
              onChange={(value) => onChange({ ...form, endDate: value })}
            />
          )}
        </>
      )}
      <Selector
        label="현금화 시점"
        htmlName={`${type}Availability`}
        value={form.availability}
        options={[
          { value: "immediate", label: "즉시 현금화 가능" },
          { value: "unlock_date", label: "특정 날짜 이후 가능" },
          { value: "unavailable", label: "기간 내 현금화 불가" }
        ]}
        onChange={(value) => onChange({ ...form, availability: value as SimulationAvailability })}
      />
      {form.availability === "unlock_date" && (
        <DateField
          label="해제일"
          error={errors[`${type}UnlockDate`]}
          value={form.unlockDate}
          onChange={(value) => onChange({ ...form, unlockDate: value })}
        />
      )}
      <TextInput label="메모" htmlName={`${type}Note`} value={form.note} onChange={(value) => onChange({ ...form, note: value })} />
      <div className="simulationFormPreview">
        <span>반영 미리보기</span>
        <strong>{Number.isFinite(amountKrw) && amountKrw > 0 ? formatKrw(amountKrw) : "금액 입력 필요"}</strong>
        <small>
          {dateText} · {account?.name ?? "계좌 제한 없음"} · {availabilityText}
        </small>
      </div>
      <FormError message={errors.simulationForm} />
      <div className="simulationFormActions">
        {isEditing && (
          <Button label="취소" variant="secondary" onClick={onCancelEdit} />
        )}
        <Button
          type="submit"
          variant="primary"
          label={isEditing ? "수정" : "추가"}
          icon={isEditing ? <Pencil size={17} /> : <Plus size={17} />}
        />
      </div>
    </form>
  );
}

function SimulationIncomeList({
  accountById,
  incomes,
  editingIncomeId,
  onEdit,
  onRemove
}: {
  accountById: Map<string, Account>;
  incomes: SimulationIncome[];
  editingIncomeId: string | null;
  onEdit: (income: SimulationIncome) => void;
  onRemove: (id: string) => void;
}) {
  if (incomes.length === 0) {
    return <span className="emptyText">등록된 예상 수입이 없습니다.</span>;
  }

  return (
    <div className="simulationIncomeList">
      {incomes.map((income) => (
        <article className={editingIncomeId === income.id ? "simulationIncomeItem editing" : "simulationIncomeItem"} key={income.id}>
          <div>
            <strong>{income.name}</strong>
            <span>{simulationIncomeMeta(income, accountById)}</span>
            {income.note && <small>{income.note}</small>}
          </div>
          <b>{formatKrw(income.amountKrw)}</b>
          <div className="simulationIncomeActions">
            <IconButton label={`${income.name} 수정`} icon={<Pencil size={16} />} variant="ghost" onClick={() => onEdit(income)} />
            <IconButton
              label={`${income.name} 삭제`}
              icon={<Trash2 size={16} />}
              variant="ghost"
              onClick={() => onRemove(income.id)}
            />
          </div>
        </article>
      ))}
    </div>
  );
}
