/**
 * Supabase Edge Function: publish-agent-posts
 *
 * Sends posts that a personal agent signed for its person (OSP-16) to the node's relay.
 * Called every minute by pg_cron while something is waiting. Safe to run at any time, by anyone:
 * it only sends events that are already signed and stored, and the same event twice is one event.
 *
 * Auth: verify_jwt=true.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { nextStep, type Answer } from "./rules.ts";

const RELAY_URL = Deno.env.get("NOSTR_RELAY_URL") ?? "wss://relay.roebel.app";
const BATCH = 20;

/** Sends the events over one connection. An event without an answer is missing in the result. */
function send(events: { id: string }[]): Promise<Map<string, Answer>> {
  return new Promise((resolve) => {
    const answers = new Map<string, Answer>();
    const socket = new WebSocket(RELAY_URL);
    const finish = () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      resolve(answers);
    };
    const timer = setTimeout(finish, 20_000);
    socket.onopen = () => events.forEach((e) => socket.send(JSON.stringify(["EVENT", e])));
    socket.onerror = finish;
    socket.onclose = finish;
    socket.onmessage = ({ data }) => {
      try {
        const [type, id, ok, message] = JSON.parse(String(data));
        if (type !== "OK") return;
        answers.set(id, { ok: ok === true, message: String(message ?? "") });
        if (answers.size === events.length) finish();
      } catch { /* not a frame we understand */ }
    };
  });
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const counts = { published: 0, waiting: 0, given_up: 0, dropped: 0 };
  try {
    const { data, error } = await db.from("agent_post_outbox")
      .select("event_id, event, attempts, posts(status)").eq("status", "pending").order("created_at").limit(BATCH);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as {
      event_id: string; event: { id: string; created_at: number }; attempts: number; posts: { status: string } | null;
    }[];
    // Deleted again before it left: it must not become public now.
    const live = rows.filter((r) => r.posts?.status === "published");
    const answers = live.length ? await send(live.map((r) => r.event)) : new Map<string, Answer>();
    const now = Math.floor(Date.now() / 1000);

    for (const row of rows) {
      const step = live.includes(row) ? nextStep(row.event.created_at, now, answers.get(row.event_id)) : { do: "drop" as const };
      let failure: { message: string } | null = null;
      if (step.do === "done" || step.do === "drop") {
        const patch = step.do === "done" ? { status: "published", message: null } : { status: "failed", message: "post deleted" };
        ({ error: failure } = await db.from("agent_post_outbox").update({ ...patch, attempts: row.attempts + 1 }).eq("event_id", row.event_id));
        counts[step.do === "done" ? "published" : "dropped"]++;
      } else if (step.do === "give_up") {
        ({ error: failure } = await db.rpc("give_up_agent_post", { p_event_id: row.event_id, p_message: step.message }));
        counts.given_up++;
      } else {
        ({ error: failure } = await db.from("agent_post_outbox").update({ attempts: row.attempts + 1, message: step.message.slice(0, 300) }).eq("event_id", row.event_id));
        counts.waiting++;
      }
      if (failure) console.error("[publish-agent-posts]", row.event_id, failure.message);
    }
    return new Response(JSON.stringify(counts), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[publish-agent-posts]", e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ error: "publish_failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
