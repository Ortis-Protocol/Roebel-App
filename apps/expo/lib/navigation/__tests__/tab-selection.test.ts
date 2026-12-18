jest.mock('react-native-reanimated', () => ({
  Easing: { out: (e: unknown) => e, cubic: 'cubic' },
  makeMutable: (v: number) => ({ value: v }),
  withTiming: (to: number) => to,
}));

import {
  __resetTabSelection,
  arriveTab,
  highlightIndex,
  moveHighlight,
  pendingTab,
  pressTab,
} from '../tab-selection';

describe('tab-selection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    __resetTabSelection();
  });
  afterEach(() => jest.useRealTimers());

  it('keeps a pressed tab pending until its section arrives', () => {
    pressTab('explore');
    expect(pendingTab()).toBe('explore');
    arriveTab('home'); // another section focusing does not clear it
    expect(pendingTab()).toBe('explore');
    arriveTab('explore');
    expect(pendingTab()).toBeNull();
  });

  it('drops a press that never lands', () => {
    pressTab('profile');
    jest.advanceTimersByTime(2000);
    expect(pendingTab()).toBeNull();
  });

  it('a later press replaces the earlier one', () => {
    pressTab('explore');
    pressTab('chat');
    expect(pendingTab()).toBe('chat');
    jest.advanceTimersByTime(2000);
    expect(pendingTab()).toBeNull();
  });

  it('places the first highlight without sliding and ignores repeats', () => {
    expect(highlightIndex.value).toBe(-1);
    moveHighlight(2, true);
    expect(highlightIndex.value).toBe(2);
    highlightIndex.value = 99; // a repeat for the same target must not restart the slide
    moveHighlight(2, true);
    expect(highlightIndex.value).toBe(99);
    moveHighlight(4, true);
    expect(highlightIndex.value).toBe(4);
  });
});
