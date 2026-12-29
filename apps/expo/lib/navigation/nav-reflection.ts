/**
 * Which row of pictures the glass pill reflects. One store per screen: the screen creates it
 * (useCreateNavReflection) and provides it around its rows AND its bottom bar. Rows report to it,
 * components/navigation/NavReflection draws it. Rows on screens without a provider do nothing.
 *
 * The row swiped last is the one reflected. It fades as the page scrolls away from it and returns
 * when the page comes back.
 */
import { createContext, useContext, useState } from 'react';
import { makeMutable, withTiming, type SharedValue } from 'react-native-reanimated';
import { MOTION_TIMING } from '@/constants/motion';
import type { ReflectionLayout } from './reflection-strip';

export type ReflectionSource = {
  id: string;
  /** The row's horizontal scroll offset, written on the UI thread. */
  x: SharedValue<number>;
  /** Endless decks: length of one loop; 0 for a normal row. */
  loop: number;
  uris: readonly (string | null)[];
  layout: ReflectionLayout;
};

export type NavReflectionStore = {
  get: () => ReflectionSource | null;
  subscribe: (listener: () => void) => () => void;
  /** Reflect this row from now on. */
  show: (source: ReflectionSource) => void;
  /** New pictures or sizes for a row; ignored unless it is the one shown. */
  update: (source: ReflectionSource) => void;
  hide: (id: string) => void;
  /** Vertical distance the page has scrolled so far. */
  travel: SharedValue<number>;
  /** `travel` at the moment the shown row was swiped. */
  anchor: SharedValue<number>;
};

function createStore(): NavReflectionStore {
  let current: ReflectionSource | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ReflectionSource | null) => {
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  };
  const travel = makeMutable(0);
  const anchor = makeMutable(0);
  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show: (source) => {
      // Glides, so a row that had faded out comes back softly.
      anchor.set(withTiming(travel.get(), MOTION_TIMING.tray));
      set(source);
    },
    update: (source) => {
      if (current?.id === source.id) set(source);
    },
    hide: (id) => {
      if (current?.id === id) set(null);
    },
    travel,
    anchor,
  };
}

const NavReflectionContext = createContext<NavReflectionStore | null>(null);

export const NavReflectionProvider = NavReflectionContext.Provider;

export function useCreateNavReflection(): NavReflectionStore {
  const [store] = useState(createStore);
  return store;
}

export function useNavReflection(): NavReflectionStore | null {
  return useContext(NavReflectionContext);
}
