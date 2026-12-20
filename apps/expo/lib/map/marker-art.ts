/**
 * Illustrated map icons. The pictures (table `map_icons`) and which place gets
 * which (table `map_icon_rules`) live in Supabase only, also read by the web
 * admin; this module is the app's copy in memory.
 *
 * The last list is kept on the device, so the next start has it at once; a newer
 * list is stored in the background and used from the next start on. Swapping
 * pictures under a running map is unreliable, hence no live update.
 */
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';
import { buildEmojiFor, type EmojiFor, type IconRule } from './icon-rules';

type IconRow = { emoji: string; pin_url: string; image_url: string };
type IconSet = { icons: IconRow[]; rules: IconRule[] };

export type MarkerArt = {
  /** False until the list is known (or could not be loaded): draw nothing yet. */
  ready: boolean;
  /** 108 px, for pins. */
  pin: (emoji: string | null | undefined) => string | undefined;
  /** 216 px, for anything drawn larger than a pin. */
  large: (emoji: string | null | undefined) => string | undefined;
  /** The emoji (= icon key) assigned to a place. */
  emojiFor: EmojiFor;
};

const CACHE_KEY = 'map.icons.v2';
/** Offline without a stored list: give up waiting and use plain emoji. */
const LOAD_TIMEOUT_MS = 8_000;

/** U+FE0F is optional in stored emoji, so both spellings match. */
const bare = (emoji: string) => emoji.replace(/\uFE0F/g, '');

export function buildMarkerArt({ icons, rules }: IconSet, ready = true): MarkerArt {
  const byEmoji = new Map(icons.map((row) => [bare(row.emoji), row]));
  const find = (emoji: string | null | undefined) => (emoji ? byEmoji.get(bare(emoji)) : undefined);
  return {
    ready,
    pin: (e) => find(e)?.pin_url,
    large: (e) => find(e)?.image_url,
    emojiFor: buildEmojiFor(rules),
  };
}

const EMPTY: IconSet = { icons: [], rules: [] };

let current = buildMarkerArt(EMPTY, false);
let started = false;
const listeners = new Set<() => void>();

function publish(next: MarkerArt) {
  current = next;
  listeners.forEach((listener) => listener());
}

async function fetchIconSet(): Promise<IconSet | null> {
  const [icons, rules] = await Promise.all([
    supabase.from('map_icons').select('emoji, pin_url, image_url').order('sort'),
    supabase.from('map_icon_rules').select('entity_type, match, value, map_icons(emoji)').order('sort'),
  ]);
  if (icons.error || rules.error || !icons.data?.length || !rules.data?.length) return null;
  const ruleRows = rules.data as unknown as (Omit<IconRule, 'emoji'> & { map_icons: { emoji: string } })[];
  return {
    icons: icons.data as unknown as IconRow[],
    rules: ruleRows.map(({ map_icons, ...rule }) => ({ ...rule, emoji: map_icons.emoji })),
  };
}

async function load() {
  try {
    const stored = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? 'null') as IconSet | null;
    if (stored?.icons?.length && stored.rules?.length) publish(buildMarkerArt(stored));
  } catch {
    // An unreadable copy is the same as none.
  }
  const giveUp = setTimeout(() => {
    if (!current.ready) publish(buildMarkerArt(EMPTY));
  }, LOAD_TIMEOUT_MS);
  try {
    const fresh = await fetchIconSet();
    if (fresh) {
      if (!current.ready) publish(buildMarkerArt(fresh));
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
    }
  } catch {
    // Offline: the stored list or plain emoji stay.
  } finally {
    clearTimeout(giveUp);
    if (!current.ready) publish(buildMarkerArt(EMPTY));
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
