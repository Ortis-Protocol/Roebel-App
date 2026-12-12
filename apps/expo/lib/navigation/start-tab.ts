/**
 * The section the app opens on (Max 2026-12-10: the Röbel App always starts on Erkunden).
 *
 * One place decides it, so a later "Startseite" choice in the settings only has to change
 * `startTabFor`. Org accounts start on Austausch: their bar has no Erkunden (shell-tabs.ts).
 *
 * The redirect from Austausch (app/(tabs)/index.tsx) fires once per app launch. "Launch" is a
 * mount of the root layout, not a JS process: on Android, leaving with the back button keeps the
 * JS context alive, and the next open must land on the start section again.
 */
import { isOrgAccount, type Account } from '../types';
import { onTabArrival, type MainTab } from './goToTab';

export function startTabFor(account: Account | null): MainTab {
  return isOrgAccount(account) ? 'home' : 'explore';
}

let startRedirectDone = false;
// The person picked Austausch in the bottom bar before the redirect landed: respect that.
let homeChosen = false;
onTabArrival((tab) => {
  if (tab === 'home') homeChosen = true;
});

/** Pure read, safe during render: should this landing on Austausch move to the start section? */
export function shouldRedirectToStart(account: Account | null): boolean {
  return !startRedirectDone && !homeChosen && startTabFor(account) !== 'home';
}

export function markStartRedirectDone(): void {
  startRedirectDone = true;
}

/** Called once per root-layout mount (a new app launch). */
export function resetStartRedirect(): void {
  startRedirectDone = false;
  homeChosen = false;
}
