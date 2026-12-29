import { readFileSync } from 'fs';
import { join } from 'path';

const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: (...a: unknown[]) => mockFrom(...a) } }));
const mockCall = jest.fn();
jest.mock('../org-membership', () => ({ callOrgMembership: (...a: unknown[]) => mockCall(...a) }));

import { fetchInviteByToken, fetchInviteStatus, fetchPendingInvites, hasPendingInvite } from '../supabase-invites';

const signer = { address: '0xAbC' } as never;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('invites never read the invite_tokens table', () => {
  it('asks the server for the status of one invite by id', async () => {
    mockRpc.mockResolvedValue({ data: 'expired', error: null });
    await expect(fetchInviteStatus('id-1')).resolves.toBe('expired');
    expect(mockRpc).toHaveBeenCalledWith('get_invite_status', { p_invite_id: 'id-1' });
  });

  it('gives null for an unknown invite and for a failed lookup', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(fetchInviteStatus('x')).resolves.toBeNull();
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '500' } });
    await expect(fetchInviteStatus('x')).resolves.toBeNull();
  });

  it('does not fall back to the table when the server is unreachable', async () => {
    mockCall.mockResolvedValue({ ok: false, code: 'NETWORK_ERROR' });
    mockRpc.mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    await expect(fetchPendingInvites(signer, 'acc')).resolves.toEqual([]);
    await expect(hasPendingInvite(signer, 'acc')).resolves.toBe(false);
    await expect(fetchInviteByToken('tok')).resolves.toBeNull();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('has no direct table access left in the invite code', () => {
    for (const file of ['lib/supabase-invites.ts', 'components/InviteNotificationCard.tsx']) {
      expect(readFileSync(join(__dirname, '../..', file), 'utf8')).not.toMatch(/from\(\s*['"]invite_tokens/);
    }
  });
});
