jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/context/UserContext', () => ({ useUser: () => ({ user: null }) }));

import { ageFrom, defaultNavBarStyle, parseNavBarStyle } from '../nav-bar-style';

const TODAY = new Date(2026, 11, 18);
const USER = { wallet_address: '0xabc' };
const YOUNG = '2000-01-01';
const OLD = '1960-01-01';

/** A cold start with this storage; the modules keep state, so each case loads them fresh. */
async function boot(items: { style?: string; user?: object; birthDate?: string }) {
  jest.resetModules();
  const storage = require('@react-native-async-storage/async-storage');
  const AsyncStorage = storage.default ?? storage;
  await AsyncStorage.clear();
  if (items.style) await AsyncStorage.setItem('settings.navBarStyle.v1', items.style);
  if (items.user) await AsyncStorage.setItem('@cached_user', JSON.stringify(items.user));
  if (items.birthDate) {
    await AsyncStorage.setItem('place.prefs.v1', JSON.stringify({ prefs: { birthDate: items.birthDate } }));
  }
  const nav = require('../nav-bar-style') as typeof import('../nav-bar-style');
  const users = require('../user-cache') as typeof import('../user-cache');
  const place = require('../place-prefs') as typeof import('../place-prefs');
  await nav.loadNavBarStyle();
  return { nav, users, place, AsyncStorage };
}

describe('nav bar style default', () => {
  it('counts full years', () => {
    expect(ageFrom('1986-12-18', TODAY)).toBe(40);
    expect(ageFrom('1986-12-19', TODAY)).toBe(39);
    expect(ageFrom(null, TODAY)).toBeNull();
    expect(ageFrom('kaputt', TODAY)).toBeNull();
    expect(ageFrom('2030-01-01', TODAY)).toBeNull();
  });

  it('is glass only for signed-in people under 40', () => {
    expect(defaultNavBarStyle({ signedIn: true, birthDate: '1986-12-19' }, TODAY)).toBe('glass');
    expect(defaultNavBarStyle({ signedIn: true, birthDate: '1986-12-18' }, TODAY)).toBe('standard');
    expect(defaultNavBarStyle({ signedIn: true, birthDate: null }, TODAY)).toBe('standard');
    expect(defaultNavBarStyle({ signedIn: false, birthDate: YOUNG }, TODAY)).toBe('standard');
  });

  it('treats unknown stored values as no choice', () => {
    expect(parseNavBarStyle('glass')).toBe('glass');
    expect(parseNavBarStyle('standard')).toBe('standard');
    expect(parseNavBarStyle(null)).toBeNull();
    expect(parseNavBarStyle('liquid')).toBeNull();
  });
});

describe('nav bar style store', () => {
  it('resolves the default from sign-in and birthday', async () => {
    expect((await boot({})).nav.getNavBarStyle()).toBe('standard');
    expect((await boot({ birthDate: YOUNG })).nav.getNavBarStyle()).toBe('standard');
    expect((await boot({ user: USER, birthDate: YOUNG })).nav.getNavBarStyle()).toBe('glass');
    expect((await boot({ user: USER, birthDate: OLD })).nav.getNavBarStyle()).toBe('standard');
  });

  it('a stored choice beats the default', async () => {
    expect((await boot({ style: 'glass' })).nav.getNavBarStyle()).toBe('glass');
    expect((await boot({ style: 'standard', user: USER, birthDate: YOUNG })).nav.getNavBarStyle()).toBe('standard');
  });

  it('follows birthday, sign-in and logout while running', async () => {
    const { nav, users, place } = await boot({ user: USER });
    expect(nav.getNavBarStyle()).toBe('standard');
    await place.savePlacePrefs({ birthDate: YOUNG });
    expect(nav.getNavBarStyle()).toBe('glass');
    await users.saveCachedUser(null);
    expect(nav.getNavBarStyle()).toBe('standard');
    await users.saveCachedUser(USER as never);
    expect(nav.getNavBarStyle()).toBe('glass');
  });

  it('a choice applies immediately, persists and survives logout', async () => {
    const { nav, users, AsyncStorage } = await boot({});
    const p = nav.setNavBarStyle('glass');
    expect(nav.getNavBarStyle()).toBe('glass');
    await p;
    expect(await AsyncStorage.getItem('settings.navBarStyle.v1')).toBe('glass');
    await users.saveCachedUser(null);
    expect(nav.getNavBarStyle()).toBe('glass');
  });
});
