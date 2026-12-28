/**
 * Copies the client ESM bundle of the installed @ortis-protocol/miniapp-sdk into
 * public/sdk/ so the web app self-hosts the SDK for single-file mini apps.
 * Run after bumping the SDK version in package.json; the copies are checked in.
 * `--check` changes nothing and exits 1 when a copy or the AI builder's pin is stale.
 *
 * Served as:
 *   https://www.roebel.app/sdk/miniapp-sdk.mjs          (latest alias)
 *   https://www.roebel.app/sdk/miniapp-sdk-<ver>.mjs    (pinned)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = join(webDir, "node_modules", "@ortis-protocol", "miniapp-sdk");
const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const built = join(pkgDir, "dist", "index.js");
const outDir = join(webDir, "public", "sdk");
const names = [`miniapp-sdk-${version}.mjs`, "miniapp-sdk.mjs"];

if (process.argv.includes("--check")) {
  const problems = [];
  const prompt = readFileSync(join(webDir, "src/lib/miniapp/ai/htmlPrompt.ts"), "utf8");
  const pinned = prompt.match(/export const SDK_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1];
  if (pinned !== version) problems.push(`htmlPrompt.ts SDK_VERSION is ${pinned ?? "missing"}, installed SDK is ${version}`);
  for (const name of names) {
    const file = join(outDir, name);
    if (!existsSync(file)) problems.push(`${name} is missing in public/sdk: run sync-sdk`);
    else if (!readFileSync(file).equals(readFileSync(built))) problems.push(`${name} differs from the installed SDK: run sync-sdk`);
  }
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}

mkdirSync(outDir, { recursive: true });
for (const name of names) copyFileSync(built, join(outDir, name));
console.log(`synced @ortis-protocol/miniapp-sdk ${version} -> public/sdk/{${names.join(", ")}}`);
