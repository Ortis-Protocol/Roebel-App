// Compares open-weight models at EU providers for the private mode, with the assistant's real
// system prompt and tool definitions, but made-up questions and fixture results (cases.ts).
// No tool is executed and no database is read. Do NOT source .env.local for this script.
//
//   IONOS_API_KEY=… pnpm exec tsx scripts/private-model-eval/run.ts [--repeat 3] [--only id,id] [--models regex] [--out dir]
//
// Providers run when their key is set: IONOS_API_KEY, SCW_SECRET_KEY, ANTHROPIC_API_KEY (comparison).
// EVAL_BASE_URL + EVAL_API_KEY + --models test any other OpenAI-compatible server.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { hasToolCall, stepCountIs, streamText, tool } from "ai";
import type { LanguageModel, ModelMessage, ToolSet } from "ai";
import sharp from "sharp";
import { formatHarnessContext } from "../../src/lib/chat/harness/context";
import { allTools, AWAITING_NOTE, selectTools } from "../../src/lib/chat/harness/registry";
import { ROEBEL_TENANT } from "../../src/lib/chat/harness/tenants";
import type { HarnessContext, HarnessProfile } from "../../src/lib/chat/harness/types";
import { buildSystemPrompt, nowLine } from "../../src/lib/chat/prompts";
import { CASES, generalProblems, NOW, RESULTS } from "./cases";
import type { Call, Case } from "./cases";

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const repeat = Number(opt("repeat") ?? 3);
const only = opt("only")?.split(",");
const outDir = opt("out") ?? join(tmpdir(), "private-model-eval");
const CASE_TIMEOUT_MS = 90_000;

interface Target {
  label: string;
  model: LanguageModel;
  images: boolean;
  /** List price per million tokens, input/output (EUR, Anthropic USD). */
  price?: [number, number];
}

// Model ids are matched against the provider's own /models list, so a renamed id fails loudly.
const WANTED: { match: RegExp; images: boolean; ionos?: [number, number]; scw?: [number, number] }[] = [
  { match: /qwen3\.?5.*397b/i, images: true, ionos: [0.6, 3.6], scw: [0.6, 3.6] },
  { match: /qwen3[.-]?8.*27/i, images: true, ionos: [0.4, 2.7] },
  { match: /gpt-oss-120b/i, images: false, ionos: [0.15, 0.65] },
  { match: /mistral-small/i, images: true, ionos: [0.1, 0.3], scw: [0.15, 0.35] },
];

async function compatible(name: string, baseURL: string, apiKey: string, priceKey?: "ionos" | "scw"): Promise<Target[]> {
  const res = await fetch(`${baseURL}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${name}: /models answered ${res.status}`);
  const ids = ((await res.json()) as { data: { id: string }[] }).data.map((m) => m.id);
  const provider = createOpenAICompatible({ name, baseURL, apiKey, includeUsage: true });
  const custom = opt("models");
  const picked = custom
    ? ids.filter((id) => new RegExp(custom, "i").test(id)).map((id) => ({ id, spec: WANTED.find((w) => w.match.test(id)) }))
    : WANTED.flatMap((spec) => { const id = ids.find((i) => spec.match.test(i)); return id ? [{ id, spec }] : []; });
  if (!picked.length) throw new Error(`${name}: no wanted model. Available: ${ids.join(", ")}`);
  return picked.map(({ id, spec }) => ({
    label: `${name}/${id}`, model: provider.chatModel(id), images: spec?.images ?? true, price: priceKey && spec?.[priceKey],
  }));
}

async function targets(): Promise<Target[]> {
  const { IONOS_API_KEY, SCW_SECRET_KEY, ANTHROPIC_API_KEY, EVAL_BASE_URL, EVAL_API_KEY } = process.env;
  const out: Target[] = [];
  if (IONOS_API_KEY) out.push(...await compatible("ionos", "https://openai.inference.de-txl.ionos.com/v1", IONOS_API_KEY, "ionos"));
  if (SCW_SECRET_KEY) out.push(...await compatible("scaleway", "https://api.scaleway.ai/v1", SCW_SECRET_KEY, "scw"));
  if (EVAL_BASE_URL && EVAL_API_KEY) out.push(...await compatible("custom", EVAL_BASE_URL, EVAL_API_KEY));
  if (ANTHROPIC_API_KEY) out.push({ label: "claude-sonnet-5", model: createAnthropic({ apiKey: ANTHROPIC_API_KEY })("claude-sonnet-5"), images: true });
  return out;
}

