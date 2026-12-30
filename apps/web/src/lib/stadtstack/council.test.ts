import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTownCouncil, shapeCouncil } from "./council";
import type { StadtstackResult } from "./client";

const BASE = "https://sessionnet.amt-buechen.de/bi";
const paper = (id: number, name: string, matched: string) => ({
  kind: "paper", paper_id: `p${id}`, name, consultation_date: "2026-11-05", matched_date: matched,
  web_url: `${BASE}/vo0050.php?__kvonr=${id}`,
});
const meeting = (id: number, name: string, start: string, cancelled: boolean | null = null) => ({
  kind: "meeting", meeting_id: `m${id}`, name, start, cancelled, web_url: `${BASE}/si0057.php?__ksinr=${id}`,
});
const ok = (items: unknown[], next_offset: number | null = null, stale = false): StadtstackResult => ({
  ok: true, data: { items, next_offset }, preamble: "", sources: [], stale, fetchedAt: "2026-12-30T08:00:00.000Z",
});
const now = () => new Date("2026-12-30T09:00:00Z");

test("Büchen today: no next meeting, last meeting with its papers", () => {
  const c = shapeCouncil("01053020", [
    paper(1, "Trinkwasserleitung Grüner Weg", "2026-12-01"), paper(2, "Bauantrag Emmerwinkel", "2026-11-16"),
    meeting(1, "Gemeindevertretung Büchen", "2026-12-01"), meeting(2, "Bauausschuss", "2026-11-16"),
  ], "2026-12-30");
  assert.equal(c.next_meeting, null);
  assert.equal(c.last_meeting?.title, "Gemeindevertretung Büchen");
  assert.deepEqual(c.last_meeting?.topics, ["Trinkwasserleitung Grüner Weg"]);
  assert.deepEqual(c.papers.map((p) => p.id), ["p1", "p2"]);
  assert.deepEqual(c.sources, [{ label: "Ratsinformationssystem (sessionnet.amt-buechen.de)", url: "https://sessionnet.amt-buechen.de" }]);
});

test("next meeting is the earliest one from today on that is not cancelled", () => {
  const c = shapeCouncil("x", [
    meeting(3, "Später", "2027-02-01"), meeting(1, "Abgesagt", "2026-12-30", true), meeting(2, "Heute", "2026-12-30"),
  ], "2026-12-30");
  assert.equal(c.next_meeting?.title, "Heute");
});

test("two meetings on one day: papers are not attributed to either", () => {
  const c = shapeCouncil("x", [meeting(1, "A", "2027-01-05"), meeting(2, "B", "2027-01-05"), paper(1, "T", "2027-01-05")], "2026-12-30");
  assert.deepEqual(c.next_meeting?.topics, []);
});

test("rows without a web link are dropped and lost line breaks are repaired", () => {
  const c = shapeCouncil("x", [
    { ...paper(1, "Ohne Link", "2026-12-01"), web_url: "javascript:alert(1)" },
    paper(2, "Eigenart der Umgebunghier: Kiefernweg 10", "2026-12-01"),
  ], "2026-12-30");
  assert.deepEqual(c.papers.map((p) => p.title), ["Eigenart der Umgebung, hier: Kiefernweg 10"]);
});

test("pages the recent rows at most three times and asks for upcoming rows on their own", async () => {
  const seen: Record<string, unknown>[] = [];
  const r = await loadTownCouncil("01053020", {
    now,
    call: async (_t, args) => {
      seen.push(args);
      return args.since === "2026-12-30" ? ok([meeting(9, "Rat", "2027-01-20")]) : ok([paper(Number(args.offset), "P", "2026-12-01")], Number(args.offset) + 20);
    },
  });
  assert.ok(r.ok);
  assert.equal(r.data.next_meeting?.date, "2027-01-20");
  assert.equal(r.data.papers.length, 3);
  assert.equal(seen.length, 4);
  assert.ok(seen.every((a) => a.ags === "01053020"));
});

test("a failed upcoming query never turns into 'no meeting planned'", async () => {
  const r = await loadTownCouncil("x", {
    now, call: async (_t, args) => (args.since === "2026-12-30" ? { ok: false, reason: "busy" } : ok([])),
  });
  assert.deepEqual(r, { ok: false, reason: "busy" });
});

test("stale cache rows are marked", async () => {
  const r = await loadTownCouncil("x", { now, call: async () => ok([], null, true) });
  assert.ok(r.ok && r.data.stale);
});
