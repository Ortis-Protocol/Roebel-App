import { test } from "node:test";
import assert from "node:assert/strict";
import { eventToolsOnly, isEventFlow, isEventTool, wantsEventSubmission } from "./event-flow";
import { CHAT_STARTERS } from "./starters";
import type { ChatPart } from "./types";

const user = (text: string) => ({ role: "user", parts: [{ type: "text", text }] as ChatPart[] });

test("the app's own event starters count, also for an organisation", () => {
  for (const s of [
    CHAT_STARTERS.find((c) => c.id === "event")!.prompt,
    "Ich möchte eine Veranstaltung einreichen. Frag mich nach den Angaben, die noch fehlen.",
    "Ich möchte eine Veranstaltung für Delizia erstellen. Frag mich nach den Angaben, die noch fehlen.",
    "Trag bitte unser Sommerfest ein",
    "Kannst du das Konzert veröffentlichen?",
  ]) assert.equal(wantsEventSubmission(s), true, s);
});

test("other questions do not", () => {
  for (const s of ["Was steht an in Röbel, dieses Wochenende?", "Kannst du meine email lesen?", "Welche Veranstaltungen gibt es heute?",
    "Ich möchte eine Anzeige im Marktplatz erstellen."]) assert.equal(wantsEventSubmission(s), false, s);
});

test("later answers stay in the flow; photos may be posters", () => {
  assert.equal(isEventFlow({ text: "Mirower Straße", hasImages: false }, [user("Ich möchte eine Veranstaltung einreichen")]), true);
  assert.equal(isEventFlow({ text: "19 Uhr", hasImages: false }, [user("Hallo")]), false);
  assert.equal(isEventFlow({ text: "", hasImages: true }, []), true);
  const card = { role: "bot", parts: [{ type: "approval", tool: "submit_event" } as unknown as ChatPart] };
  assert.equal(isEventFlow({ text: "Beginn 20 Uhr", hasImages: false }, [card]), true);
  // The bot offering it is not the person asking for it.
  assert.equal(isEventFlow({ text: "ok", hasImages: false }, [{ ...user("Ich kann Veranstaltungen einreichen"), role: "bot" }]), false);
});

test("only event tools are left over quota", () => {
  assert.deepEqual(Object.keys(eventToolsOnly({ submit_event: 1, create_feed_post: 1, web_search: 1, ask_options: 1 })), ["submit_event", "ask_options"]);
  assert.equal(isEventTool("create_org_event"), true);
  assert.equal(isEventTool("send_email"), false);
});
