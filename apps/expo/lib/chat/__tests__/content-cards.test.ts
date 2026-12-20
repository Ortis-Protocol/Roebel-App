jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import { inIdOrder } from '../content-cards';
import { SLIDER_EDGE, SLIDER_GAP, eventCardWidth } from '../content-slider-layout';

test('cards keep the order of the answer and drop records that are gone', () => {
  expect(inIdOrder([{ id: 'a' }, { id: 'b' }], ['b', 'gone', 'a'])).toEqual([{ id: 'b' }, { id: 'a' }]);
});

test('a single event fills the row, several let the next one show at the screen edge', () => {
  expect(eventCardWidth(390, 1)).toBe(390 - 2 * SLIDER_EDGE);
  const width = eventCardWidth(390, 3);
  const nextStart = SLIDER_EDGE + width + SLIDER_GAP;
  expect(nextStart).toBeLessThan(390);
  expect(390 - nextStart).toBe(24);
});
