import { decodeFunctionData, encodeFunctionData, getAddress, parseAbi, type Address } from 'viem';
import {
  BULK_GAS_BUDGET,
  createAndRequestCalls,
  estimateDeployGas,
  handoverBlocker,
  handoverCall,
  planBulkDeploy,
  isInSync,
  leaveBlocker,
  leaveSafeCall,
  orgIdFromUuid,
  planSync,
  predictOrgSafeAddress,
  preValidatedSignature,
  SAFE_OWNERS_SENTINEL,
  syncCall,
  type OrgChainState,
} from '../org-safe/ops';
import { MULTI_SEND_CALL_ONLY, SAFE_PROXY_FACTORY } from '../passkey/constants';

const UUID = '6f1c2c7e-0d3a-4b5e-9a51-3f7a1d2b9c10';
// Pinned in packages/protocol/test/orgs.test.ts and the OrgRegistry tests.
const ORG = '0xe24e97d03b0d38722d695a9ad8cb4f4c87d82908a322b08d510acaef2bb629f3';
const A = getAddress('0x' + 'a'.repeat(40));
const B = getAddress('0x' + 'b'.repeat(40));
const C = getAddress('0x' + 'c'.repeat(40));
const D = getAddress('0x' + 'd'.repeat(40));
const REGISTRY = getAddress('0x' + 'e'.repeat(40));
const SAFE = getAddress('0x' + 'f'.repeat(40));

const safeAbi = parseAbi([
  'function execTransaction(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,bytes signatures)',
  'function removeOwner(address prevOwner,address owner,uint256 _threshold)',
  'function addOwnerWithThreshold(address owner,uint256 _threshold)',
  'function multiSend(bytes transactions)',
  'function setRole(bytes32 orgId,address account,uint8 role)',
]);

const state = (over: Partial<OrgChainState> = {}): OrgChainState => ({
  safe: SAFE,
  owners: [A, B],
  threshold: 1,
  roles: {},
  ...over,
});

describe('org Safe ids and addresses', () => {
  it('derives the frozen OSP-14 org id', () => {
    expect(orgIdFromUuid(UUID)).toBe(ORG);
    expect(orgIdFromUuid(UUID.toUpperCase())).toBe(ORG);
    expect(() => orgIdFromUuid('nope')).toThrow();
  });

  it('predicts the same Safe regardless of owner order or case', () => {
    const a = predictOrgSafeAddress(ORG, [A, B]);
    expect(predictOrgSafeAddress(ORG, [B.toLowerCase(), A])).toBe(a);
    expect(predictOrgSafeAddress(ORG, [A, C])).not.toBe(a);
  });

  it('create+request batches factory then Safe, and requires the executor to be an owner', () => {
    const { safe, calls } = createAndRequestCalls({ orgUuid: UUID, owners: [A, B], executor: A, registry: REGISTRY });
    expect(calls).toHaveLength(2);
    expect(calls[0].to).toBe(SAFE_PROXY_FACTORY);
    expect(calls[1].to).toBe(safe);
    const exec = decodeFunctionData({ abi: safeAbi, data: calls[1].data });
    expect(exec.args[0]).toBe(REGISTRY);
    expect(exec.args[9]).toBe(preValidatedSignature(A));
    expect(createAndRequestCalls({ orgUuid: UUID, owners: [A], executor: A, registry: REGISTRY, alreadyDeployed: true }).calls).toHaveLength(1);
    expect(() => createAndRequestCalls({ orgUuid: UUID, owners: [B], executor: A, registry: REGISTRY })).toThrow();
  });

  it('pre-validated signature is r=owner, s=0, v=1', () => {
    const sig = preValidatedSignature(A);
    expect(sig.length).toBe(2 + 65 * 2);
    expect(sig.slice(-2)).toBe('01');
    expect(sig.toLowerCase()).toContain(A.slice(2).toLowerCase());
  });
});

