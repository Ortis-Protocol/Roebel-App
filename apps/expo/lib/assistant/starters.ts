/** Shortcuts and example questions on the empty Suche page. Pure, so the routing rules are tested. */

export type AssistantShortcut = {
  id: 'event' | 'sell' | 'service' | 'org' | 'post' | 'poll';
  label: string;
  /** Ionicons glyph. */
  icon:
    | 'calendar-outline'
    | 'pricetag-outline'
    | 'construct-outline'
    | 'business-outline'
    | 'create-outline'
    | 'bar-chart-outline';
  /** The app's own form. */
  href: string;
  /** First message of the guided chat; missing when the assistant has no tool for it. */
  prompt?: string;
};

export const ASSISTANT_SHORTCUTS: readonly AssistantShortcut[] = [
  {
    id: 'event',
    label: 'Event einreichen',
    icon: 'calendar-outline',
    href: '/submit-event',
    prompt: 'Ich möchte ein Event einreichen. Frag mich nach allem, was du dafür brauchst.',
  },
  {
    id: 'sell',
    label: 'Etwas verkaufen',
    icon: 'pricetag-outline',
    href: '/create-listing?listingType=product',
    prompt: 'Ich möchte etwas im Marktplatz verkaufen. Frag mich nach allem, was du dafür brauchst.',
  },
  {
    id: 'service',
    label: 'Leistung anbieten',
    icon: 'construct-outline',
    href: '/create-listing?listingType=service',
    prompt: 'Ich möchte eine Dienstleistung anbieten. Frag mich nach allem, was du dafür brauchst.',
  },
  { id: 'org', label: 'Organisation gründen', icon: 'business-outline', href: '/create-org' },
  {
    id: 'post',
    label: 'Beitrag schreiben',
    icon: 'create-outline',
    href: '/create',
    prompt: 'Hilf mir, einen Beitrag für den Austausch zu schreiben. Frag mich zuerst, worum es geht.',
  },
  { id: 'poll', label: 'Umfrage starten', icon: 'bar-chart-outline', href: '/forum/new' },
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

export function exampleQuestions(placeName: string): string[] {
  return [
    `Was ist am Wochenende in ${placeName} los?`,
    `Was wurde zuletzt in der Politik in ${placeName} entschieden?`,
    `Welche Vereine gibt es in ${placeName}?`,
  ];
}
