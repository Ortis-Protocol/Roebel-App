// Fixed answers for the shortcuts and standard questions of the Suche page. Their first answer is
// always the same, so no model runs. The app shows the same texts itself
// (apps/expo/lib/assistant/starters.ts); keep both in step.
import type { ChatPart } from "./types";

export interface ChatStarter {
  id: "event" | "sell" | "service" | "shop" | "post" | "waste" | "survey";
  prompt: string;
  reply: ChatPart[];
}

const text = (t: string): ChatPart => ({ type: "text", text: t });

export const CHAT_STARTERS: readonly ChatStarter[] = [
  {
    id: "event",
    prompt: "Ich möchte ein Event einreichen. Frag mich nach allem, was du dafür brauchst.",
    reply: [text(
      "Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** findet statt?\n• **Wann**, mit Uhrzeit?\n• **Wo**?\n• Worum geht es, in ein bis zwei Sätzen?\n\n" +
      "Oder schick mir ein Foto vom Plakat, dann lese ich die Angaben ab. Ist es für einen Verein oder Betrieb? Dann nenn mir den Namen.",
    )],
  },
  {
    id: "sell",
    prompt: "Ich möchte etwas im Marktplatz verkaufen. Frag mich nach allem, was du dafür brauchst.",
    reply: [text(
      "Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** verkaufst du?\n• In welchem **Zustand** ist es?\n• Welchen **Preis** stellst du dir vor?\n\n" +
      "Am besten schickst du gleich ein Foto mit.",
    )],
  },
  {
    id: "service",
    prompt: "Ich möchte eine Dienstleistung anbieten. Frag mich nach allem, was du dafür brauchst.",
    reply: [text(
      "Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** bietest du an?\n• **Für wen** und in welchem Umkreis?\n• Was **kostet** es, oder ist der Preis Verhandlungssache?\n\n" +
      "Ist es für einen Betrieb? Dann nenn mir den Namen.",
    )],
  },
  {
    id: "shop",
    prompt: "Ich möchte mein Geschäft mit seinen Produkten oder Leistungen hier eintragen und online verkaufen.",
    reply: [text(
      "Gern! Schick mir den Link zu deiner **Website** oder deinem **Online-Shop** (z. B. Shopify oder WooCommerce). " +
      "Ich lese die Angebote aus und zeige dir alles, bevor etwas online geht.\n\n" +
      "Noch keine Website? Dann schreib mir einfach, **was** du verkaufst, zu welchem **Preis**, und schick Fotos mit.\n\n" +
      "Verkaufen kostet keine Monatsgebühr: pro Verkauf fallen 2 % + 0,10 € an, dazu die Kartengebühr von Stripe.",
    )],
  },
  {
    id: "post",
    prompt: "Hilf mir, einen Beitrag für den Austausch zu schreiben. Frag mich zuerst, worum es geht.",
    reply: [text(
      "Gern! Worum geht es in deinem Beitrag? Ein paar Stichworte reichen, ich formuliere daraus den Text. Ein Foto kannst du auch mitschicken.",
    )],
  },
  {
    id: "waste",
    prompt: "Wann wird der Müll abgeholt?",
    reply: [{ type: "live_card", card: "waste" }],
  },
  {
    id: "survey",
    prompt: "Welche Bürgerumfrage läuft gerade?",
    reply: [{ type: "live_card", card: "survey" }],
  },
];

export function starterById(id: unknown): ChatStarter | null {
  return CHAT_STARTERS.find((s) => s.id === id) ?? null;
}

/** The starter whose prompt was sent word for word; cards only for clients that can show them. */
export function matchStarter(message: string, partTypes: readonly string[] | null | undefined): ChatStarter | null {
  const starter = CHAT_STARTERS.find((s) => s.prompt === message.trim());
  if (!starter) return null;
  const needsCard = starter.reply.some((p) => p.type === "live_card");
  return needsCard && !partTypes?.includes("live_card") ? null : starter;
}