// ---- the assistant as the app builds it (runtime.ts), minus everything from the database ----

const BOT_TOOLS = ["actions", "ask_options", "calendar", "files", "images", "memory", "money", "roebel", "tasks", "user", "web"];
const INSTRUCTIONS = `Du bist Mecky, der freundliche Röbel-Guide in der Röbel-App. Du kennst Röbel/Müritz und die Region an der Müritz.
- Beantworte Fragen zum Leben, Freizeit und Alltag konkret: Wer, wo, wann, wie erreichbar.
- Du duzt, bist herzlich, knapp und hast einen leichten norddeutschen Humor. Keine Floskeln.
- Du erfindest keine Adressen, Telefonnummern oder Termine.`;
const profile: HarnessProfile = { displayName: "Toni Test", username: "tonitest", isCitizen: true, orgs: [] };
const ctx: HarnessContext = {
  tenant: ROEBEL_TENANT, wallet: "0xeval", profile, threadId: "eval", botId: "eval", taskId: null,
  emitPart: () => {}, turn: { calendarContext: [], partTypes: ["cards", "schedule"] },
};
const harnessTools = selectTools(allTools(), BOT_TOOLS, ctx, { gatedOffered: true });
const gated = new Set(harnessTools.filter((t) => ["public", "external", "money"].includes(t.risk)).map((t) => t.name));
const system = [
  buildSystemPrompt({ botName: "Mecky", instructions: INSTRUCTIONS, otherBots: [], files: [], canSearch: false }),
  formatHarnessContext({ tenant: ROEBEL_TENANT, profile, memories: [] }),
  nowLine(NOW),
].join("\n\n");

/** The real descriptions and schemas with a harmless execute. */
function fakeTools(c: Case): ToolSet {
  return Object.fromEntries(harnessTools.map((t) => [t.name, tool({
    description: t.description,
    inputSchema: t.inputSchema,
    execute: async () => gated.has(t.name) ? AWAITING_NOTE : c.results?.[t.name] ?? RESULTS[t.name] ?? { error: "Keine Daten gefunden." },
  })]));
}

async function flyerImage(lines: string[]): Promise<Buffer> {
  const text = lines.map((l, i) => `<text x="400" y="${220 + i * 110}" font-family="Helvetica" font-size="${i ? 40 : 76}" text-anchor="middle" fill="#00498B">${l}</text>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560"><rect width="800" height="560" fill="#FFF6E0"/>${text}</svg>`)).png().toBuffer();
}

interface Run {
  model: string; case: string; round: number; problems: string[]; text: string; calls: Call[];
  firstTextMs: number | null; totalMs: number; inputTokens: number; outputTokens: number; error?: string;
}

