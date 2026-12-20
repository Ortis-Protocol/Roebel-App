/**
 * Illustrated map icons. The pictures live in Supabase only (table `map_icons`,
 * also read by the web admin); this module is the app's copy in memory.
 *
 * The last list is kept on the device, so the next start has it at once; a newer
 * list is stored in the background and used from the next start on. Swapping
 * pictures under a running map is unreliable, hence no live update.
 */
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';

type IconRow = { emoji: string; pin_url: string; image_url: string };

export type MarkerArt = {
  /** False until the list is known (or could not be loaded): draw nothing yet. */
  ready: boolean;
  /** 108 px, for pins. */
  pin: (emoji: string | null | undefined) => string | undefined;
  /** 216 px, for anything drawn larger than a pin. */
  large: (emoji: string | null | undefined) => string | undefined;
};

const CACHE_KEY = 'map.icons.v1';
/** Offline without a stored list: give up waiting and use plain emoji. */
const LOAD_TIMEOUT_MS = 8_000;

/** U+FE0F is optional in stored emoji, so both spellings match. */
const bare = (emoji: string) => emoji.replace(/\uFE0F/g, '');

export function buildMarkerArt(rows: IconRow[], ready = true): MarkerArt {
  const byEmoji = new Map(rows.map((row) => [bare(row.emoji), row]));
  const find = (emoji: string | null | undefined) => (emoji ? byEmoji.get(bare(emoji)) : undefined);
  return { ready, pin: (e) => find(e)?.pin_url, large: (e) => find(e)?.image_url };
}

let current = buildMarkerArt([], false);
let started = false;
const listeners = new Set<() => void>();

function publish(next: MarkerArt) {
  current = next;
  listeners.forEach((listener) => listener());
}

async function fetchRows(): Promise<IconRow[] | null> {
  const { data, error } = await supabase.from('map_icons').select('emoji, pin_url, image_url').order('sort');
  return error || !data?.length ? null : (data as unknown as IconRow[]);
}

async function load() {
  try {
    const stored = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? 'null') as IconRow[] | null;
    if (stored?.length) publish(buildMarkerArt(stored));
  } catch {
    // An unreadable copy is the same as none.
  }
  const giveUp = setTimeout(() => {
    if (!current.ready) publish(buildMarkerArt([]));
  }, LOAD_TIMEOUT_MS);
  try {
    const rows = await fetchRows();
    if (rows) {
      if (!current.ready) publish(buildMarkerArt(rows));
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(rows));
    }
  } catch {
    // Offline: the stored list or plain emoji stay.
  } finally {
    clearTimeout(giveUp);
    if (!current.ready) publish(buildMarkerArt([]));
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMarkerArt(): MarkerArt {
  const art = useSyncExternalStore(subscribe, () => current, () => current);
  useEffect(() => {
    if (started) return;
    started = true;
    void load();
  }, []);
  return art;
}
