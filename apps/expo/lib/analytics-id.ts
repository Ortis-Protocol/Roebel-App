/**
 * The id PostHog and Sentry know a person by. Never the wallet address (OSP-20, section 7).
 *
 * A plain hash of the address would not help: citizens' addresses are public on
 * the chain, so anyone could hash them all and look the person up. The hash is
 * therefore mixed with a random value that is made on this device and never
 * leaves it. The price: the same person counts once per device, and once more
 * after a reinstall.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { getRandomBytes } from 'expo-crypto';

import { redactSecretPath } from '@/lib/navigation/redactPath';

const SALT_KEY = 'analytics.salt.v1';
const ID_PREFIX = 'u_';
const SALT_RE = /^[0-9a-f]{64}$/;
const ADDRESS_RE = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;

type KV = Pick<typeof AsyncStorage, 'getItem' | 'setItem'>;

let saltPromise: Promise<string> | null = null;

async function loadSalt(kv: KV): Promise<string> {
  const stored = await kv.getItem(SALT_KEY);
  if (stored && SALT_RE.test(stored)) return stored;
  const fresh = bytesToHex(getRandomBytes(32));
  await kv.setItem(SALT_KEY, fresh);
  return fresh;
}

export function hashAnalyticsId(wallet: string, salt: string): string {
  const input = new Uint8Array([...hexToBytes(salt), ...utf8ToBytes(wallet.toLowerCase())]);
  return ID_PREFIX + bytesToHex(sha256(input));
}

/** The person's id on this device, or null when the salt cannot be stored: then nobody is identified. */
export async function analyticsIdFor(wallet: string, kv: KV = AsyncStorage): Promise<string | null> {
  try {
    saltPromise ??= loadSalt(kv);
    return hashAnalyticsId(wallet, await saltPromise);
  } catch {
    saltPromise = null;
    return null;
  }
}

/**
 * Must the client forget its current id before it identifies as `next`?
 * PostHog links a new id to the previous one, so going from a wallet address
 * (installs before this change) or another person's id has to start clean.
 */
export function needsResetBefore(current: string, next: string | null): boolean {
  if (/^0x[0-9a-fA-F]{40}$/.test(current)) return true;
  return next !== null && current.startsWith(ID_PREFIX) && current !== next;
}

/** A path as analytics may see it: no invite tokens, no wallet addresses (e.g. /booking/0x…). */
export function analyticsPath(path: string): string {
  return redactSecretPath(path).replace(ADDRESS_RE, '[address]');
}
