import { guestOriginAgs, placeLabelTags, placeOptions, postPlaceFields } from '../guest-posts';

jest.mock('@/lib/place-prefs', () => ({ ROEBEL_AGS: '13071124' }));

const ROEBEL = '13071124';
const STRAUSBERG = '12064472';

describe('postPlaceFields', () => {
  it('adds nothing without a choice or for the own town', () => {
    expect(postPlaceFields(null, STRAUSBERG)).toEqual({});
    expect(postPlaceFields(STRAUSBERG, STRAUSBERG)).toEqual({});
    expect(postPlaceFields(ROEBEL, null)).toEqual({});
  });

  it('names the home town on a guest post, Röbel when none is set', () => {
    expect(postPlaceFields(ROEBEL, STRAUSBERG)).toEqual({ place_ags: ROEBEL, author_place_ags: STRAUSBERG });
    expect(postPlaceFields(STRAUSBERG, null)).toEqual({ place_ags: STRAUSBERG, author_place_ags: ROEBEL });
  });
});

describe('guestOriginAgs', () => {
  it('is null for older posts and posts in the own town', () => {
    expect(guestOriginAgs({ place_ags: ROEBEL })).toBeNull();
    expect(guestOriginAgs({ place_ags: ROEBEL, author_place_ags: ROEBEL })).toBeNull();
    expect(guestOriginAgs({ place_ags: STRAUSBERG, author_place_ags: ROEBEL })).toBe(ROEBEL);
  });
});

describe('placeLabelTags', () => {
  it('labels every place but the home place of the node', () => {
    expect(placeLabelTags(ROEBEL)).toEqual([]);
    expect(placeLabelTags(undefined)).toEqual([]);
    expect(placeLabelTags(STRAUSBERG)).toEqual([['L', 'de.ags'], ['l', STRAUSBERG, 'de.ags']]);
  });
});

describe('placeOptions', () => {
  it('puts the own town first and lists it once, even when the node does not serve it', () => {
    const served = [{ ags: ROEBEL, name: 'Röbel/Müritz' }, { ags: STRAUSBERG, name: 'Strausberg' }];
    expect(placeOptions(served, served[1]).map((p) => p.ags)).toEqual([STRAUSBERG, ROEBEL]);
    expect(placeOptions(served, { ags: '09162000', name: 'München' }).map((p) => p.ags)).toEqual(['09162000', ROEBEL, STRAUSBERG]);
  });
});
