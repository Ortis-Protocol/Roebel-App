import { describe, expect, it } from "vitest";
import { HOME, inPlace, isServed, placeOf, placeTags, PLACES } from "../src/lib/place";
import { figure } from "../src/lib/townData";

const buechen = PLACES.find((p) => p.name === "Büchen")!;
const post = (tags: string[][] = []) => ({ kind: 1, tags });

describe("places (OSP-18)", () => {
  it("writes the label the filter reads, and none at home", () => {
    expect(placeTags(HOME)).toEqual([]);
    expect(placeOf(placeTags(buechen))).toBe(buechen.ags);
  });
  it("shows a post in its own place only", () => {
    expect(inPlace(post(placeTags(buechen)), buechen)).toBe(true);
    expect(inPlace(post(placeTags(buechen)), HOME)).toBe(false);
    expect(inPlace(post(), HOME)).toBe(true);
    expect(inPlace(post(), buechen)).toBe(false);
  });
  it("treats two labels as none", () => {
    expect(placeOf([["l", "01053020", "de.ags"], ["l", "12064472", "de.ags"]])).toBe(HOME.ags);
    expect(placeOf([["l", "01053020", "other"]])).toBe(HOME.ags);
  });
  it("keeps replies, reactions and profiles everywhere, and everything on another node", () => {
    expect(inPlace(post([["e", "x"]]), buechen)).toBe(true);
    expect(inPlace({ kind: 0, tags: [] }, buechen)).toBe(true);
    expect(inPlace(post(), null)).toBe(true);
  });
  it("offers writing only where the node serves the place", () => {
    expect(isServed(buechen)).toBe(true);
    expect(isServed({ ags: "02000000", name: "Hamburg" })).toBe(false);
  });
  it("formats figures in German", () => {
    expect(figure(9.9015, "%")).toBe("9,9 %");
    expect(figure(492.7, "per 1000 inhabitants")).toBe("493 je 1.000 Einwohner");
  });
});