describe('sync plan', () => {
  it('adds missing owners, sets roles, never removes Safe owners', () => {
    const plan = planSync(state({ owners: [A] }), [
      { wallet_address: A.toLowerCase(), role: 'owner' },
      { wallet_address: B.toLowerCase(), role: 'owner' },
      { wallet_address: C.toLowerCase(), role: 'admin' },
      { wallet_address: D.toLowerCase(), role: 'member' },
    ]);
    expect(plan.addOwners).toEqual([B]);
    expect(plan.setRoles).toEqual([{ account: C, role: 'admin' }]);
  });

  it('a new database member produces no setRole', () => {
    const plan = planSync(state(), [{ wallet_address: D, role: 'member' }]);
    expect(plan.setRoles).toEqual([]);
  });

  it('an existing chain member who is still in the org is left untouched', () => {
    const plan = planSync(state({ roles: { [D.toLowerCase()]: 'member' } }), [{ wallet_address: D, role: 'member' }]);
    expect(plan.setRoles).toEqual([]);
  });

  it('a chain member who left the org is cleared', () => {
    const plan = planSync(state({ roles: { [D.toLowerCase()]: 'member' } }), []);
    expect(plan.setRoles).toEqual([{ account: D, role: 'none' }]);
  });

  it('admins are still set and cleared as before', () => {
    expect(planSync(state(), [{ wallet_address: C, role: 'admin' }]).setRoles).toEqual([{ account: C, role: 'admin' }]);
    expect(planSync(state({ roles: { [C.toLowerCase()]: 'admin' } }), []).setRoles).toEqual([{ account: C, role: 'none' }]);
  });

  it('a database member whose chain role is admin is cleared to none', () => {
    const plan = planSync(state({ roles: { [C.toLowerCase()]: 'admin' } }), [{ wallet_address: C, role: 'member' }]);
    expect(plan.setRoles).toEqual([{ account: C, role: 'none' }]);
  });

  it('an org whose only difference is members is in sync', () => {
    expect(isInSync(planSync(state(), [{ wallet_address: D, role: 'member' }]))).toBe(true);
  });

  it('clears roles of people who left or became owners, and is idempotent', () => {
    const members = [
      { wallet_address: A, role: 'owner' },
      { wallet_address: C, role: 'owner' },
    ];
    const s = state({ owners: [A, C], roles: { [C.toLowerCase()]: 'admin', [D.toLowerCase()]: 'member' } });
    const plan = planSync(s, members);
    expect(plan.addOwners).toEqual([]);
    expect(plan.setRoles).toEqual([
      { account: C, role: 'none' },
      { account: D, role: 'none' },
    ]);
    expect(isInSync(planSync(state({ owners: [A, C] }), members))).toBe(true);
  });

  it('encodes the whole sync as one DELEGATECALL into MultiSendCallOnly', () => {
    const plan = planSync(state({ owners: [A] }), [
      { wallet_address: A, role: 'owner' },
      { wallet_address: B, role: 'owner' },
      { wallet_address: C, role: 'admin' },
    ]);
    const call = syncCall({ safe: SAFE, executor: A, registry: REGISTRY, orgId: ORG, plan })!;
    expect(call.to).toBe(SAFE);
    const exec = decodeFunctionData({ abi: safeAbi, data: call.data });
    expect(exec.args[0]).toBe(MULTI_SEND_CALL_ONLY);
    expect(exec.args[3]).toBe(1);
    expect(syncCall({ safe: SAFE, executor: A, registry: REGISTRY, orgId: ORG, plan: { addOwners: [], setRoles: [] } })).toBeNull();
  });
});

describe('leaving', () => {
  const members = [
    { wallet_address: A, role: 'owner' },
    { wallet_address: B, role: 'owner' },
  ];

  it('is blocked without another database owner in the Safe, or while out of sync', () => {
    expect(leaveBlocker(state({ owners: [A] }), members, A)).toBe('no_other_owner');
    expect(leaveBlocker(state({ owners: [A, C] }), [{ wallet_address: A, role: 'owner' }], A)).toBe('no_other_owner');
    expect(leaveBlocker(state(), [...members, { wallet_address: C, role: 'admin' }], A)).toBe('not_in_sync');
    expect(leaveBlocker(state(), members, C)).toBe('not_an_owner');
    expect(leaveBlocker(state(), members, A)).toBeNull();
  });

  it('removes the executor with the right prevOwner and a threshold that still fits', () => {
    const first = decodeFunctionData({ abi: safeAbi, data: decodeFunctionData({ abi: safeAbi, data: leaveSafeCall(state({ owners: [A, B, C], threshold: 3 }), A).data }).args[2] as `0x${string}` });
    expect(first.args).toEqual([SAFE_OWNERS_SENTINEL, A, 2n]);
    const middle = decodeFunctionData({ abi: safeAbi, data: decodeFunctionData({ abi: safeAbi, data: leaveSafeCall(state({ owners: [A, B, C] }), B).data }).args[2] as `0x${string}` });
    expect(middle.args).toEqual([A, B, 1n]);
    expect(() => leaveSafeCall(state({ owners: [A] }), A)).toThrow();
  });
});

describe('bulk deploy', () => {
  it('packs deploy-only calls into chunks within the gas budget (4 two-owner orgs per op)', () => {
    const orgs = Array.from({ length: 9 }, (_, i) => ({
      uuid: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      owners: [A, B],
    }));
    const chunks = planBulkDeploy(orgs, A);
    expect(chunks.map((c) => c.calls.length)).toEqual([4, 4, 1]);
    for (const c of chunks) {
      expect(c.calls.every((x) => x.to === SAFE_PROXY_FACTORY)).toBe(true);
      expect(c.calls.length * estimateDeployGas(2)).toBeLessThanOrEqual(BULK_GAS_BUDGET);
    }
    expect(chunks[0].orgs[0].safe).toBe(predictOrgSafeAddress(orgIdFromUuid(orgs[0].uuid), [A, B]));
  });

  it('refuses orgs the executor does not own', () => {
    expect(() => planBulkDeploy([{ uuid: UUID, owners: [B] }], A)).toThrow();
  });
});

