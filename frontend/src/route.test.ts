import { describe, expect, it } from "vitest";
import { parseRoute } from "./route";

describe("parseRoute", () => {
  it("reads the tab and view, and falls back when either is unknown", () => {
    expect(parseRoute("#trades/tax")).toEqual({ tab: "trades", view: "tax" });
    expect(parseRoute("#trades/nope")).toEqual({ tab: "trades", view: "record" });
    expect(parseRoute("#accounts")).toEqual({ tab: "overview", view: "" });
    expect(parseRoute("#toString")).toEqual({ tab: "overview", view: "" });
    expect(parseRoute("")).toEqual({ tab: "overview", view: "" });
  });
});
