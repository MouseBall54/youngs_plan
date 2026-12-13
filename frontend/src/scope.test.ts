import { describe, expect, it } from "vitest";
import { scopeKey, scopeTitle } from "./format";
import type { AssetType } from "./types";

const held: AssetType[] = ["stock", "real_estate", "cash", "bond", "dividend"];

describe("asset scope", () => {
  it("recognizes a ready-made pick, whatever the order and the types not held", () => {
    expect(scopeKey([], held)).toBe("all");
    expect(scopeKey(["cash", "bond", "dividend", "stock"], held)).toBe("financial");
    expect(scopeKey(["real_estate"], held)).toBe("fixed");
  });

  it("names any other pick by its types", () => {
    expect(scopeKey(["stock", "dividend", "cash"], held)).toBeNull();
    expect(scopeTitle(["stock", "cash"], held)).toBe("주식·현금");
    expect(scopeTitle(["stock", "dividend"], held)).toBe("주식·배당주");
  });
});
