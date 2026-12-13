import { describe, expect, it } from "vitest";
import { buyTransactionPayload, checkAssetForm, formForHeldAsset } from "./assetPayload";
import { emptyAssetForm } from "./model";
import type { AssetPosition } from "./types";

const form = { ...emptyAssetForm, accountId: "a", name: "Asset", averageCost: "100", quantity: "1", valuationDate: "2026-01-01" };

describe("trade form", () => {
  it("refuses a date that has not come yet", () => {
    expect(checkAssetForm("buy", form, false).errors).toEqual({});
    expect(checkAssetForm("buy", { ...form, valuationDate: "2999-01-01" }, false).errors).toHaveProperty("valuationDate");
  });

  it("buys a house whole, without asking for a quantity", () => {
    const { form: checked, errors } = checkAssetForm("buy", { ...form, type: "real_estate", quantity: "", averageCost: "1,000", fee: "30" }, false);
    expect(errors).toEqual({});
    expect(buyTransactionPayload(checked)).toMatchObject({ quantity: 1, price: 1000, currentValue: 1000, fee: 30, creditCash: true });
  });

  it("starts another purchase of a held stock with everything but price and quantity", () => {
    const position = { accountId: "b", type: "stock", name: "Apple", market: "us", ticker: "AAPL", currency: "USD", currentValue: 200, positionKey: "k", lotIds: ["1"] } as AssetPosition;
    expect(formForHeldAsset("buy", emptyAssetForm, position)).toMatchObject({ accountId: "b", name: "Apple", ticker: "AAPL", currency: "USD", currentValue: "200", quantity: "", averageCost: "" });
  });
});
