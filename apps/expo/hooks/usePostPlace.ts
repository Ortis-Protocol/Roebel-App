import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ROEBEL_AGS, usePlacePrefs } from '@/lib/place-prefs';
import { placeOptions, type PostablePlace } from '@/lib/guest-posts';
import type { FeedType } from '@/lib/types/feed';

async function fetchPostablePlaces(): Promise<PostablePlace[]> {
  const { data, error } = await supabase.rpc('postable_places');
  if (error) throw error;
  return (data ?? []) as PostablePlace[];
}

/** Places the draft can be posted to, and the chosen one when it is not the home town. */
export function usePostPlace(draft: { placeAgs: string | null; feedType: FeedType }) {
  const { prefs } = usePlacePrefs();
  const { data } = useQuery({
    queryKey: ['postable-places'],
    queryFn: fetchPostablePlaces,
    staleTime: 60 * 60 * 1000,
  });

  return useMemo(() => {
    const home: PostablePlace = {
      ags: prefs.homeAgs ?? ROEBEL_AGS,
      name: (prefs.homeAgs ? prefs.homeName : null) ?? 'Röbel/Müritz',
    };
    const options = placeOptions(data ?? [], home);
    const guestPlace =
      draft.feedType === 'main' && draft.placeAgs && draft.placeAgs !== home.ags
        ? options.find((p) => p.ags === draft.placeAgs) ?? null
        : null;
    return { home, options, guestPlace };
  }, [data, prefs.homeAgs, prefs.homeName, draft.placeAgs, draft.feedType]);
}
