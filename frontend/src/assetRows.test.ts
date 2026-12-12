import { describe, expect, it } from "vitest";
import { sortAssetRows } from "./assetRows";
import { formatPercent, formatSignedPercent } from "./format";
import type { AssetValuation } from "./types";

describe("sortAssetRows", () => {
  const row = (name: string, valueKrw: number, gainKrw: number, gainRate: number | null) => ({ name, valueKrw, gainKrw, gainRate }) as AssetValuation;
  const rows = [row("small winner", 10, 5, 100), row("big loser", 100, -50, -33), row("middle", 50, 10, 25), row("no rate", 70, 0, null)];
  const names = (sort: Parameters<typeof sortAssetRows>[1]) => sortAssetRows(rows, sort).map((item) => item.name);

  it("orders by the chosen figure and leaves the input alone", () => {
    expect(names("value")).toEqual(["big loser", "no rate", "middle", "small winner"]);
    expect(names("gain")).toEqual(["middle", "small winner", "no rate", "big loser"]);
    expect(names("loss")[0]).toBe("big loser");
    expect(names("rate")).toEqual(["small winner", "middle", "big loser", "no rate"]);
    expect(rows[0].name).toBe("small winner");
  });
});

it("shows a tiny change as 0%, without a sign", () => {
  expect([formatPercent(-0.03), formatSignedPercent(0.03), formatSignedPercent(-0.03)]).toEqual(["0%", "0%", "0%"]);
  expect([formatPercent(-68.45), formatSignedPercent(9.44), formatPercent(null)]).toEqual(["-68.4%", "+9.4%", "-"]);
});
