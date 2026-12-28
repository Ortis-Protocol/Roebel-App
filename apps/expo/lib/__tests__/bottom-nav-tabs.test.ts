jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  Easing: { bezier: () => (t: number) => t, linear: (t: number) => t },
  makeMutable: <T,>(value: T) => ({ value }),
  useAnimatedStyle: (fn: () => object) => fn(),
  withTiming: (v: number) => v,
}));

import { bottomNavItems } from '../../components/navigation/tab-items';

describe('bottomNavItems', () => {
  it('labels the org shell in German, in shell order', () => {
    expect(bottomNavItems(['home', 'dashboard', 'chat', 'profile']).map((t) => t.label)).toEqual([
      'Austausch',
      'Dashboard',
      'Chat',
      'Profil',
    ]);
  });

  it('labels the citizen shell', () => {
    expect(bottomNavItems(['home', 'search', 'explore', 'chat', 'profile']).map((t) => t.label)).toEqual([
      'Austausch',
      'Suche',
      'Erkunden',
      'Chat',
      'Profil',
    ]);
  });

  it('gives every item a stroke and a filled icon', () => {
    for (const t of bottomNavItems(['home', 'search', 'explore', 'dashboard', 'chat', 'profile'])) {
      expect(t.stroke).toBeTruthy();
      expect(t.filled).toBeTruthy();
    }
  });
});
