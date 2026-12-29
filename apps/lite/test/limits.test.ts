import { expect, it } from "vitest";
import { charsLeft, POST_LIMIT } from "../src/lib/limits";

it("allows exactly 500 characters in a post and ignores outer whitespace", () => {
  expect(charsLeft("a".repeat(500), POST_LIMIT)).toBe(0);
  expect(charsLeft("a".repeat(501), POST_LIMIT)).toBe(-1);
  expect(charsLeft(`  ${"a".repeat(500)}\n`, POST_LIMIT)).toBe(0);
});
