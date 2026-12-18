/**
 * Bottom-navigation style — Profil → Darstellung → "Navigationsleiste".
 *
 *   standard  the full-width bar every screen has always had
 *   glass     a floating glass pill inset from the screen edges
 *
 * Without a choice of their own, people get a default (Max 2026-12-18):
 *   signed in and under 40   glass (icons only)
 *   everyone else            standard (with labels): 40+, signed out, or no birthday given
 * The birthday is the device-local one from onboarding (lib/place-prefs); it never leaves the phone.
 *
 * The choice is device-local (AsyncStorage), like the rest of Darstellung. Module-level store +
 * subscribers so every mounted BottomNavigation flips at once. Hydration starts at import time and
 * publishes choice, sign-in and birthday together, so the bar does not flip between styles on a
 * cold start.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getPlacePrefs, getPlacePrefsSnapshot, subscribePlacePrefs } from '@/lib/place-prefs';
import { loadCachedUser, onCachedUserChange } from '@/lib/user-cache';

export type NavBarStyle = 'standard' | 'glass';

export const NAV_BAR_STYLE_KEY = 'settings.navBarStyle.v1';
/** From this age on the labelled full-width bar is the default. */
export const LABELLED_NAV_AGE = 40;

export const NAV_BAR_STYLE_OPTIONS: readonly { value: NavBarStyle; label: string; description: string }[] = [
  { value: 'standard', label: 'Standard', description: 'Mit Beschriftung, über die ganze Breite' },
  { value: 'glass', label: 'Glas', description: 'Schwebende Glasleiste, nur Symbole' },
];

/** Pure: a stored choice, or null when there is none (or it is unknown). */
export function parseNavBarStyle(raw: unknown): NavBarStyle | null {
  return raw === 'glass' || raw === 'standard' ? raw : null;
}

/** Pure: full years between an ISO date (YYYY-MM-DD) and today, or null without a valid date. */
export function ageFrom(birthDate: string | null | undefined, today: Date = new Date()): number | null {
  const m = birthDate?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hadBirthday =
    today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  const age = today.getFullYear() - Number(m[1]) - (hadBirthday ? 0 : 1);
  return age >= 0 ? age : null;
}

/** Pure: the style for someone who never picked one. */
export function defaultNavBarStyle(
  { signedIn, birthDate }: { signedIn: boolean; birthDate: string | null },
  today?: Date,
): NavBarStyle {
  const age = signedIn ? ageFrom(birthDate, today) : null;
  return age !== null && age < LABELLED_NAV_AGE ? 'glass' : 'standard';
}

let chosen: NavBarStyle | null = null;
let signedIn = false;
let hydrated = false;
let current: NavBarStyle = 'standard';
let loadPromise: Promise<NavBarStyle> | null = null;
const listeners = new Set<() => void>();

function recompute(): void {
  const next = chosen ?? defaultNavBarStyle({ signedIn, birthDate: getPlacePrefsSnapshot().birthDate });
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l());
}

export function loadNavBarStyle(): Promise<NavBarStyle> {
  if (!loadPromise) {
    // Changes that arrive while the reads below are running are newer than what they return.
    let sessionChanged = false;
    onCachedUserChange((next) => {
      sessionChanged = true;
      signedIn = next;
      if (hydrated) recompute();
    });
    subscribePlacePrefs(() => {
      if (hydrated) recompute();
    });
    loadPromise = (async () => {
      const [stored, user] = await Promise.all([
        AsyncStorage.getItem(NAV_BAR_STYLE_KEY).catch(() => null),
        loadCachedUser(),
        getPlacePrefs(),
      ]);
      chosen = chosen ?? parseNavBarStyle(stored);
      if (!sessionChanged) signedIn = !!user;
      hydrated = true;
      recompute();
      return current;
    })();
  }
  return loadPromise;
}

export function getNavBarStyle(): NavBarStyle {
  return current;
}

export async function setNavBarStyle(style: NavBarStyle): Promise<void> {
  // Apply first so the switch is instant; persistence is best-effort.
  chosen = style;
  recompute();
  try {
    await AsyncStorage.setItem(NAV_BAR_STYLE_KEY, style);
  } catch {
    // Stays applied for this session.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNavBarStyle(): NavBarStyle {
  return useSyncExternalStore(subscribe, getNavBarStyle, getNavBarStyle);
}

void loadNavBarStyle();
