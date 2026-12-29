import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** "Rules for this app" in the README, as far as a machine can check them. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => ({ name: `src/${f}`, text: readFileSync(join(root, "src", f), "utf8") }));
files.push({ name: "index.html", text: readFileSync(join(root, "index.html"), "utf8") });
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const offenders = (pattern: RegExp) => files.filter((f) => pattern.test(f.text)).map((f) => f.name);

describe("rules", () => {
  it("found the source", () => expect(files.length).toBeGreaterThan(10));
  it("uses no private backend", () => {
    expect(offenders(/supabase\.co|roebel\.app\/api|ortis\.app\/api/i)).toEqual([]);
    expect(Object.keys(pkg.dependencies).filter((d) => /supabase|thirdweb|firebase|posthog|sentry/i.test(d))).toEqual([]);
  });
  it("never renders record content as HTML", () => expect(offenders(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML/)).toEqual([]));
  it("loads no third-party script, style or font", () => expect(offenders(/<script[^>]+src="https?:|<link[^>]+href="https?:|@import\s+(url\()?["']?https?:|url\(["']?https?:/)).toEqual([]));
  it("reads events only through the verified client", () => expect(offenders(/fetch\([^)]*\/events/)).toEqual([]));
  it("has no drop shadows", () => expect(offenders(/box-shadow|drop-shadow\(/)).toEqual([]));
});
