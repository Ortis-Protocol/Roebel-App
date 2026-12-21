jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import { inIdOrder } from '../content-cards';
import { contentCardView, dayTag } from '../content-card-view';
import { SLIDER_EDGE, centeredInset, chatCardWidth, eventCardWidth } from '../content-slider-layout';

test('cards keep the order of the answer and drop records that are gone', () => {
  expect(inIdOrder([{ id: 'a' }, { id: 'b' }], ['b', 'gone', 'a'])).toEqual([{ id: 'b' }, { id: 'a' }]);
});

test('a card takes about two thirds of the screen so the next one shows beside it', () => {
  expect(chatCardWidth(390)).toBe(257);
  expect(chatCardWidth(1024)).toBe(300);
  expect(chatCardWidth(300)).toBe(220);
  expect(SLIDER_EDGE + chatCardWidth(390)).toBeLessThan(390 - 60);
});

test('a lone card sits in the middle of the screen', () => {
  const w = chatCardWidth(390);
  const inset = centeredInset(390, w);
  expect(inset * 2 + w).toBeGreaterThanOrEqual(389);
  expect(inset * 2 + w).toBeLessThanOrEqual(391);
});

test('an event card shows organizer, day, time and place, and marks a cancelled event', () => {
  const view = contentCardView('events', {
    id: 'e1',
    title: 'Weihnachtsmarkt',
    date: '2026-12-26',
    time: '17:30:00',
    location: 'Marktplatz, 17207 Röbel/Müritz',
    organizer_name: 'Stadt Röbel',
    image_url: 'https://x/poster.jpg',
    is_cancelled: true,
  } as any);
  expect(view).toMatchObject({
    title: 'Weihnachtsmarkt',
    subtitle: 'Marktplatz',
    muted: '17:30 Uhr · Von Stadt Röbel',
    poster: true,
    tag: null,
    badge: 'Abgesagt',
  });
});

test('the day tag reads like the Explore hero cards', () => {
  const now = new Date(2026, 11, 21, 10);
  expect(dayTag('2026-12-21', now)).toBe('Heute');
  expect(dayTag('2026-12-22', now)).toBe('Morgen');
  expect(dayTag('2026-12-26', now)).toBe('Samstag');
  expect(dayTag('2027-01-03', now)).toBe('So., 3. Jan.');
});

test('event cards are wider than the other cards but the next one still peeks in', () => {
  expect(eventCardWidth(390)).toBe(320);
  expect(SLIDER_EDGE + eventCardWidth(390) + 12).toBeLessThan(390);
});

test('a listing shows its price, a free one says Gratis', () => {
  const base = { id: 'l1', title: 'Fahrrad', category: 'x', condition: null, neighborhood: null, media_urls: [], status: 'active' };
  expect(contentCardView('listings', { ...base, price: 0, price_type: 'free' } as any).strong).toBe('Gratis');
  expect(contentCardView('listings', { ...base, price: 40, price_type: 'fixed' } as any).strong).toMatch(/40,00\s€/);
});
