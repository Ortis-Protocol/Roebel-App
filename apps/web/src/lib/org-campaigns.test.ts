import { test } from "node:test";
import assert from "node:assert/strict";
import { daysLeft, isCampaignOpen, parseCampaign, parseMedia, parseSupport, progressPercent, publicSupporterName, videoEmbedUrl } from "./org-campaigns";

const TODAY = "2026-12-21";

test("parseCampaign trims and checks title, goal and end date", () => {
  assert.deepEqual(parseCampaign({ title: "  Neue Trikots ", description: " Für die E-Jugend ", goal_cents: 80000, ends_on: "2027-02-28" }, TODAY),
    { ok: true, value: { title: "Neue Trikots", description: "Für die E-Jugend", goal_cents: 80000, ends_on: "2027-02-28", media: [] } });
  assert.equal(parseCampaign({ title: "ab", goal_cents: 80000 }, TODAY).ok, false);
  assert.equal(parseCampaign({ title: "Trikots", goal_cents: 500 }, TODAY).ok, false);
  assert.equal(parseCampaign({ title: "Trikots", goal_cents: 80000, ends_on: "2026-12-20" }, TODAY).ok, false);
  assert.equal(parseCampaign({ title: "Trikots", goal_cents: 80000, ends_on: "2027-13-40" }, TODAY).ok, false);
  const noEnd = parseCampaign({ title: "Trikots", goal_cents: 80000, ends_on: "" }, TODAY);
  assert.ok(noEnd.ok && noEnd.value.ends_on === null);
});

test("parseSupport keeps amount in range, name and message optional", () => {
  assert.deepEqual(parseSupport({ amount_cents: 2500, display_name: "  Anna   K. ", show_name: true, message: " Viel Erfolg! " }),
    { ok: true, value: { amount_cents: 2500, display_name: "Anna K.", show_name: true, message: "Viel Erfolg!" } });
  assert.equal(parseSupport({ amount_cents: 50 }).ok, false);
  assert.equal(parseSupport({ amount_cents: 100001 }).ok, false);
  assert.equal(parseSupport({ amount_cents: 12.5 }).ok, false);
  const anon = parseSupport({ amount_cents: 1000, show_name: false });
  assert.ok(anon.ok && anon.value.display_name === null && anon.value.show_name === false);
});

test("isCampaignOpen counts the end date itself", () => {
  assert.equal(isCampaignOpen({ status: "active", ends_on: null }, TODAY), true);
  assert.equal(isCampaignOpen({ status: "active", ends_on: TODAY }, TODAY), true);
  assert.equal(isCampaignOpen({ status: "active", ends_on: "2026-12-20" }, TODAY), false);
  assert.equal(isCampaignOpen({ status: "closed", ends_on: null }, TODAY), false);
});

test("progressPercent floors and caps", () => {
  assert.equal(progressPercent(0, 80000), 0);
  assert.equal(progressPercent(39999, 80000), 49);
  assert.equal(progressPercent(120000, 80000), 100);
  assert.equal(progressPercent(100, 0), 0);
});

test("publicSupporterName hides names on request", () => {
  assert.equal(publicSupporterName({ display_name: "Anna", show_name: true }), "Anna");
  assert.equal(publicSupporterName({ display_name: "Anna", show_name: false }), "Anonym");
  assert.equal(publicSupporterName({ display_name: null, show_name: true }), "Anonym");
});

test("daysLeft", () => {
  assert.equal(daysLeft(null, TODAY), null);
  assert.equal(daysLeft("2026-12-31", TODAY), 10);
  assert.equal(daysLeft("2026-12-01", TODAY), 0);
});

const IMG = "https://wwbeqhkslxdxhktqzqti.supabase.co/storage/v1/object/public/images/campaigns/a.jpg";
const HLS = "https://customer-abc123.cloudflarestream.com/0123abcd/manifest/video.m3u8";

test("parseMedia accepts our storage and Stream, keeps order, defaults to none", () => {
  assert.deepEqual(parseMedia(undefined), { ok: true, value: [] });
  const r = parseMedia([{ type: "video", url: HLS }, { type: "image", url: IMG }]);
  assert.ok(r.ok && r.value.length === 2 && r.value[0].type === "video");
});

test("parseMedia refuses foreign hosts, Stream images, too many files", () => {
  assert.equal(parseMedia([{ type: "image", url: "https://evil.example/a.jpg" }]).ok, false);
  assert.equal(parseMedia([{ type: "image", url: HLS }]).ok, false);
  assert.equal(parseMedia([{ type: "image", url: IMG.replace("https", "http") }]).ok, false);
  assert.equal(parseMedia(Array.from({ length: 9 }, () => ({ type: "image", url: IMG }))).ok, false);
  assert.equal(parseMedia([{ type: "video", url: HLS }, { type: "video", url: HLS }]).ok, false);
});

test("videoEmbedUrl turns a Stream manifest into its player page", () => {
  assert.equal(videoEmbedUrl(HLS), "https://customer-abc123.cloudflarestream.com/0123abcd/iframe");
  assert.equal(videoEmbedUrl(IMG), null);
});
