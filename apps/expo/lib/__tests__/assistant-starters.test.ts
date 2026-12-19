import { ASSISTANT_SHORTCUTS, exampleQuestions, FIXED_ANSWERS, fixedAnswerFor, shortcutTarget, typedPieces } from '../assistant/starters';

const byId = (id: string) => ASSISTANT_SHORTCUTS.find((s) => s.id === id)!;

describe('assistant shortcuts', () => {
  it('guides through the chat in Röbel', () => {
    expect(shortcutTarget(byId('event'), { publishesInRoebel: true }).kind).toBe('chat');
  });
  it('uses the form for other home towns, so the content is stored there', () => {
    expect(shortcutTarget(byId('event'), { publishesInRoebel: false })).toEqual({ kind: 'form', href: '/submit-event' });
  });
  it('always opens the form where the assistant has no tool', () => {
    expect(shortcutTarget(byId('org'), { publishesInRoebel: true })).toEqual({ kind: 'form', href: '/create-org' });
  });
  it('asks about the home town', () => {
    for (const q of exampleQuestions('Waren (Müritz)', { roebel: false })) expect(q).toContain('Waren (Müritz)');
  });
  it('offers waste dates and surveys only in Röbel', () => {
    expect(exampleQuestions('Röbel', { roebel: true })).toContain('Wann wird der Müll abgeholt?');
    expect(exampleQuestions('Waren (Müritz)', { roebel: false })).toHaveLength(3);
  });
});

describe('fixed answers', () => {
  it('every guided shortcut and both card questions answer at once', () => {
    for (const s of ASSISTANT_SHORTCUTS) if (s.prompt) expect(fixedAnswerFor(s.prompt, { roebel: true })?.id).toBe(s.id);
    expect(fixedAnswerFor('Wann wird der Müll abgeholt?', { roebel: true })?.reply).toEqual([{ type: 'live_card', card: 'waste' }]);
    expect(fixedAnswerFor('Welche Bürgerumfrage läuft gerade?', { roebel: true })?.id).toBe('survey');
  });
  it('leaves everything else to the assistant', () => {
    expect(fixedAnswerFor('Welche Vereine gibt es in Röbel?', { roebel: true })).toBeNull();
    expect(fixedAnswerFor('Wann wird der Müll abgeholt?', { roebel: false })).toBeNull();
  });
});

describe('typed answer', () => {
  it('adds up to the full text and never shows half a bold passage', () => {
    for (const a of FIXED_ANSWERS) {
      const part = a.reply[0];
      if (part.type !== 'text') continue;
      const pieces = typedPieces(part.text);
      expect(pieces.join('')).toBe(part.text);
      for (const p of pieces) expect((p.match(/\*\*/g) ?? []).length % 2).toBe(0);
    }
  });
});
