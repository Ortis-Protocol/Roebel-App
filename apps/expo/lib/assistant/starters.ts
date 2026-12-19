/** Shortcuts and example questions on the empty Suche page. Pure, so the routing rules are tested. */
import type { ChatPart } from '@/lib/chat/types';

export type AssistantShortcut = {
  id: 'event' | 'sell' | 'service' | 'org' | 'post' | 'poll';
  label: string;
  /** The app's own form. */
  href: string;
  /** First message of the guided chat; missing when the assistant has no tool for it. */
  prompt?: string;
};

export const ASSISTANT_SHORTCUTS: readonly AssistantShortcut[] = [
  {
    id: 'event',
    label: 'Event einreichen',
    href: '/submit-event',
    prompt: 'Ich möchte ein Event einreichen. Frag mich nach allem, was du dafür brauchst.',
  },
  {
    id: 'sell',
    label: 'Etwas verkaufen',
    href: '/create-listing?listingType=product',
    prompt: 'Ich möchte etwas im Marktplatz verkaufen. Frag mich nach allem, was du dafür brauchst.',
  },
  {
    id: 'service',
    label: 'Leistung anbieten',
    href: '/create-listing?listingType=service',
    prompt: 'Ich möchte eine Dienstleistung anbieten. Frag mich nach allem, was du dafür brauchst.',
  },
  { id: 'org', label: 'Organisation gründen', href: '/create-org' },
  {
    id: 'post',
    label: 'Beitrag schreiben',
    href: '/create',
    prompt: 'Hilf mir, einen Beitrag für den Austausch zu schreiben. Frag mich zuerst, worum es geht.',
  },
  { id: 'poll', label: 'Umfrage starten', href: '/forum/new' },
];

/**
 * What a shortcut does. The assistant's publishing tools still save everything under Röbel, so
 * people with another home town get the form, which stores their own town.
 */
export function shortcutTarget(
  shortcut: AssistantShortcut,
  opts: { publishesInRoebel: boolean },
): { kind: 'chat'; prompt: string } | { kind: 'form'; href: string } {
  if (shortcut.prompt && opts.publishesInRoebel) return { kind: 'chat', prompt: shortcut.prompt };
  return { kind: 'form', href: shortcut.href };
}

/** A question whose answer is always the same. */
export type FixedAnswer = {
  /** Sent when the thread is created; the server stores the same question and answer. */
  id: 'event' | 'sell' | 'service' | 'post' | 'waste' | 'survey';
  prompt: string;
  reply: ChatPart[];
};

const promptOf = (id: AssistantShortcut['id']) => ASSISTANT_SHORTCUTS.find((s) => s.id === id)?.prompt ?? '';
const text = (t: string): ChatPart => ({ type: 'text', text: t });
const WASTE_QUESTION = 'Wann wird der Müll abgeholt?';
const SURVEY_QUESTION = 'Welche Bürgerumfrage läuft gerade?';

/**
 * Shown at once, without a server call or a model. Prompts and replies are the same as in
 * apps/web/src/lib/chat/starters.ts; keep both in step.
 */
export const FIXED_ANSWERS: readonly FixedAnswer[] = [
  {
    id: 'event',
    prompt: promptOf('event'),
    reply: [
      text(
        'Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** findet statt?\n• **Wann**, mit Uhrzeit?\n• **Wo**?\n• Worum geht es, in ein bis zwei Sätzen?\n\n' +
          'Oder schick mir ein Foto vom Plakat, dann lese ich die Angaben ab. Ist es für einen Verein oder Betrieb? Dann nenn mir den Namen.'
      ),
    ],
  },
  {
    id: 'sell',
    prompt: promptOf('sell'),
    reply: [
      text(
        'Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** verkaufst du?\n• In welchem **Zustand** ist es?\n• Welchen **Preis** stellst du dir vor?\n\n' +
          'Am besten schickst du gleich ein Foto mit.'
      ),
    ],
  },
  {
    id: 'service',
    prompt: promptOf('service'),
    reply: [
      text(
        'Gern! Schreib mir alles in eine Nachricht:\n\n• **Was** bietest du an?\n• **Für wen** und in welchem Umkreis?\n• Was **kostet** es, oder ist der Preis Verhandlungssache?\n\n' +
          'Ist es für einen Betrieb? Dann nenn mir den Namen.'
      ),
    ],
  },
  {
    id: 'post',
    prompt: promptOf('post'),
    reply: [
      text(
        'Gern! Worum geht es in deinem Beitrag? Ein paar Stichworte reichen, ich formuliere daraus den Text. Ein Foto kannst du auch mitschicken.'
      ),
    ],
  },
  { id: 'waste', prompt: WASTE_QUESTION, reply: [{ type: 'live_card', card: 'waste' }] },
  { id: 'survey', prompt: SURVEY_QUESTION, reply: [{ type: 'live_card', card: 'survey' }] },
];

/** Pieces a fixed answer is typed in: word by word, bold passages in one go so no ** shows up. */
export function typedPieces(answer: string): string[] {
  return answer.match(/\s*(?:\*\*[^*]+\*\*\S*|\S+)/g) ?? [];
}

/** The fixed answer to this text; the cards and publishing tools are Röbel only. */
export function fixedAnswerFor(prompt: string, opts: { roebel: boolean }): FixedAnswer | null {
  if (!opts.roebel) return null;
  return FIXED_ANSWERS.find((a) => a.prompt === prompt.trim()) ?? null;
}

/** The assistant answers the two Röbel questions with a live card. */
export function exampleQuestions(placeName: string, opts: { roebel: boolean }): string[] {
  return [
    ...(opts.roebel ? [WASTE_QUESTION, SURVEY_QUESTION] : []),
    `Was ist am Wochenende in ${placeName} los?`,
    `Was wurde zuletzt in der Politik in ${placeName} entschieden?`,
    `Welche Vereine gibt es in ${placeName}?`,
  ];
}
