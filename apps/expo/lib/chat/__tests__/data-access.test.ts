import { getConversationKey, getPublicKeyHex, nip44Encrypt } from '@ortis-protocol/nostr';
import { openOwnCopy, restoreAccess, withdrawAccess, type DataAccess, type DataAccessRequest } from '../data-access';

const secret = (n: number) => new Uint8Array(32).fill(n);
const KEY = `${'A'.repeat(43)}=`;
const MINE = secret(7);
const OTHER = secret(9);

function copyFor(owner: Uint8Array, key = KEY) {
  const once = secret(3);
  const pubkey = getPublicKeyHex(owner);
  return { pubkey, wrap: `${getPublicKeyHex(once)}:${nip44Encrypt(key, getConversationKey(once, pubkey))}` };
}

function server(initial: Partial<DataAccess>, owner = MINE) {
  let state: DataAccess = { available: true, state: 'active', withdrawnAt: null, ownCopy: null, ...initial };
  const calls: DataAccessRequest[] = [];
  return {
    calls,
    fetch: async () => state,
    post: async (b: DataAccessRequest) => {
      calls.push(b);
      if (b.action === 'own_copy') state = { ...state, ownCopy: copyFor(owner) };
      if (b.action === 'withdraw') state = { ...state, state: 'withdrawn' };
      if (b.action === 'restore') state = { ...state, state: 'active' };
      return state;
    },
  };
}

describe('data access', () => {
  it('opens the own copy with the right key only', () => {
    expect(openOwnCopy(copyFor(MINE), [OTHER, MINE])).toBe(KEY);
    expect(openOwnCopy(copyFor(MINE), [OTHER])).toBeNull();
    expect(openOwnCopy(copyFor(MINE, 'not a key'), [MINE])).toBeNull();
    expect(openOwnCopy(null, [MINE])).toBeNull();
  });

  it('withdraws with the key from an existing copy', async () => {
    const s = server({ ownCopy: copyFor(MINE) });
    expect((await withdrawAccess({ ...s, secretKeys: async () => [MINE] })).state).toBe('withdrawn');
    expect(s.calls).toEqual([{ action: 'withdraw', key: KEY }]);
  });

  it('makes a copy for the first key when there is none it can open', async () => {
    const s = server({ ownCopy: copyFor(OTHER) });
    await withdrawAccess({ ...s, secretKeys: async () => [MINE] });
    expect(s.calls).toEqual([{ action: 'own_copy', pubkey: getPublicKeyHex(MINE) }, { action: 'withdraw', key: KEY }]);
  });

  it('never withdraws when the new copy cannot be opened either', async () => {
    const s = server({}, OTHER);
    await expect(withdrawAccess({ ...s, secretKeys: async () => [MINE] })).rejects.toThrow('nichts geändert');
    expect(s.calls.map((c) => c.action)).toEqual(['own_copy']);
  });

  it('gives access back, and says so when this phone has the wrong key', async () => {
    const s = server({ state: 'withdrawn', ownCopy: copyFor(MINE) });
    await expect(restoreAccess({ ...s, secretKeys: async () => [OTHER] })).rejects.toThrow('passt nicht');
    expect(s.calls).toEqual([]);
    expect((await restoreAccess({ ...s, secretKeys: async () => [OTHER, MINE] })).state).toBe('active');
    expect(s.calls).toEqual([{ action: 'restore', key: KEY }]);
  });
});
