/**
 * Re-tap of the section that is already on screen ("scroll to top", "back to the chat list").
 *
 * With a bottom bar the host passes `onTabPress` to its own BottomNavigation. With the navigation
 * rail (wide windows) the one rail lives in the tab layout, outside every host, so the re-tap
 * travels through here: the rail emits, the focused host's BottomNavigation (which renders
 * nothing then, but stays mounted) forwards it to `onTabPress`.
 */
import type { MainTab } from './goToTab';

type Listener = (tab: MainTab) => void;
const listeners = new Set<Listener>();

export function emitTabRetap(tab: MainTab): void {
  listeners.forEach((l) => l(tab));
}

export function onTabRetap(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
