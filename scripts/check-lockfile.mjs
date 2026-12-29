// Fails when a pnpm lockfile fetches a package over SSH. Vercel and CI have no SSH key, so such a
// lockfile installs on a developer machine but breaks every deploy (2026-12-28: zksync-telemetry).
// Usage: node scripts/check-lockfile.mjs [file ...]   (default: every tracked pnpm-lock.yaml)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SSH = /(?<![\w-])git@[a-z][\w-]*(?:\.[\w-]+)+[:/]|git\+ssh:|ssh:\/\//i;

const args = process.argv.slice(2);
const files = args.length
  ? args
  : execFileSync('git', ['ls-files', 'pnpm-lock.yaml', '**/pnpm-lock.yaml'], { encoding: 'utf8' }).split('\n').filter(Boolean);
if (!files.length) {
  console.error('No pnpm-lock.yaml found.');
  process.exit(1);
}

let bad = 0;
for (const file of files) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (!SSH.test(line)) return;
    bad++;
    const where = process.env.GITHUB_ACTIONS ? `::error file=${file},line=${i + 1}::` : `${file}:${i + 1}: `;
    console.error(`${where}package is fetched over SSH: ${line.trim()}`);
  });
}
if (bad) {
  console.error('\nVercel cannot install this. Restore the https://codeload.github.com/... entries, e.g. from the');
  console.error('last good commit: git checkout <commit> -- pnpm-lock.yaml && pnpm install');
  process.exit(1);
}
console.log(`OK, no SSH packages in ${files.join(', ')}`);
