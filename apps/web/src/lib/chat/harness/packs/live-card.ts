// Pack 'roebel' (risk 'read') — show_live_card: answers "Wann wird der Müll abgeholt?" and
// "Welche Bürgerumfrage läuft?" with a card the app fills with live data. The part only names the
// card; only offered to clients that list 'live_card' in the send body's partTypes.
import { z } from "zod";
import type { ChatPart } from "../../types";
import type { HarnessContext, HarnessTool, ToolRegistry } from "../types";
import { abfallkalenderTool, listProposalsTool } from "./roebel-read";

const liveCardInput = z.object({
  card: z.enum(["waste", "survey"]).describe("waste = nächste Müllabfuhr, survey = laufende oder letzte Bürgerumfrage"),
});
type LiveCardInput = z.infer<typeof liveCardInput>;

/** Data seam (tests replace it). */
export const liveCardDeps = {
  data: (card: LiveCardInput["card"], ctx: HarnessContext): Promise<unknown> =>
    card === "waste" ? abfallkalenderTool.execute({ limit: 6 }, ctx) : listProposalsTool.execute({ limit: 3 }, ctx),
};

export const showLiveCard: HarnessTool<LiveCardInput> = {
  name: "show_live_card",
  pack: "roebel",
  risk: "read",
  description:
    "Zeigt eine Karte mit aktuellen Daten: 'waste' für die nächste Müllabfuhr (mit Erinnerung), 'survey' für die laufende oder " +
    "letzte Bürgerumfrage. Nutze das bei allgemeinen Fragen wie 'Wann wird der Müll abgeholt?' oder 'Welche Bürgerumfrage läuft gerade?'. " +
    "Für eine bestimmte Tonne, ein bestimmtes Datum oder ältere Umfragen nutze abfallkalender bzw. list_proposals.",
  inputSchema: liveCardInput,
  summarize: ({ card }) => (card === "waste" ? "Nächste Müllabfuhr zeigen" : "Bürgerumfrage zeigen"),
  // The app's cards read Röbel's calendar and Röbel's surveys.
  available: (ctx) => ctx.tenant.id === "roebel" && Boolean(ctx.turn?.partTypes?.includes("live_card")),
  execute: async ({ card }, ctx) => {
    const daten = await liveCardDeps.data(card, ctx);
    const part: ChatPart = { type: "live_card", card };
    ctx.emitPart(part);
    return {
      angezeigt: "als Karte",
      daten,
      hinweis: "Der Mensch sieht die Angaben auf der Karte. Schreib höchstens einen kurzen Satz dazu und wiederhole sie nicht.",
    };
  },
};

export function register(registry: ToolRegistry): void {
  registry.registerTool(showLiveCard);
}
