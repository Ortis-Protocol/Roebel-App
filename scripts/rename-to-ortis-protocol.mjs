#!/usr/bin/env node
// One-off codemod: Netizen protocol naming -> Ortis Protocol (decision 2026-12-18).
// Idempotent. Re-run it on a feature branch after merging main, then `pnpm install`.
//
//   node scripts/rename-to-ortis-protocol.mjs
//
// Renames: package scope @netizen-labs/* -> @ortis-protocol/*, spec prefix NSP-n -> OSP-n.
// Deliberately NOT renamed, because they are stored or on the wire:
//   - the signed string "Netizen Nostr-Identität v1" (derives every citizen's Nostr key)
//   - the manifest key "nsp", *.netizen.json file names, the `netizen` CLI command
//   - the DB column nostr_stage_ledger.nsp12_stage
//   - Nostr tag values such as "netizen_account" and the `netizen:*` OIDC claims
//   - spec file names (…-nsp12-…-design.md), so existing links keep working
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

// Also skipped: deployed contract sources (verified byte-for-byte), applied migrations,
// deployment records and node manifests (their content may be hashed or anchored).
// apps/mini-apps/roebel-data installs the SDK 0.1.0 published on npm as @netizen-labs/miniapp-sdk
// (the workspace copy is 0.5.0); it stays on that until the new scope is published.
const SKIP = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$|^scripts\/rename-to-ortis-protocol\.mjs$|^CLAUDE\.md$|\.sol$|^supabase\/migrations\/|\/deployments\/|\.netizen\.json$|^apps\/mini-apps\/roebel-data\//;
const RULES = [
  [/@netizen-labs\//g, "@ortis-protocol/"],
  [/Netizen Stack Proposal/g, "Ortis Specification Proposal"],
  [/\bNSP-(\d)/g, "OSP-$1"],
  [/\bNSP(\d+)_/g, "OSP$1_"],
  [/\bnsp12(StageFor|TransitionsBetween)\b/g, "osp12$1"],
  [/\bNSP(s?)\b/g, "OSP$1"],
];

const files = execSync("git ls-files -z", { maxBuffer: 1 << 28 }).toString().split("\0").filter(Boolean);
let changed = 0;
for (const f of files) {
  if (SKIP.test(f)) continue;
  let buf;
  try { buf = readFileSync(f); } catch { continue; }
  if (buf.includes(0)) continue; // binary
  const before = buf.toString("utf8");
  let after = before;
  for (const [re, to] of RULES) after = after.replace(re, to);
  if (after !== before) { writeFileSync(f, after); changed++; }
}
console.log(`renamed in ${changed} files`);
