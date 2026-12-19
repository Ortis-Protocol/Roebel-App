/** What the review page says about a submission that waits for the person's yes. Pure. */
import type { ApprovalPreview, ChatPart } from './types';

type ApprovalPart = Extract<ChatPart, { type: 'approval' }>;

export type ReviewCopy = {
  headline: string;
  /** Headline once it went through. */
  done: string;
  /** The one black button. */
  cta: string;
  busy: string;
  /** Status pill on the card once it went through. */
  doneLabel: string;
};

export type ReviewContent = {
  title: string | null;
  subtitle: string | null;
  rows: { label: string; value: string }[];
  body: string | null;
  imageUrl: string | null;
};

const PUBLISH = { busy: 'Wird veröffentlicht …', doneLabel: 'Veröffentlicht' };
const SEND = { busy: 'Wird gesendet …', doneLabel: 'Gesendet' };
const SUBMIT = { busy: 'Wird eingereicht …', doneLabel: 'Eingereicht' };

const COPY: Record<string, ReviewCopy> = {
  submit_event: { headline: 'Dein Event ist bereit', done: 'Dein Event ist eingereicht', cta: 'Event einreichen', ...SUBMIT },
  create_org_event: { headline: 'Euer Event ist bereit', done: 'Geschafft', cta: 'Event einreichen', ...SUBMIT },
  request_event_listing: { headline: 'Deine Anfrage ist bereit', done: 'Deine Anfrage ist unterwegs', cta: 'Anfrage senden', ...SEND },
  create_listing: { headline: 'Deine Anzeige ist bereit', done: 'Deine Anzeige ist online', cta: 'Anzeige veröffentlichen', ...PUBLISH },
  create_feed_post: { headline: 'Dein Beitrag ist bereit', done: 'Dein Beitrag ist online', cta: 'Beitrag veröffentlichen', ...PUBLISH },
  comment_on_post: { headline: 'Dein Kommentar ist bereit', done: 'Dein Kommentar ist online', cta: 'Kommentar veröffentlichen', ...PUBLISH },
  set_mittagstisch: { headline: 'Deine Wochenkarte ist bereit', done: 'Deine Wochenkarte ist online', cta: 'Wochenkarte veröffentlichen', ...PUBLISH },
  send_direct_message: { headline: 'Deine Nachricht ist bereit', done: 'Deine Nachricht ist gesendet', cta: 'Nachricht senden', ...SEND },
  send_email: { headline: 'Deine E-Mail ist bereit', done: 'Deine E-Mail ist gesendet', cta: 'E-Mail senden', ...SEND },
  transfer_muenzen: { headline: 'Röbel Münzen senden?', done: 'Röbel Münzen gesendet', cta: 'Mit Wallet bestätigen', busy: 'Wird signiert …', doneLabel: 'Gesendet' },
};

const FALLBACK: ReviewCopy = {
  headline: 'Alles bereit',
  done: 'Erledigt',
  cta: 'Bestätigen',
  busy: 'Wird ausgeführt …',
  doneLabel: 'Erledigt',
};

export function reviewCopy(part: Pick<ApprovalPart, 'tool' | 'risk'>): ReviewCopy {
  return COPY[part.tool] ?? (part.risk === 'money' ? COPY.transfer_muenzen : FALLBACK);
}

const ADDRESS = /0x[a-fA-F0-9]{40}/g;

/** Wallet addresses are never shown, whatever the model wrote. */
export function maskAddresses(value: string): string {
  return value.replace(ADDRESS, 'Wallet');
}

/** Fields that become the card's title and the line under it, per kind of preview. */
const LEAD: Partial<Record<ApprovalPreview['kind'], { title: string; subtitle?: string }>> = {
  event: { title: 'Titel', subtitle: 'Wann' },
  listing: { title: 'Titel', subtitle: 'Preis' },
  message: { title: 'An' },
  email: { title: 'Betreff', subtitle: 'An' },
  transfer: { title: 'Betrag', subtitle: 'An' },
  generic: { title: 'Lokal' },
};

export function reviewContent(part: Pick<ApprovalPart, 'preview' | 'summary'>): ReviewContent {
  const { preview } = part;
  const lead = LEAD[preview.kind];
  const take = (label?: string) => preview.fields.find((f) => f.label === label)?.value.trim() || null;
  const title = take(lead?.title);
  const subtitle = take(lead?.subtitle);
  const used = [title && lead?.title, subtitle && lead?.subtitle];
  const address = preview.kind === 'transfer' || preview.kind === 'email' ? 'an ' : '';
  const body = preview.body?.trim() || null;
  return {
    // A post or comment speaks for itself; everything else needs a name.
    title: title ? maskAddresses(title) : preview.kind === 'post' ? null : maskAddresses(part.summary),
    subtitle: subtitle ? address + maskAddresses(subtitle) : null,
    rows: preview.fields
      .filter((f) => !used.includes(f.label) && f.value.trim())
      .map((f) => ({ label: f.label, value: maskAddresses(f.value.trim()) })),
    body: body && body !== part.summary ? maskAddresses(body) : null,
    imageUrl: preview.imageUrl ?? null,
  };
}

/** Result note of a card the person sent back with changes (server: CHANGES_NOTE). */
export const CHANGES_NOTE = 'Wird geändert.';

/** The submission an answer just asked to confirm: the newest open card of the last message. */
export function approvalToReview(messages: { role: string; parts: ChatPart[] }[]): string | null {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'bot') return null;
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const p = last.parts[i];
    if (p.type === 'approval' && p.status === 'pending') return p.actionId;
  }
  return null;
}
