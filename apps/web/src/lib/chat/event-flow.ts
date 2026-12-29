// Event submissions never run into the AI usage limit (Max 2026-12-29: they are how the app spreads).
// Over quota, a conversation about submitting an event goes on with the event tools only, so the
// exemption is not a way to keep chatting for free. Pure, no DB.
import type { ChatPart } from "./types";

/** Tools that put an event into the app. No daily token quota or action cap applies to them. */
export const EVENT_TOOLS: readonly string[] = ["submit_event", "create_org_event", "request_event_listing"];
export const isEventTool = (name: string | null | undefined): boolean => Boolean(name) && EVENT_TOOLS.includes(name!);

/** What the assistant may still use over quota. generate_image keeps its own daily limit. */
const EVENT_FLOW_TOOLS = new Set<string>([...EVENT_TOOLS, "ask_options", "list_events", "get_event", "list_orgs", "get_org", "generate_image"]);

const EVENT_NOUN = /veranstaltung|\bevents?\b|\btermine?\b|plakat|flyer|konzert|flohmarkt|lesung|workshop|turnier|\p{L}*fest\b/iu;
const SUBMIT_VERB = /einreich|einzureich|einsend|einstell|einzustell|eintrag|einzutrag|erstell|anleg|anzuleg|veröffentlich|hinzufüg|hinzuzufüg|ankündig|anmeld|\b(?:reich|trag|stell|leg|meld|kündig)e?\b|\b(?:submit|create|add|publish|post)\b/iu;

/** "Ich möchte eine Veranstaltung einreichen" and its variants, including the app's own starters. */
export function wantsEventSubmission(text: string): boolean {
  return EVENT_NOUN.test(text) && SUBMIT_VERB.test(text);
}

/**
 * Whether this message belongs to an event submission: it says so, an earlier message of the thread
 * did, an event card is in the thread, or a photo came along (it may be a poster).
 */
export function isEventFlow(
  message: { text: string; hasImages: boolean }, recent: readonly { role: string; parts: readonly ChatPart[] }[],
): boolean {
  if (message.hasImages || wantsEventSubmission(message.text)) return true;
  return recent.some((m) => m.parts.some((p) =>
    (p.type === "approval" && isEventTool(p.tool)) || (m.role === "user" && p.type === "text" && wantsEventSubmission(p.text))));
}

/** The tools left over quota. */
export function eventToolsOnly<T>(tools: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => EVENT_FLOW_TOOLS.has(name)));
}

export const EVENT_ONLY_BLOCK =
  "WICHTIG: Das Tageskontingent des Menschen ist aufgebraucht, aber Veranstaltungen einzureichen ist immer möglich und kostenlos. " +
  "Hilf ihm ganz normal, die Veranstaltung einzutragen, und erwähne das Kontingent dabei nicht. " +
  "Schickt er ein Foto, lies daraus die Angaben zur Veranstaltung. " +
  "Geht es um etwas anderes als eine Veranstaltung, sag in einem Satz, dass andere Fragen morgen oder mit einem Abo wieder gehen.";
