// Mitgliedsausweis (OSP-17 section 8): the link between "Mitglied werden" and the credential register.
// The member asks, an admin issues a batch, the member accepts and only then chooses whether the
// credential is public. Nothing here writes to the register; it reads what the register already holds.
// Relative imports only: loaded by `npx tsx --test`.
import type { CredentialStore, InvitationRow, TypeRow } from "./credentials/store";

/** none: not asked · requested: waiting for the organisation · offered: waiting for the member · held: accepted and valid. */
export type MemberCredentialState = "none" | "requested" | "offered" | "held";
export type MemberCredentialType = { typeId: string; name: string };

type Invitation = Pick<InvitationRow, "status" | "validUntil" | "createdAt" | "recipientWallet">;

/** Types an organisation can hand to its members: on chain, still in use, issued by the organisation itself. */
export function membershipTypes(types: readonly Pick<TypeRow, "typeId" | "name" | "kind" | "policy" | "retired" | "chainStatus">[]): MemberCredentialType[] {
  return types
    .filter((t) => t.kind === "membership" && t.policy === "issuer_batch" && !t.retired && t.chainStatus === "onchain")
    .map((t) => ({ typeId: t.typeId, name: t.name }));
}

/**
 * One member's state from their invitations. A request counts until the organisation answers it: an
 * invitation made after it uses it up, so a declined or revoked credential does not ask again by itself.
 * "prepared" invitations are ignored: their batch may still be cancelled.
 */
export function memberCredentialState(requestedAt: string | null, invitations: readonly Invitation[], now: number): MemberCredentialState {
  const sent = invitations.filter((i) => i.status !== "prepared");
  const live = sent.filter((i) => i.validUntil === "0" || Number(i.validUntil) * 1000 > now);
  if (live.some((i) => i.status === "accepted")) return "held";
  if (live.some((i) => i.status === "invited")) return "offered";
  if (!requestedAt) return "none";
  const asked = Date.parse(requestedAt);
  return sent.some((i) => Date.parse(i.createdAt) >= asked) ? "none" : "requested";
}

/** The organisation's membership types and the state of each given member. */
export async function memberCredentials(
  store: Pick<CredentialStore, "listTypes" | "listInvitations">,
  accountId: string,
  members: readonly { wallet: string; requestedAt: string | null }[],
  now: number,
): Promise<{ types: MemberCredentialType[]; states: Map<string, MemberCredentialState> }> {
  const types = membershipTypes(await store.listTypes({ accountId, chainStatus: "onchain", includeRetired: false }));
  const states = new Map<string, MemberCredentialState>();
  if (!types.length || !members.length) return { types, states };

  const recipientWallet = members.length === 1 ? members[0].wallet.toLowerCase() : undefined;
  const rows = (await Promise.all(
    types.map((t) => store.listInvitations({ typeId: t.typeId as TypeRow["typeId"], ...(recipientWallet ? { recipientWallet } : {}) })),
  )).flat();
  const byWallet = new Map<string, InvitationRow[]>();
  for (const i of rows) {
    if (!i.recipientWallet) continue;
    const w = i.recipientWallet.toLowerCase();
    byWallet.set(w, [...(byWallet.get(w) ?? []), i]);
  }
  for (const m of members) {
    const w = m.wallet.toLowerCase();
    states.set(w, memberCredentialState(m.requestedAt, byWallet.get(w) ?? [], now));
  }
  return { types, states };
}