describe('org Safe handover', () => {
  // MultiSend packing: uint8 op, address to, uint256 value, uint256 len, data.
  const unpack = (call: { to: Address; data: `0x${string}` }) => {
    const exec = decodeFunctionData({ abi: safeAbi, data: call.data });
    if (exec.functionName !== 'execTransaction') throw new Error('not an execTransaction');
    const [to, value, data, operation, , , , , , signatures] = exec.args;
    const ms = decodeFunctionData({ abi: safeAbi, data });
    if (ms.functionName !== 'multiSend') throw new Error('not a multiSend');
    const hex = ms.args[0].slice(2);
    const txs: { to: Address; fn: string; args: readonly unknown[] }[] = [];
    let i = 0;
    while (i < hex.length) {
      const target = getAddress('0x' + hex.slice(i + 2, i + 42));
      const len = parseInt(hex.slice(i + 106, i + 170), 16);
      const inner = decodeFunctionData({ abi: safeAbi, data: `0x${hex.slice(i + 170, i + 170 + len * 2)}` });
      txs.push({ to: target, fn: inner.functionName, args: inner.args ?? [] });
      i += 170 + len * 2;
    }
    return { to, value, operation, signatures, txs };
  };

  it('adds the successor, removes the previous owner and keeps them as admin', () => {
    const call = handoverCall({ state: state({ owners: [A] }), registry: REGISTRY, orgId: ORG, from: A, to: C, fromAfter: 'admin' });
    expect(call.to).toBe(SAFE);
    const u = unpack(call);
    expect(u.to).toBe(MULTI_SEND_CALL_ONLY);
    expect(u.operation).toBe(1);
    expect(u.value).toBe(0n);
    // Only the previous owner can send it: the signature is pre-validated by them.
    expect(u.signatures).toBe(preValidatedSignature(A));
    expect(u.txs).toEqual([
      { to: SAFE, fn: 'addOwnerWithThreshold', args: [C, 1n] },
      // The successor now heads the owner list, so it is the predecessor of A.
      { to: SAFE, fn: 'removeOwner', args: [C, A, 1n] },
      { to: REGISTRY, fn: 'setRole', args: [ORG, A, 2] },
    ]);
  });

  it('uses the real predecessor when the previous owner is not first in the list', () => {
    const u = unpack(handoverCall({ state: state({ owners: [B, A] }), registry: REGISTRY, orgId: ORG, from: A, to: C, fromAfter: 'leave' }));
    expect(u.txs).toEqual([
      { to: SAFE, fn: 'addOwnerWithThreshold', args: [C, 1n] },
      { to: SAFE, fn: 'removeOwner', args: [B, A, 1n] },
    ]);
  });

  it('only removes when the successor already is a Safe owner, and clears their old role', () => {
    const u = unpack(
      handoverCall({
        state: state({ owners: [A, B], roles: { [B.toLowerCase()]: 'admin', [A.toLowerCase()]: 'admin' } }),
        registry: REGISTRY, orgId: ORG, from: A, to: B, fromAfter: 'member',
      }),
    );
    expect(u.txs).toEqual([
      { to: SAFE, fn: 'removeOwner', args: [SAFE_OWNERS_SENTINEL, A, 1n] },
      { to: REGISTRY, fn: 'setRole', args: [ORG, B, 0] },
      { to: REGISTRY, fn: 'setRole', args: [ORG, A, 0] },
    ]);
  });

  it('reports when there is nothing to hand over', () => {
    expect(handoverBlocker(state({ owners: [B] }), A, C)).toBe('not_an_owner');
    expect(handoverBlocker(state(), A, A)).toBe('same_person');
    expect(handoverBlocker(state({ threshold: 2 }), A, C)).toBe('needs_more_signers');
    expect(handoverBlocker(state(), A, C)).toBeNull();
    expect(() => handoverCall({ state: state({ owners: [B] }), registry: REGISTRY, orgId: ORG, from: A, to: C, fromAfter: 'leave' })).toThrow();
  });
});

describe('authorising the org Nostr key', () => {
  const KEY = 'ab'.repeat(32);
  const registryAbi = parseAbi(['function setNostrKey(bytes32 orgId,bytes32 pubkey,bool authorized)']);

  it('plans a key the registry does not know yet, once, and ignores malformed ones', () => {
    const members = [{ wallet_address: A, role: 'owner' }, { wallet_address: B, role: 'owner' }];
    const plan = planSync(state(), members, [KEY.toUpperCase(), KEY, 'nope']);
    expect(plan.addNostrKeys).toEqual([KEY]);
    expect(isInSync(plan)).toBe(false);
    const done = planSync(state({ nostrKeys: [KEY] }), members, [KEY]);
    expect(done.addNostrKeys).toBeUndefined();
    expect(isInSync(done)).toBe(true);
  });

  it('encodes setNostrKey(orgId, key, true) inside the sync batch', () => {
    const call = syncCall({ safe: SAFE, executor: A, registry: REGISTRY, orgId: ORG, plan: { addOwners: [], setRoles: [], addNostrKeys: [KEY] } })!;
    const inner = `0x${encodeFunctionData({ abi: registryAbi, functionName: 'setNostrKey', args: [ORG, `0x${KEY}`, true] }).slice(2)}`;
    expect(call.data.includes(inner.slice(2))).toBe(true);
  });
});
