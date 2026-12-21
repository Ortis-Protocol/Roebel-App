/** The last searches on this device (never sent anywhere). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fold } from './normalize';

const KEY = 'search.recent.v1';
const MAX = 8;

export async function loadRecentSearches(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function save(list: string[]): void {
  AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});
}

/** Puts a search at the top; the same words typed differently count once. */
export function rememberSearch(list: string[], query: string): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (q.length < 2) return list;
  const next = [q, ...list.filter((x) => fold(x) !== fold(q))].slice(0, MAX);
  save(next);
  return next;
}

export function forgetSearch(list: string[], query: string): string[] {
  const next = list.filter((x) => x !== query);
  save(next);
  return next;
}
