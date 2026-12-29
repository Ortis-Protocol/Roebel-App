import assert from "node:assert/strict";
import { test } from "node:test";
import { appName, type IndexEvent, parseSettings, toAppPost } from "./rules.ts";

const member = "a".repeat(64);
const app = "b".repeat(64);
const base = "https://index.example/media";
const settings = { enabled: true, home: "13071124", places: ["13071124", "12068468"] };
const event = (over: Partial<IndexEvent> = {}, extra: string[][] = []): IndexEvent => ({
  id: "c".repeat(64), pubkey: app, kind: 1, created_at: 1_798_000_000, content: "Hallo",
  tags: [["onbehalf", member], ...extra], ...over,
});
const map = (e: IndexEvent) => toAppPost(e, settings, base);

test("a plain post goes to the member and the home place", () => {
  const p = map(event());
  assert.equal(p?.member, member);
  assert.equal(p?.appKey, app);
  assert.equal(p?.placeAgs, "13071124");
  assert.equal(p?.category, "generell");
});

test("only top-level posts with exactly one member are taken", () => {
  assert.equal(map(event({ tags: [] })), null);
  assert.equal(map(event({}, [["onbehalf", app]])), null);
  assert.equal(map(event({}, [["e", "d".repeat(64)]])), null);
  assert.equal(map(event({ kind: 7 })), null);
  assert.equal(map(event({ content: "  " })), null);
});

test("place label: served, not served, two labels, other namespace", () => {
  assert.equal(map(event({}, [["L", "de.ags"], ["l", "12068468", "de.ags"]]))?.placeAgs, "12068468");
  assert.equal(map(event({}, [["l", "11000000", "de.ags"]])), null);
  assert.equal(map(event({}, [["l", "12068468", "de.ags"], ["l", "11000000", "de.ags"]]))?.placeAgs, "13071124");
  assert.equal(map(event({}, [["l", "12068468", "other"]]))?.placeAgs, "13071124");
});

test("topics map to categories", () => {
  assert.equal(map(event({}, [["t", "lost-and-found"]]))?.category, "verloren_gefunden");
  assert.equal(map(event({}, [["t", "help-wanted"]]))?.category, "hilfe_gebraucht");
});

test("only pictures from the node's store, and their address leaves the text", () => {
  const own = `${base}/${"e".repeat(64)}.jpg`;
  const p = map(event({ content: `Schau ${own}` }, [
    ["imeta", `url ${own}`, "m image/jpeg"],
    ["imeta", "url https://evil.example/x.jpg"],
    ["imeta", `url ${base}/../secret.jpg`],
  ]));
  assert.deepEqual(p?.media, [own]);
  assert.equal(p?.content, "Schau");
});

test("long text is cut to what the database allows", () => {
  const p = map(event({ content: "😀".repeat(600) }));
  assert.equal([...(p?.content ?? "")].length, 500);
});

test("the app name comes from the grant and cannot hide characters", () => {
  assert.equal(appName(event({ tags: [["name", "Ortis\u202e \n Lite"]] })), "Ortis Lite");
  assert.equal(appName(undefined), "");
  assert.equal([...appName(event({ tags: [["name", "x".repeat(99)]] }))].length, 40);
});

test("settings are off unless switched on, and always include home", () => {
  assert.equal(parseSettings(undefined).enabled, false);
  assert.deepEqual(parseSettings('{"enabled":true,"home":"13071124","places":["12068468","x"]}'), {
    enabled: true, home: "13071124", places: ["13071124", "12068468"],
  });
});
