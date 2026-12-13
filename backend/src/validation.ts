import type { ZodError } from "zod";

const fieldLabels: Record<string, string> = {
  accountId: "계좌",
  name: "이름",
  type: "분류",
  market: "시장",
  currency: "통화",
  quantity: "수량",
  averageCost: "매수 단가",
  price: "단가",
  amount: "금액",
  currentValue: "현재가·평가액",
  transactionDate: "거래일",
  valuationDate: "매수일",
  purchaseFxRateToKrw: "매수 환율",
  fxRateToKrw: "환율",
  liquidFrom: "매도 가능일",
  maturityDate: "만기일",
  maturityAmount: "만기 상환금액",
  maturityCurrency: "상환 통화",
  maturityFxRateToKrw: "상환 환율",
  liquidityUnlockDate: "해지 가능일",
  cashKrw: "원화 현금",
  cashUsd: "달러 현금",
  amountKrw: "금액",
  startDate: "시작일",
  endDate: "종료일",
  unlockDate: "해제일",
  fee: "수수료·세금",
  date: "날짜",
  receivedAmount: "받은 금액"
};

export function validationMessage(error: ZodError): string {
  const messages = error.issues.map((issue) =>
    issue.code === "custom" && issue.message !== "Invalid input" ? issue.message : `${fieldLabels[String(issue.path.at(-1))] ?? "입력값"}: 값을 확인해 주세요.`
  );
  return [...new Set(messages)].join(" ");
}
