import {
  applyAmountKey,
  formatAmountDisplay,
  parseAmount,
} from "../amount-input";

describe("applyAmountKey", () => {
  it("appends digits and drops a leading zero", () => {
    expect(applyAmountKey("", "5")).toEqual({ kind: "ok", value: "5" });
    expect(applyAmountKey("0", "7")).toEqual({ kind: "ok", value: "7" });
    expect(applyAmountKey("12", "3")).toEqual({ kind: "ok", value: "123" });
  });

  it("adds one comma, prefixed by 0 when empty", () => {
    expect(applyAmountKey("", ",")).toEqual({ kind: "ok", value: "0," });
    expect(applyAmountKey("4,", ",").kind).toBe("rejected");
    expect(applyAmountKey("4", ",", { decimals: 0 }).kind).toBe("rejected");
  });

  it("limits decimals", () => {
    expect(applyAmountKey("4,5", "0")).toEqual({ kind: "ok", value: "4,50" });
    expect(applyAmountKey("4,50", "1").kind).toBe("rejected");
  });

  it("refuses values above max and keeps the old value", () => {
    expect(applyAmountKey("10", "0", { max: 50 })).toEqual({
      kind: "over-max",
      value: "10",
    });
    expect(applyAmountKey("5", "0", { max: 50 })).toEqual({ kind: "ok", value: "50" });
  });

  it("deletes the last character", () => {
    expect(applyAmountKey("12,3", "back")).toEqual({ kind: "ok", value: "12," });
    expect(applyAmountKey("", "back")).toEqual({ kind: "ok", value: "" });
  });
});

describe("formatAmountDisplay / parseAmount", () => {
  it("groups thousands with dots and keeps the comma", () => {
    expect(formatAmountDisplay("")).toBe("0");
    expect(formatAmountDisplay("1234567")).toBe("1.234.567");
    expect(formatAmountDisplay("1234,")).toBe("1.234,");
    expect(formatAmountDisplay("1234,56")).toBe("1.234,56");
  });

  it("parses the raw value", () => {
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("1234,56")).toBe(1234.56);
  });
});
