import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ReceiptText } from "lucide-react";
import { fetchOverseasTax } from "./api";
import { formatDisplayDate, formatFxRate, formatKrw, formatQuantity, formatSignedKrw, gainClass } from "./format";
import { gainIfSold, heldQuantity, lossPositions, planLosses, sharesToLose, taxDeductionKrw, taxOn } from "./overseasTax";
import type { OverseasTax, OverseasTaxPerson, Summary } from "./types";
import { PanelTitle } from "./ui";

/** What each person owes on US stocks sold this year, and how far selling at a loss would lower it. */
export function OverseasTaxPanel({ summary }: { summary: Summary }) {
  const [tax, setTax] = useState<OverseasTax | null>(null);
  const [error, setError] = useState("");
  const year = summary.date.slice(0, 4);

  // The summary is new whenever trades or prices change.
  useEffect(() => {
    let isCurrent = true;
    setError("");
    fetchOverseasTax(year)
      .then((result) => isCurrent && setTax(result))
      .catch((reason) => isCurrent && setError(reason instanceof Error ? reason.message : "양도소득세를 계산하지 못했습니다."));
    return () => {
      isCurrent = false;
    };
  }, [summary, year]);

  const shown = tax?.year === Number(year) ? tax : null;

  return (
    <article className="insightPanel taxPanel">
      <PanelTitle icon={<ReceiptText />} title={`${year}년 해외주식 양도소득세`} detail="자산 종류 선택과 관계없이 모든 계좌의 미국 주식·ETF를 사람별로 합산합니다." />
      {error && <span className="emptyText" role="alert">{error}</span>}
      {!error && !shown && <span className="emptyText">계산하는 중입니다.</span>}
      {!error && shown && (
        <>
          {shown.people.length === 0 && <span className="emptyText">미국 주식 거래가 없습니다.</span>}
          <div className="taxPeople">
            {shown.people.map((person) => (
              <PersonTax key={person.name} person={person} tax={shown} />
            ))}
          </div>
          <details className="taxBasis">
            <summary>계산 기준</summary>
            <ul>
              <li>매수·매도 대금을 각 결제일의 {shown.isOfficialRate ? "매매기준율" : "시장 환율"}로 환산합니다. 그래서 다른 화면의 실현손익과 조금 다릅니다.</li>
              <li>토스·한국투자 계좌는 이동평균, 나머지는 먼저 산 주식부터 판 것으로 계산합니다. 증권사에서 방식을 바꿨다면 세금이 달라집니다.</li>
              <li>기록한 수수료만 비용으로 뺍니다. 직접 산 채권의 매매차익과 배당은 이 세금의 대상이 아니라 제외합니다.</li>
              <li>계좌 이름의 첫 단어로 사람을 구분합니다. 신고 전에는 증권사의 양도소득세 조회 금액을 확인해 주세요.</li>
            </ul>
          </details>
          {!shown.isOfficialRate && <p className="taxWarning" role="status">매매기준율을 불러오지 못해 시장 환율로 계산했습니다. 실제 세금과 차이가 날 수 있습니다.</p>}
        </>
      )}
    </article>
  );
}

