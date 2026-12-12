jest.mock('expo-router', () => ({ router: { navigate: jest.fn(), dismissTo: jest.fn() } }));
import { goToTab } from '../navigation/goToTab';
import {
  markStartRedirectDone,
  resetStartRedirect,
  shouldRedirectToStart,
  startTabFor,
} from '../navigation/start-tab';
import type { Account } from '../types';

const personal = { account_type: 'personal' } as Account;
const org = { account_type: 'organisation' } as Account;

describe('start tab', () => {
  beforeEach(() => resetStartRedirect());

  it('opens on Erkunden, org accounts on Austausch', () => {
    expect(startTabFor(null)).toBe('explore');
    expect(startTabFor(personal)).toBe('explore');
    expect(shouldRedirectToStart(org)).toBe(false);
  });

  it('redirects once per launch and again after a relaunch', () => {
    expect(shouldRedirectToStart(personal)).toBe(true);
    markStartRedirectDone();
    expect(shouldRedirectToStart(personal)).toBe(false);
    resetStartRedirect();
    expect(shouldRedirectToStart(personal)).toBe(true);
  });

  it('respects Austausch picked in the bar before the redirect', () => {
    goToTab('home', '/explore');
    expect(shouldRedirectToStart(personal)).toBe(false);
  });
});
