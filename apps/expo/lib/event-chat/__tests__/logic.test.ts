import { appendOlder, eventPhase, mergeNewest, rowLayout, splitLinks, summaryLabel, toggleReaction, withPending } from '../logic';
import type { EventChatMessage } from '../types';

const msg = (id: string, minute: number, over: Partial<EventChatMessage> = {}): EventChatMessage => ({
  id, member_id: 'a', name: 'Anna', username: 'anna', avatar_url: null, organiser: false, own: false, body: id,
  photos: [], reply_to: null, reactions: [], created_at: new Date(2026, 11, 17, 12, minute).toISOString(), deleted: false, ...over,
});

describe('event chat logic', () => {
  it('the newest page replaces its range and keeps older pages', () => {
    const current = [msg('3', 3), msg('gone', 2), msg('1', 1)];
    const page = [msg('4', 4), msg('3', 3, { body: 'neu' }), msg('2', 2)];
    expect(mergeNewest(current, page, true).map((m) => m.id)).toEqual(['4', '3', '2', '1']);
    expect(mergeNewest(current, page, false).map((m) => m.id)).toEqual(['4', '3', '2']);
    expect(appendOlder(page, [msg('2', 2), msg('1', 1)]).map((m) => m.id)).toEqual(['4', '3', '2', '1']);
  });

  it('a sent message replaces its local copy', () => {
    const pending = [msg('5', 5, { delivery: 'sending' }), msg('4', 4, { delivery: 'sending' })];
    expect(withPending(pending, [msg('4', 4)]).map((m) => [m.id, m.delivery])).toEqual([['5', 'sending'], ['4', undefined]]);
  });

  it('toggles reactions', () => {
    const one = toggleReaction(msg('1', 1), '👍', true);
    expect(one.reactions).toEqual([{ emoji: '👍', count: 1, mine: true }]);
    expect(toggleReaction(one, '👍', true)).toBe(one);
    expect(toggleReaction(one, '👍', false).reactions).toEqual([]);
    const others = msg('2', 2, { reactions: [{ emoji: '👍', count: 2, mine: false }] });
    expect(toggleReaction(others, '👍', true).reactions).toEqual([{ emoji: '👍', count: 3, mine: true }]);
  });

  it('knows whether the event is ahead, today or over', () => {
    const now = new Date(2026, 11, 17, 23, 30);
    expect(eventPhase('2026-12-18', now)).toBe('before');
    expect(eventPhase('2026-12-17', now)).toBe('today');
    expect(eventPhase('2026-12-16', now)).toBe('after');
  });

  it('finds links without trailing punctuation', () => {
    expect(splitLinks('Siehe https://ortis.app/a. Danke')).toEqual([
      { text: 'Siehe ' }, { text: 'https://ortis.app/a', url: 'https://ortis.app/a' }, { text: '. Danke' },
    ]);
    expect(splitLinks('nur Text')).toEqual([{ text: 'nur Text' }]);
  });

  it('groups runs by person and day', () => {
    const list = [msg('3', 3), msg('2', 2), msg('1', 1, { member_id: 'b' })];
    expect(rowLayout(list, 0)).toEqual({ newDay: false, first: false, last: true });
    expect(rowLayout(list, 1)).toEqual({ newDay: false, first: true, last: false });
    expect(rowLayout(list, 2)).toEqual({ newDay: true, first: true, last: true });
  });

  it('labels', () => {
    expect(summaryLabel(0, 0)).toBe('');
    expect(summaryLabel(2, 0)).toBe('2 Personen dabei');
    expect(summaryLabel(1, 3)).toBe('1 Person · 3 Nachrichten');
  });
});