function PersonTax({ person, tax }: { person: OverseasTaxPerson; tax: OverseasTax }) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const realizedKrw = person.sales.reduce((total, sale) => total + sale.gainKrw, 0);
  const { taxableKrw, taxKrw } = taxOn(realizedKrw);
  const candidates = lossPositions(person.positions);

  const largestLossKrw = candidates.reduce((total, position) => total - gainIfSold(position, sharesToLose(position, Infinity)), 0);

  const sold = candidates.map((position) => {
    const text = amounts[position.key] ?? "";
    const quantity = Number(text);
    const isValid = Number.isFinite(quantity) && quantity >= 0 && quantity <= heldQuantity(position);
    return { position, text, isValid, gainKrw: isValid ? gainIfSold(position, quantity) : 0, proceedsKrw: isValid ? quantity * position.priceKrw : 0 };
  });
  const plannedKrw = sold.reduce((total, item) => total + item.gainKrw, 0);
  const proceedsKrw = sold.reduce((total, item) => total + item.proceedsKrw, 0);
  const after = taxOn(realizedKrw + plannedKrw);

  return (
    <section className="taxPerson" aria-label={`${person.name} 양도소득세`}>
      <div className="taxHead">
        <h3>{person.name}</h3>
        <p>
          <span>예상 세금</span>
          <strong>{formatKrw(taxKrw)}</strong>
        </p>
      </div>
      <dl className="taxSteps">
        <div>
          <dt>올해 실현손익</dt>
          <dd className={gainClass(realizedKrw)}>{formatSignedKrw(realizedKrw)}</dd>
        </div>
        <div>
          <dt>기본공제</dt>
          <dd>{formatKrw(taxDeductionKrw)}</dd>
        </div>
        <div className="taxOver">
          <dt>{taxableKrw > 0 ? "공제 초과 (22% 과세)" : "남은 공제"}</dt>
          <dd>{formatKrw(taxableKrw > 0 ? taxableKrw : taxDeductionKrw - Math.max(0, realizedKrw))}</dd>
        </div>
      </dl>

      {taxableKrw > 0 && tax.canStillSell && (
        <details>
          <summary>손실 실현으로 줄이기</summary>
          {candidates.length === 0 ? (
            <span className="emptyText">손실 중인 미국 주식이 없습니다.</span>
          ) : (
            <>
              <p>
                손실을 {formatKrw(taxableKrw)} 실현하면 세금이 없어집니다.
                {largestLossKrw < taxableKrw && ` 지금 실현할 수 있는 손실은 최대 ${formatKrw(largestLossKrw)}이라 세금이 일부 남습니다.`} 미국 {formatDisplayDate(tax.tradeDeadline)} 장(한국 시간 다음 날 새벽)까지 팔아야 올해 손익에 들어갑니다.
                마감일은 증권사마다 다를 수 있으니 공지를 확인하고 여유 있게 파세요.
              </p>
              <Button
                label="세금을 가장 많이 줄이는 수량 채우기"
                variant="secondary"
                onClick={() =>
                  setAmounts(Object.fromEntries(Object.entries(planLosses(person.positions, taxableKrw)).map(([key, quantity]) => [key, String(quantity)])))
                }
              />
              <ul className="taxCandidates">
                {sold.map(({ position, text, isValid, gainKrw }) => {
                  const held = heldQuantity(position);
                  return (
                    <li key={position.key}>
                      <span>
                        <strong>{position.name}</strong>
                        <small>
                          {position.accountName} · {formatQuantity(held)}주 전부 팔면 <span className="taxAmount">{formatSignedKrw(gainIfSold(position, held))}</span>
                        </small>
                      </span>
                      <span className="taxQuantity">
                        <TextInput
                          label={`${position.accountName} ${position.name} 매도 수량`}
                          isLabelHidden
                          inputMode="decimal"
                          placeholder="0주"
                          value={text}
                          status={isValid ? undefined : { type: "error", message: `0~${formatQuantity(held)}주` }}
                          onChange={(value) => setAmounts({ ...amounts, [position.key]: value })}
                        />
                        <b className={gainClass(gainKrw)}>{formatSignedKrw(gainKrw)}</b>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <dl className="taxSteps taxResult" aria-live="polite">
                <div>
                  <dt>매도 금액</dt>
                  <dd>{formatKrw(proceedsKrw)}</dd>
                </div>
                <div>
                  <dt>팔고 난 뒤 공제 초과</dt>
                  <dd>{formatKrw(after.taxableKrw)}</dd>
                </div>
                <div className="taxOver">
                  <dt>팔고 난 뒤 세금</dt>
                  <dd>
                    {formatKrw(after.taxKrw)}
                    {after.taxKrw < taxKrw && <small>{formatKrw(taxKrw - after.taxKrw)} 줄어듦</small>}
                  </dd>
                </div>
              </dl>
              <p>
                현재가와 {formatDisplayDate(tax.rateDate)} 환율 {formatFxRate(tax.rate)} 기준이며 매도 수수료는 넣지 않았습니다. 다시 사면 취득가가 낮아져 나중에 팔 때 이익이 커집니다.
              </p>
            </>
          )}
        </details>
      )}
      {taxableKrw > 0 && !tax.canStillSell && <p className="taxNote">{tax.year}년 손익에 들어가는 매도 기한이 지났습니다.</p>}

      {person.sales.length > 0 && (
        <details>
          <summary>{tax.year}년 매도 {person.sales.length}건</summary>
          <ul className="taxSales">
            {person.sales.map((sale) => (
              <li key={sale.id}>
                <span>
                  <strong>{sale.name}</strong>
                  <small>
                    {sale.accountName} · {formatQuantity(sale.quantity)}주 · {formatDisplayDate(sale.tradeDate)} 매도, {formatDisplayDate(sale.settledOn)} 결제
                  </small>
                </span>
                <b className={gainClass(sale.gainKrw)}>{formatSignedKrw(sale.gainKrw)}</b>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
