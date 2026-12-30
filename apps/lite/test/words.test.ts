import { readFileSync } from "node:fs";
import { bindingStatement, npubEncode, verifyBindingEvent } from "@ortis-protocol/nostr";
import { hashMessage, parseErc6492Signature, recoverAddress } from "viem";
import { describe, expect, it } from "vitest";
import { accountFromWords, newWords, safeMessageHash, wordsProblem } from "../src/lib/words";

/** The Ortis app's own vectors: the same words must be the same person in both apps. */
const vector = (name: string) => JSON.parse(readFileSync(new URL(`../../expo/lib/passkey/__tests__/${name}`, import.meta.url), "utf8"));
const safe = vector("ecdsa-safe-vector.json");

describe("an account made of 12 words", () => {
  it("has the address the Ortis app gives it", async () => {
    expect((await accountFromWords(safe.phrase)).wallet).toBe(safe.safeAddress);
  });

  it("has the posting key the Ortis app gives it", async () => {
    expect((await accountFromWords(safe.phrase)).publicKey).toBe(vector("words-vector.json").nostrPublicKey);
  });

  it("hashes messages like the deployed Safe", () => {
    expect(safeMessageHash(safe.safeAddress, safe.erc1271.hash)).toBe(safe.erc1271.safeMessageHash);
  });

  it("signs its registration with both keys, checkable before the Safe is deployed", async () => {
    const account = await accountFromWords(safe.phrase);
    const r = await account.registration();
    expect(verifyBindingEvent(r.binding_event, r.wallet)).toMatchObject({ valid: true, pubkey: account.publicKey });
    const { address, data, signature } = parseErc6492Signature(r.eth_signature as `0x${string}`);
    expect((address + data!.slice(2)).toLowerCase()).toBe(safe.initCode.toLowerCase());
    const statement = bindingStatement({ account: r.wallet, npub: npubEncode(r.pubkey_hex) });
    expect(await recoverAddress({ hash: safeMessageHash(safe.safeAddress, hashMessage(statement)), signature })).toBe(safe.owner);
  });

  it("makes new words every time, and accepts them", () => {
    const [a, b] = [newWords(), newWords()];
    expect(a).not.toBe(b);
    expect(wordsProblem(a)).toBeNull();
    expect(wordsProblem(`  ${a.toUpperCase().replace(/ /g, "\n")} `)).toBeNull();
  });

  it("says what is wrong with typed words", () => {
    expect(wordsProblem("test test")).toMatch(/genau 12/);
    expect(wordsProblem(safe.phrase.replace("junk", "jnuk"))).toMatch(/jnuk/);
    expect(wordsProblem(safe.phrase.replace("junk", "test"))).toMatch(/Reihenfolge/);
  });
});
