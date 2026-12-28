import { useEffect, useState } from "react";

const cache = new Map<string, Promise<unknown>>();

export type Loaded<T> = { data: T | undefined; error: Error | undefined; loading: boolean };

/** One request per key for the lifetime of the page; a failed request may be retried. */
export function load<T>(key: string, loader: () => Promise<T>): Promise<T> {
  let hit = cache.get(key) as Promise<T> | undefined;
  if (!hit) {
    hit = loader();
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

export function useData<T>(key: string, loader: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { key: string }>({ key, data: undefined, error: undefined, loading: true });
  useEffect(() => {
    let live = true;
    setState({ key, data: undefined, error: undefined, loading: true });
    load(key, loader).then(
      (data) => live && setState({ key, data, error: undefined, loading: false }),
      (error: Error) => live && setState({ key, data: undefined, error, loading: false }),
    );
    return () => {
      live = false;
    };
    // The key identifies the request; the loader closure is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (state.key !== key) return { data: undefined, error: undefined, loading: true };
  return state;
}
