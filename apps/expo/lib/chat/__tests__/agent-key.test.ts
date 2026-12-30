import { getPublicKeyHex, parseAppKeyGrant, type NostrEvent } from '@ortis-protocol/nostr';
import { AGENT_GRANT_DAYS, allowAgent, matchesPromise, type AgentKey, type AllowDeps, type GrantRequest } from '../agent-key';

const key = (n: number) => new Uint8Array(32).fill(n);
const NOW = 1_800_000_000;
const ask: GrantRequest = {
  appKey: getPublicKeyHex(key(2)), name: 'Mecky (KI)', url: 'https://ortis.app', kinds: [1], from: NOW - 60, until: NOW + AGENT_GRANT_DAYS * 86_400,
};
const active: AgentKey = { available: true, state: 'active', appKey: ask.appKey, until: ask.until };
const fail = (code: string) => Object.assign(new Error(code), { code });

function setup(over: Partial<AllowDeps> = {}) {
  const log: string[] = [];
  const published: NostrEvent[] = [];
  const deps: AllowDeps = {
    prepare: async () => ask,
    confirm: async (e) => { log.push(`confirm:${e.pubkey === getPublicKeyHex(key(1)) ? 'mine' : 'other'}`); return active; },
    end: async () => { log.push('end'); return { ...active, state: 'none' }; },
    publish: async (e) => { log.push('publish'); published.push(e); return { ok: true, message: '' }; },
    secretKeys: async () => [key(1)],
    register: async () => { log.push('register'); return null; },
    now: () => NOW,
    ...over,
  };
  return { deps, log, published };
}

describe('allowing an agent to publish', () => {
  it('signs exactly what was shown and publishes it after the server accepted it', async () => {
    const { deps, log, published } = setup();
    expect((await allowAgent(deps)).state).toBe('active');
    expect(log).toEqual(['confirm:mine', 'publish']);
    const parsed = parseAppKeyGrant(published[0]);
    expect(parsed.valid && parsed.grant).toMatchObject({ appKey: ask.appKey, kinds: [1], until: ask.until, name: 'Mecky (KI)' });
  });

  it('signs nothing when the server asks for more than the screen says', async () => {
    expect(matchesPromise(ask, NOW)).toBe(true);
    for (const bad of [{ kinds: [1, 7] }, { until: NOW + 200 * 86_400 }, { until: NOW - 1 }]) {
      const { deps, log } = setup({ prepare: async () => ({ ...ask, ...bad }) });
      await expect(allowAgent(deps)).rejects.toThrow('nichts erlaubt');
      expect(log).toEqual([]);
    }
  });

  it('tries the next key when the first belongs to another account', async () => {
    const { deps, log } = setup({ secretKeys: async () => [key(3), key(1)] });
    const confirm = deps.confirm;
    deps.confirm = async (e) => { const r = await confirm(e); if (e.pubkey !== getPublicKeyHex(key(1))) throw fail('other_key'); return r; };
    await allowAgent(deps);
    expect(log).toEqual(['confirm:other', 'confirm:mine', 'publish']);
  });

  it('sets up the public identity once when it is missing', async () => {
    const { deps, log } = setup();
    const confirm = deps.confirm;
    deps.confirm = async (e) => { const r = await confirm(e); if (!log.includes('register')) throw fail('no_identity'); return r; };
    await allowAgent(deps);
    expect(log).toEqual(['confirm:mine', 'register', 'confirm:mine', 'publish']);
  });

  it('takes everything back when the permission did not become public', async () => {
    const { deps, log } = setup({ publish: async () => { throw new Error('offline'); } });
    await expect(allowAgent(deps)).rejects.toThrow('konnte nicht gespeichert werden');
    expect(log).toEqual(['confirm:mine', 'end']);
  });
});