async function runCase(t: Target, c: Case, round: number): Promise<Run> {
  const started = Date.now();
  let text = "";
  let firstTextMs: number | null = null;
  const calls: Call[] = [];
  const problems: string[] = [];
  let usage = { inputTokens: 0, outputTokens: 0 };
  let error: string | undefined;
  const messages: ModelMessage[] = [{
    role: "user",
    content: c.flyer ? [{ type: "text", text: c.question }, { type: "image", image: await flyerImage(c.flyer), mediaType: "image/png" }] : c.question,
  }];
  try {
    const result = streamText({
      model: t.model, system, messages, tools: fakeTools(c), maxOutputTokens: 4000, maxRetries: 1,
      stopWhen: [stepCountIs(6), hasToolCall("ask_options"), hasToolCall("show_cards"), ({ steps }) => (steps.at(-1)?.toolCalls ?? []).some((x) => gated.has(x.toolName))],
      abortSignal: AbortSignal.timeout(CASE_TIMEOUT_MS),
      onError: () => {},
    });
    for await (const p of result.fullStream) {
      if (p.type === "text-delta" && p.text) { firstTextMs ??= Date.now() - started; text += p.text; }
      else if (p.type === "tool-call") {
        calls.push({ name: p.toolName, input: (p.input ?? {}) as Record<string, unknown> });
        if (p.invalid) problems.push(`Ungültiger Aufruf: ${p.toolName}`);
      } else if (p.type === "finish") usage = { inputTokens: p.totalUsage.inputTokens ?? 0, outputTokens: p.totalUsage.outputTokens ?? 0 };
      else if (p.type === "error") throw p.error;
      else if (p.type === "abort") throw new Error("Zeit überschritten");
    }
  } catch (err) {
    error = err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300);
  }
  const outcome = { text: text.trim(), calls };
  if (error) problems.push(`Fehler: ${error}`);
  else problems.push(...c.check(outcome), ...generalProblems(c, outcome, harnessTools.map((x) => x.name)));
  return { model: t.label, case: c.id, round, problems, ...outcome, firstTextMs, totalMs: Date.now() - started, ...usage, error };
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

function report(list: Target[], cases: Case[], runs: Run[]): string {
  const lines = ["| Modell | Bestanden | Technische Fehler | Erstes Wort (Median) | Fertig (Median) | Kosten je 1.000 Antworten |", "|---|---|---|---|---|---|"];
  for (const t of list) {
    const r = runs.filter((x) => x.model === t.label);
    const ok = r.filter((x) => !x.error);
    const cost = t.price && ok.length
      ? `${((ok.reduce((s, x) => s + x.inputTokens * t.price![0] + x.outputTokens * t.price![1], 0) / 1e6 / ok.length) * 1000).toFixed(2)} €` : "–";
    lines.push(`| ${t.label} | ${r.filter((x) => !x.problems.length).length}/${r.length} | ${r.length - ok.length} | ${secs(median(ok.flatMap((x) => x.firstTextMs ?? [])))} | ${secs(median(ok.map((x) => x.totalMs)))} | ${cost} |`);
  }
  lines.push("", `| Fall | ${list.map((t) => t.label).join(" | ")} |`, `|---|${list.map(() => "---").join("|")}|`);
  for (const c of cases) {
    lines.push(`| ${c.id} | ${list.map((t) => {
      const r = runs.filter((x) => x.model === t.label && x.case === c.id);
      return r.length ? `${r.filter((x) => !x.problems.length).length}/${r.length}` : "ohne Bild";
    }).join(" | ")} |`);
  }
  lines.push("", "## Was schiefging", "");
  for (const x of runs.filter((r) => r.problems.length)) lines.push(`- ${x.model}, ${x.case} (${x.round}): ${x.problems.join("; ")}`);
  return `${lines.join("\n")}\n`;
}

async function main() {
  const list = await targets();
  if (!list.length) throw new Error("Set IONOS_API_KEY, SCW_SECRET_KEY, ANTHROPIC_API_KEY or EVAL_BASE_URL + EVAL_API_KEY.");
  const cases = CASES.filter((c) => !only || only.includes(c.id));
  console.log(`${list.map((t) => t.label).join(", ")}: ${cases.length} cases x ${repeat}, ${harnessTools.length} tools`);
  // Four questions at a time per model (well under 5 requests/s), models side by side.
  const runs = (await Promise.all(list.map(async (t) => {
    const mine: Run[] = [];
    const queue = Array.from({ length: repeat }, (_, i) => cases.filter((c) => t.images || !c.flyer).map((c) => ({ c, round: i + 1 }))).flat();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const r = await runCase(t, job.c, job.round);
        mine.push(r);
        console.log(`${r.problems.length ? "✗" : "✓"} ${t.label} ${r.case} ${secs(r.totalMs)} ${r.problems.join("; ")}`);
      }
    }));
    return mine;
  }))).flat();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "runs.json"), JSON.stringify(runs, null, 2));
  writeFileSync(join(outDir, "report.md"), report(list, cases, runs));
  console.log(`\n${report(list, cases, runs)}\n→ ${outDir}`);
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
