// What a person can create from the chat page. Most kinds run as a conversation with the
// assistant, which collects the details and shows an approval card before anything is published
// (agent tools submit_event, create_org_event, create_listing, create_feed_post). Founding an
// organisation deploys a Safe on-chain and stays its own wizard: that tile only links there.

export type ChatSubmissionKey = 'event' | 'listing' | 'service' | 'post' | 'create-org';

export type ChatSubmission = {
  key: ChatSubmissionKey;
  /** Tile label; "\n" marks the preferred line break. */
  label: string;
  /** First message sent to the assistant. Absent for tiles that only link to a screen. */
  starter?: string;
  /** The form this kind had before: opened when the chat cannot start, or always without a starter. */
  href: string;
  params?: Record<string, string>;
};

const ASK = 'Frag mich nach den Angaben, die noch fehlen.';

/** Tiles on the chat page, for a personal account or for the organisation `orgName`. */
export function chatSubmissions(orgName?: string | null): ChatSubmission[] {
  const org = orgName?.trim();
  if (org) {
    return [
      {
        key: 'event',
        label: 'Veranstaltung\nerstellen',
        starter: `Ich möchte eine Veranstaltung für ${org} erstellen. ${ASK} Ich kann dir auch ein Foto vom Plakat schicken.`,
        href: '/submit-event',
      },
      {
        key: 'listing',
        label: 'Anzeige\nerstellen',
        starter: `Ich möchte für ${org} eine Anzeige im Marktplatz erstellen. ${ASK}`,
        href: '/create-listing',
        params: { listingType: 'product' },
      },
      {
        key: 'service',
        label: 'Dienstleistung\nanbieten',
        starter: `Ich möchte für ${org} eine Dienstleistung im Marktplatz anbieten. ${ASK}`,
        href: '/create-listing',
        params: { listingType: 'service' },
      },
      {
        key: 'post',
        label: 'Beitrag\nschreiben',
        starter: `Ich möchte für ${org} einen Beitrag veröffentlichen. Hilf mir beim Formulieren.`,
        href: '/create',
      },
    ];
  }
  return [
    {
      key: 'event',
      label: 'Veranstaltung\neinsenden',
      starter: `Ich möchte eine Veranstaltung einreichen. ${ASK} Ich kann dir auch ein Foto vom Plakat schicken.`,
      href: '/submit-event',
    },
    {
      key: 'listing',
      label: 'Anzeige\nerstellen',
      starter: `Ich möchte eine Anzeige im Marktplatz erstellen. ${ASK}`,
      href: '/create-listing',
    },
    {
      key: 'service',
      label: 'Dienstleistung\nanbieten',
      starter: `Ich möchte eine Dienstleistung im Marktplatz anbieten. ${ASK}`,
      href: '/create-listing',
      params: { listingType: 'service' },
    },
    {
      key: 'post',
      label: 'Beitrag\nschreiben',
      starter: 'Ich möchte einen Beitrag veröffentlichen. Hilf mir beim Formulieren.',
      href: '/create',
    },
    { key: 'create-org', label: 'Durchstarten', href: '/create-org' },
  ];
}

/** The submission a `?submit=` link on the chat page asks for, or null. */
export function submissionForParam(param: unknown, orgName?: string | null): ChatSubmission | null {
  if (typeof param !== 'string') return null;
  return chatSubmissions(orgName).find((s) => s.key === param && !!s.starter) ?? null;
}
