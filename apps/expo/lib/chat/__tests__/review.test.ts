import { approvalToReview, reviewContent, reviewCopy } from '../review';
import type { ChatPart } from '../types';

type ApprovalPart = Extract<ChatPart, { type: 'approval' }>;

const event: ApprovalPart = {
  type: 'approval',
  actionId: 'a1',
  tool: 'submit_event',
  risk: 'public',
  title: 'Freigabe: öffentliche Aktion',
  summary: 'Veranstaltung einreichen: Konzert',
  preview: {
    kind: 'event',
    fields: [
      { label: 'Titel', value: 'Konzert' },
      { label: 'Wann', value: '20.12.2026, 19:00 Uhr' },
      { label: 'Wo', value: 'Marienkirche' },
    ],
    body: 'Musik zum Advent.',
  },
  status: 'pending',
  canAlwaysAllow: true,
};

describe('reviewContent', () => {
  it('lifts title and date out of the fields and keeps the rest', () => {
    const c = reviewContent(event);
    expect(c.title).toBe('Konzert');
    expect(c.subtitle).toBe('20.12.2026, 19:00 Uhr');
    expect(c.rows).toEqual([{ label: 'Wo', value: 'Marienkirche' }]);
    expect(c.body).toBe('Musik zum Advent.');
  });

  it('names an unknown action by its summary, once', () => {
    const c = reviewContent({ summary: 'Datei ablegen', preview: { kind: 'generic', fields: [], body: 'Datei ablegen' } });
    expect(c.title).toBe('Datei ablegen');
    expect(c.body).toBeNull();
  });

  it('never shows a wallet address', () => {
    const wallet = `0x${'a'.repeat(40)}`;
    const c = reviewContent({
      summary: 's',
      preview: { kind: 'transfer', fields: [{ label: 'An', value: wallet }, { label: 'Betrag', value: '5 Röbel Münzen' }], body: wallet },
    });
    expect(JSON.stringify(c)).not.toContain('0x');
    expect(c.title).toBe('5 Röbel Münzen');
  });
});

describe('reviewCopy', () => {
  it('names the button after the action, with a neutral fallback', () => {
    expect(reviewCopy(event).cta).toBe('Event einreichen');
    expect(reviewCopy({ tool: 'mcp_x', risk: 'external' }).cta).toBe('Bestätigen');
    expect(reviewCopy({ tool: 'x', risk: 'money' }).cta).toBe('Mit Wallet bestätigen');
  });
});

describe('approvalToReview', () => {
  it('opens only an open card in the newest bot message', () => {
    expect(approvalToReview([{ role: 'bot', parts: [event] }])).toBe('a1');
    expect(approvalToReview([{ role: 'bot', parts: [{ ...event, status: 'executed' }] }])).toBeNull();
    expect(approvalToReview([{ role: 'bot', parts: [event] }, { role: 'user', parts: [] }])).toBeNull();
    expect(approvalToReview([])).toBeNull();
  });
});
