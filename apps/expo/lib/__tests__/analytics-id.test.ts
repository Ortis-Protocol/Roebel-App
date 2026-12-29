jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(require('node:crypto').randomBytes(n)),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const WALLET = '0x52908400098527886E0F7030069857D2E4169EE7';

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k: string) => data.get(k) ?? null,
    setItem: async (k: string, v: string) => void data.set(k, v),
  };
}
/** A fresh module, as after an app start. */
function load(): typeof import('@/lib/analytics-id') {
  let mod: any;
  jest.isolateModules(() => {
    mod = require('@/lib/analytics-id');
  });
  return mod;
}

describe('analyticsIdFor', () => {
  it('is stable across app starts and does not contain the address', async () => {
    const kv = memory();
    const first = await load().analyticsIdFor(WALLET, kv);
    const second = await load().analyticsIdFor(WALLET.toLowerCase(), kv);
    expect(first).toMatch(/^u_[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(first!.toLowerCase()).not.toContain(WALLET.slice(2).toLowerCase());
  });

  it('differs between devices, so a list of known addresses does not give it away', async () => {
    expect(await load().analyticsIdFor(WALLET, memory())).not.toBe(await load().analyticsIdFor(WALLET, memory()));
  });

  it('gives no id when the salt cannot be stored', async () => {
    const kv = { getItem: async () => null, setItem: async () => { throw new Error('full'); } };
    expect(await load().analyticsIdFor(WALLET, kv)).toBeNull();
  });
});

describe('needsResetBefore', () => {
  const { needsResetBefore } = load();
  it('forgets a wallet address from an older version and another person', () => {
    expect(needsResetBefore(WALLET, null)).toBe(true);
    expect(needsResetBefore('u_a', 'u_b')).toBe(true);
  });
  it('keeps the same person and an anonymous id', () => {
    expect(needsResetBefore('u_a', 'u_a')).toBe(false);
    expect(needsResetBefore('0190-anon', 'u_a')).toBe(false);
    expect(needsResetBefore('', null)).toBe(false);
  });
});

describe('analyticsPath', () => {
  const { analyticsPath } = load();
  it('removes addresses and invite tokens, and leaves the rest', () => {
    expect(analyticsPath(`/booking/${WALLET}`)).toBe('/booking/[address]');
    expect(analyticsPath('/invite/s3cret')).toBe('/invite/[token]');
    expect(analyticsPath('/event/123')).toBe('/event/123');
  });
});
