import { Fragment } from "react";
import { type CurrencyAmounts, type CurrencyAmountFormat, currencyParts } from "./currencySummary";
import { gainClass } from "./format";

/** Dollars and won side by side, each gain in its own colour. */
export function CurrencyAmount({ amounts, ...format }: { amounts: CurrencyAmounts } & CurrencyAmountFormat) {
  return (
    <span className="currencyAmount">
      {currencyParts(amounts, format).map((part, index) => (
        <Fragment key={part.currency}>
          {index > 0 && <span className="currencyAmountDivider">·</span>}
          <span className={format.signed ? gainClass(part.value) : ""}>{part.text}</span>
        </Fragment>
      ))}
    </span>
  );
}
