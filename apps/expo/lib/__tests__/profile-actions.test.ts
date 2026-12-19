import { HIDDEN_PROFILE_ACTIONS, PERSONAL_PROFILE_ACTIONS } from '../profile-actions';

describe('PERSONAL_PROFILE_ACTIONS', () => {
  it('has the three visible tiles in order; creating things lives on the chat page', () => {
    expect(PERSONAL_PROFILE_ACTIONS.map((a) => a.key)).toEqual(['abfallkalender', 'governance', 'create']);
    expect(PERSONAL_PROFILE_ACTIONS.find((a) => a.key === 'create')!.href).toBe('/search');
  });

  it('keeps the tickets tile defined but out of the grid', () => {
    expect(HIDDEN_PROFILE_ACTIONS.map((a) => a.key)).toEqual(['tickets']);
    expect(PERSONAL_PROFILE_ACTIONS.some((a) => a.key === 'tickets')).toBe(false);
  });
});

it('every href is an absolute route', () => {
  for (const a of [...PERSONAL_PROFILE_ACTIONS, ...HIDDEN_PROFILE_ACTIONS]) {
    expect(a.href.startsWith('/')).toBe(true);
    expect(a.label.length).toBeGreaterThan(0);
  }
});
