import { scrubAddresses, scrubEvent } from '@/lib/scrub-addresses';

const WALLET = '0x52908400098527886E0F7030069857D2E4169EE7';
const TX = '0x' + 'ab'.repeat(32);

describe('scrubEvent', () => {
  it('removes addresses and transaction hashes from everything the app put in', () => {
    const event = {
      user: { id: 'u_1' },
      message: `failed for ${WALLET}`,
      exception: { values: [{ type: 'Error', value: `tx ${TX} reverted with 0x08c379a0` }] },
      breadcrumbs: [{ category: 'fetch', data: { url: `https://x.supabase.co/rest/v1/users?wallet_address=eq.${WALLET.toLowerCase()}` } }],
      extra: { [WALLET]: { nested: [WALLET] } },
    };
    const out = scrubEvent(event);
    expect(JSON.stringify(out)).not.toMatch(/0x[0-9a-fA-F]{40}/);
    expect(out.exception.values[0].value).toBe('tx [hex] reverted with 0x08c379a0');
    expect(out.breadcrumbs[0].data.url).toContain('wallet_address=eq.[hex]');
    expect(out.user).toEqual({ id: 'u_1' });
    expect(event.message).toContain(WALLET);
  });

  it('survives circular values and leaves numbers and empty values alone', () => {
    const loop: Record<string, unknown> = { n: 1, none: null };
    loop.self = loop;
    const out = scrubAddresses(loop);
    expect(out.n).toBe(1);
    expect(out.none).toBeNull();
    expect(() => JSON.stringify(out)).not.toThrow();
  });
});
