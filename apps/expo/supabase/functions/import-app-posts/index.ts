/**
 * Supabase Edge Function: import-app-posts
 *
 * Brings posts that connected apps wrote for a member (OSP-16) into the feed (OSP-18).
 * Called every two minutes by pg_cron; safe to run at any time, by anyone, any number of
 * times: it only copies public posts the node's index has already checked against the
 * member's grant. Switch and served places: app_settings key `app_posts_import`.
 *
 * Auth: verify_jwt=true.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { appName, type IndexEvent, parseSettings, toAppPost } from "./rules.ts";

const INDEX_URL = Deno.env.get("NOSTR_INDEX_URL") ?? "https://index.roebel.app";
const NODE_ID = "roebel";
const WINDOW_SECONDS = 48 * 3600;
const BATCH = 100;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function readIndex(params: Record<string, string>): Promise<{ events: IndexEvent[]; source: string }> {
  const res = await fetch(`${INDEX_URL}/events?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`index answered ${res.status}`);
  const body = await res.json();
  if (!Array.isArray(body?.events)) throw new Error("index answered without events");
  return body;
}

const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / BATCH) }, (_, i) => items.slice(i * BATCH, (i + 1) * BATCH));

Deno.serve(async () => {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: row, error: settingsError } = await db
      .from("app_settings").select("value").eq("key", "app_posts_import").maybeSingle();
    if (settingsError) throw new Error(settingsError.message);
    const settings = parseSettings(row?.value);

    const counts: Record<string, number> = {};
    const count = (name: string) => (counts[name] = (counts[name] ?? 0) + 1);

    // 1. New posts. Switched off = no new posts; removals below still run.
    if (settings.enabled) {
      const since = String(Math.floor(Date.now() / 1000) - WINDOW_SECONDS);
      const { events } = await readIndex({ kinds: "1", node: NODE_ID, since, limit: "200" });
      const candidates = events.flatMap((e) => toAppPost(e, settings, `${INDEX_URL}/media`) ?? []);
      const { data: known, error } = await db
        .from("nostr_app_posts").select("event_id").in("event_id", candidates.map((c) => c.eventId));
      if (error) throw new Error(error.message);
      const seen = new Set((known ?? []).map((k) => k.event_id));
      const unseen = candidates.filter((c) => !seen.has(c.eventId)).reverse(); // oldest first, for the rate limits

      for (const post of unseen) {
        const { events: grants } = await readIndex({ kinds: "32120", authors: post.member, d: post.appKey, limit: "1" });
        const { data, error: importError } = await db.rpc("import_app_post", {
          p_event_id: post.eventId,
          p_app_key: post.appKey,
          p_member: post.member,
          p_app_name: appName(grants[0]),
          p_content: post.content,
          p_media: post.media,
          p_category: post.category,
          p_place_ags: post.placeAgs,
          p_created_at: post.createdAt,
        });
        if (importError) {
          console.error("[import-app-posts] import failed", importError.message);
          count("failed");
        } else count(data.outcome);
      }
    }

    // 2. Removals. A post in the ledger was in the index once, so "not there" means its
    //    author, the grant or the account is gone. A failed read throws and changes nothing.
    const { data: ledger, error: ledgerError } = await db
      .from("nostr_app_posts").select("event_id").eq("outcome", "posted")
      .order("created_at", { ascending: false }).limit(1000);
    if (ledgerError) throw new Error(ledgerError.message);
    let hidden = 0;
    let restored = 0;
    for (const ids of chunks((ledger ?? []).map((l) => l.event_id))) {
      const { events, source } = await readIndex({ ids: ids.join(","), limit: String(BATCH) });
      // When it knows none of the ids, the index asks the relay instead. The relay may still
      // hold a post whose permission is gone, so only the index's own answer counts.
      const present = new Set(source === "index" ? events.map((e) => e.id) : []);
      const { data, error } = await db.rpc("sync_app_posts", {
        p_present: ids.filter((id) => present.has(id)),
        p_missing: ids.filter((id) => !present.has(id)),
      });
      if (error) throw new Error(error.message);
      hidden += data.hidden;
      restored += data.restored;
    }

    // 3. Moderation: every app post is checked, whoever wrote it. Checks that failed
    //    ("unchecked: ...", see moderate-post) are retried every 30 minutes for all posts,
    //    ten at random so that a few hopeless ones cannot block the rest.
    const { data: fresh, error: freshError } = await db
      .from("posts").select("id").not("via_app", "is", null).eq("moderation_status", "pending")
      .is("moderation_reason", null).eq("status", "published").limit(10);
    if (freshError) throw new Error(freshError.message);
    const pending = fresh ?? [];
    if (new Date().getUTCMinutes() % 30 < 2) {
      const { data: failed, error: failedError } = await db
        .from("posts").select("id").eq("moderation_status", "pending").like("moderation_reason", "unchecked: %")
        .eq("status", "published").limit(500);
      if (failedError) throw new Error(failedError.message);
      pending.push(...(failed ?? []).sort(() => Math.random() - 0.5).slice(0, 10));
    }
    await Promise.all(pending.map(async ({ id }) => {
      const res = await fetch(`${url}/functions/v1/moderate-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ post_id: id }),
        signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      if (!res?.ok) console.error("[import-app-posts] moderation failed", res?.status);
      await res?.body?.cancel();
    }));

    return json(200, { enabled: settings.enabled, ...counts, hidden, restored, moderated: pending.length });
  } catch (e) {
    console.error("[import-app-posts]", e instanceof Error ? e.message : e);
    return json(500, { error: "import_failed" });
  }
});
