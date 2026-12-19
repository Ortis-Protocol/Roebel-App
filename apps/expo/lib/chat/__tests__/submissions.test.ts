import { chatSubmissions, submissionForParam } from '../submissions';

describe('chatSubmissions', () => {
  it('offers the personal kinds, with founding an organisation as a plain link', () => {
    const items = chatSubmissions();
    expect(items.map((s) => s.key)).toEqual(['event', 'listing', 'service', 'post', 'create-org']);
    const org = items.find((s) => s.key === 'create-org')!;
    expect(org.href).toBe('/create-org');
    expect(org.starter).toBeUndefined();
  });

  it('names the organisation in every starter of an org account', () => {
    const items = chatSubmissions('Segelverein Röbel');
    expect(items.map((s) => s.key)).toEqual(['event', 'listing', 'service', 'post']);
    for (const s of items) expect(s.starter).toContain('Segelverein Röbel');
  });

  it('keeps the earlier form of each kind as the way out', () => {
    const service = chatSubmissions().find((s) => s.key === 'service')!;
    expect(service.href).toBe('/create-listing');
    expect(service.params).toEqual({ listingType: 'service' });
  });
});

describe('submissionForParam', () => {
  it('resolves a chat kind and ignores unknown values and plain links', () => {
    expect(submissionForParam('event')?.key).toBe('event');
    expect(submissionForParam('create-org')).toBeNull();
    expect(submissionForParam('nope')).toBeNull();
    expect(submissionForParam(['event'])).toBeNull();
  });
});
