/**
 * Guest posts (OSP-18): a member may post to any place the node serves. A post whose place is not
 * the author's home town is a guest post: shown with "aus <Ort>", at most 3 in 24 hours, never
 * pushed to the whole town. Limit and push rule are enforced in the database
 * (20261229f_guest_posts.sql).
 */
import { ROEBEL_AGS } from '@/lib/place-prefs';

export const GUEST_POSTS_PER_DAY = 3;

export interface PostablePlace {
  ags: string;
  name: string;
}

/**
 * Place fields for a new post. No choice, or the own home town → nothing extra, the post is
 * written exactly as before. Members without a home town count as Röbel. Pure.
 */
export function postPlaceFields(
  chosenAgs: string | null,
  homeAgs: string | null,
): { place_ags?: string; author_place_ags?: string } {
  const home = homeAgs ?? ROEBEL_AGS;
  if (!chosenAgs || chosenAgs === home) return {};
  return { place_ags: chosenAgs, author_place_ags: home };
}

/** AGS to name in "aus <Ort>", or null when the post is not a guest post. Pure. */
export function guestOriginAgs(post: { place_ags?: string | null; author_place_ags?: string | null }): string | null {
  return post.author_place_ags && post.place_ags && post.author_place_ags !== post.place_ags
    ? post.author_place_ags
    : null;
}

/** NIP-32 place label (OSP-18 section 2). Röbel is the node's home place and needs none. Pure. */
export function placeLabelTags(ags: string | null | undefined): string[][] {
  if (!ags || ags === ROEBEL_AGS) return [];
  return [
    ['L', 'de.ags'],
    ['l', ags, 'de.ags'],
  ];
}

/** The author's own town first, then the other places by name. Pure. */
export function placeOptions(places: PostablePlace[], home: PostablePlace): PostablePlace[] {
  return [home, ...places.filter((p) => p.ags !== home.ags)];
}
