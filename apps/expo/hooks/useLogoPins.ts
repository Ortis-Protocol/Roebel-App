import { useEffect, useRef, useState } from 'react';

import { canLoadPin } from '@/lib/map/logo-pins';

/** The logo pin URLs that are ready to draw. Until then the pin keeps its illustration. */
export function useLoadedLogoPins(logoPins: Map<string, string>): ReadonlySet<string> {
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const asked = useRef(new Set<string>());

  useEffect(() => {
    const urls = [...new Set(logoPins.values())].filter((url) => !asked.current.has(url));
    if (urls.length === 0) return;
    urls.forEach((url) => asked.current.add(url));
    // One state update for the whole batch, so the map source is rebuilt once.
    Promise.all(urls.map(async (url) => ((await canLoadPin(url)) ? url : null))).then((results) => {
      const ready: string[] = [];
      results.forEach((url, i) => {
        if (url) ready.push(url);
        else asked.current.delete(urls[i]);
      });
      if (ready.length) setLoaded((prev) => new Set([...prev, ...ready]));
    });
  }, [logoPins]);

  return loaded;
}
