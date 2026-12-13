import { describe, expect, it } from "vitest";
import { buyTransactionPayload, checkAssetForm, formForHeldAsset, heldByName, isTickerMissing } from "./assetPayload";
import { emptyAssetForm } from "./model";
import type { AssetPosition } from "./types";

const form = { ...emptyAssetForm, accountId: "a", name: "Asset", averageCost: "100", quantity: "1", valuationDate: "2026-01-01" };

describe("trade form", () => {
  it("refuses a date that has not come yet", () => {
    expect(checkAssetForm("buy", form, false).errors).toEqual({});
    expect(checkAssetForm("buy", { ...form, valuationDate: "2999-01-01" }, false).errors).toHaveProperty("valuationDate");
  });

  it("misses the ticker of stocks and bonds only", () => {
    expect((["stock", "dividend", "bond", "cash", "savings", "real_estate"] as const).filter((type) => isTickerMissing({ ...form, type }))).toEqual(["stock", "dividend", "bond"]);
    expect(isTickerMissing({ ...form, ticker: "AAPL" })).toBe(false);
  });

  it("finds what is held under a typed name, first the one with a ticker", () => {
    const positions = [{ name: "Fadu", ticker: null }, { name: "Fadu", ticker: "440110.KQ" }, { name: "Bond 2704", ticker: null }] as AssetPosition[];
    expect(heldByName({ ...form, name: " fadu " }, positions)?.ticker).toBe("440110.KQ");
    expect(heldByName({ ...form, name: "Bond 2704" }, positions)?.ticker).toBeNull();
    expect(heldByName({ ...form, name: "Other" }, positions)).toBeUndefined();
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
