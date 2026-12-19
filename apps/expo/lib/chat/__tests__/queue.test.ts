import { mergeQueued } from '../queue';

describe('mergeQueued', () => {
  it('keeps the order and joins text and pictures', () => {
    const first = mergeQueued<string>(null, { text: 'Hallo', images: ['a'] });
    expect(mergeQueued(first, { text: 'Noch was', images: ['b'] })).toEqual({ text: 'Hallo\nNoch was', images: ['a', 'b'] });
    expect(mergeQueued(first, { text: '', images: [] })).toEqual({ text: 'Hallo', images: ['a'] });
  });
});
