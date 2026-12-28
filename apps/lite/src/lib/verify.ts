import { schnorr } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { RecordEvent } from "@ortis-protocol/record-client";

const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;

/**
 * NIP-01 check: the id must be the hash of the event's own fields, and the
 * signature must be a valid BIP-340 signature of that id by the author's key.
 * An index that changes a single character of an event fails this.
 */
export function verifyEvent(ev: RecordEvent): boolean {
  try {
    if (!HEX64.test(ev.id) || !HEX64.test(ev.pubkey) || !HEX128.test(ev.sig)) return false;
    const serialized = JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]);
    if (bytesToHex(sha256(utf8ToBytes(serialized))) !== ev.id) return false;
    return schnorr.verify(ev.sig, ev.id, ev.pubkey);
  } catch {
    return false;
  }
}
