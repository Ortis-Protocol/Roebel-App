import { schnorr } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { RecordEvent } from "@ortis-protocol/record-client";

const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;

/** NIP-01: the id must be the hash of the event's own fields. Cheap, and never to be skipped or cached by id. */
export function idMatches(ev: RecordEvent): boolean {
  try {
    if (!HEX64.test(ev.id) || !HEX64.test(ev.pubkey) || !HEX128.test(ev.sig)) return false;
    const serialized = JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]);
    return bytesToHex(sha256(utf8ToBytes(serialized))) === ev.id;
  } catch {
    return false;
  }
}

/** BIP-340: the author's key signed this id. Says nothing about the content unless `idMatches` holds too. */
export function signatureMatches(ev: RecordEvent): boolean {
  try {
    return schnorr.verify(ev.sig, ev.id, ev.pubkey);
  } catch {
    return false;
  }
}

/** An index that changes a single character of an event fails this. */
export const verifyEvent = (ev: RecordEvent): boolean => idMatches(ev) && signatureMatches(ev);
