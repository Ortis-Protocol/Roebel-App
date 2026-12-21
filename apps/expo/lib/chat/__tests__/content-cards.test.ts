jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import { inIdOrder } from '../content-cards';
import { contentCardView } from '../content-card-view';
import { SLIDER_EDGE, centeredInset, chatCardWidth } from '../content-slider-layout';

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
    eyebrow: 'Stadt Röbel',
    title: 'Weihnachtsmarkt',
    strong: 'Sa., 26. Dez.',
    muted: '17:30 Uhr · Marktplatz',
    poster: true,
    badge: 'Abgesagt',
  });
});

test('a listing shows its price, a free one says Gratis', () => {
  const base = { id: 'l1', title: 'Fahrrad', category: 'x', condition: null, neighborhood: null, media_urls: [], status: 'active' };
  expect(contentCardView('listings', { ...base, price: 0, price_type: 'free' } as any).strong).toBe('Gratis');
  expect(contentCardView('listings', { ...base, price: 40, price_type: 'fixed' } as any).strong).toMatch(/40,00\s€/);
});
