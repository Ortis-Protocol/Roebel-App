/**
 * Shared-element transitions (Reanimated 4 `sharedTransitionTag`): a card's
 * poster travels into the detail page's flyer instead of the page sliding in.
 *
 * Android only for now: on iOS event cards open through expo-router's native
 * Link.Preview, which has its own animation.
 *
 * Remote kill switch: `app_settings.shared_transitions_enabled = 'false'`
 * turns it off for every client. The last value is cached, so a bad build can
 * be switched off from the next app start on (a tag only renders while ON).
 */
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";

const CACHE_KEY = "@shared_transitions_enabled";
const SUPPORTED = Platform.OS === "android";

let enabled = SUPPORTED;
const listeners = new Set<() => void>();

function set(next: boolean) {
  const v = SUPPORTED && next;
  if (v === enabled) return;
  enabled = v;
  listeners.forEach((l) => l());
}

let loaded = false;
/** Called once at app start: cached value first, then the remote flag. */
export function loadSharedTransitionsFlag(): void {
  if (loaded || !SUPPORTED) return;
  loaded = true;
  AsyncStorage.getItem(CACHE_KEY)
    .then((v) => {
      if (v === "false") set(false);
    })
    .catch(() => undefined);
  void (async () => {
    try {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "shared_transitions_enabled")
        .maybeSingle();
      const raw = (data as { value?: unknown } | null)?.value;
      const on = raw == null ? true : String(raw).replace(/"/g, "") !== "false";
      set(on);
      await AsyncStorage.setItem(CACHE_KEY, on ? "true" : "false");
    } catch {
      // Network / table errors keep the current value.
    }
  })();
}

export function useSharedTransitionsEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => enabled,
    () => enabled
  );
}

/** One tag per event poster: card ↔ detail flyer. */
export const eventPosterTag = (eventId: string) => `event-poster-${eventId}`;
