// Quick-action tiles on the profile. Art is attached in ProfileActionGrid.
// Creating things (event, listing, service, post, organisation) lives on the chat page since
// 2026-12-19: see lib/chat/submissions.ts. The profile keeps one "Erstellen" tile that leads to the Suche tab,
// whose shortcuts start the same guided chats (lib/assistant/starters.ts).

export type ProfileActionKey =
  | 'abfallkalender'
  | 'governance'
  | 'create'
  | 'create-org'
  | 'submit-event'
  | 'create-listing'
  | 'create-service'
  | 'create-product'
  | 'org-ads'
  | 'org-dashboard'
  | 'tickets';

export type ProfileAction = {
  key: ProfileActionKey;
  /** Tile label; "\n" marks the preferred line break. */
  label: string;
  href: string;
  params?: Record<string, string>;
  /** Wrap navigation in the auth gate (org create actions). */
  auth?: boolean;
};

export const PERSONAL_PROFILE_ACTIONS: ProfileAction[] = [
  { key: 'abfallkalender', label: 'Abfall-\nkalender', href: '/abfallkalender' },
  { key: 'governance', label: 'Bürger-\nbefragung', href: '/governance' },
  { key: 'create', label: 'Erstellen', href: '/search' },
];

/**
 * Defined but deliberately kept out of the grid (Max 2026-09-23: hide the
 * ticket link on the profile). The route itself stays reachable — an event's
 * ticket CTA still leads there — so putting the tile back is one line.
 */
export const HIDDEN_PROFILE_ACTIONS: ProfileAction[] = [
  { key: 'tickets', label: 'Meine\nTickets', href: '/tickets' },
];
