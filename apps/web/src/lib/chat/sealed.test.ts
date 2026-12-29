// npx tsx --test src/lib/chat/sealed.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { getConversationKey, getPublicKeyHex, nip44Decrypt } from "@ortis-protocol/nostr";
import {
  decryptBytes, encryptBytes, isSealedText, masterKey, openJson, openRows, openText, openTextWith, SealedDataError,
  sealTextWith, wrapForUser,
} from "./sealed";

const WALLET = "0x" + "ab".repeat(20);
const OTHER = "0x" + "cd".repeat(20);

test("text survives sealing and names its owner, not its content", () => {
  const key = randomBytes(32);
  const sealed = sealTextWith(key, WALLET, "Zahnarzt am Dienstag, 14 Uhr 🦷");
  assert.ok(isSealedText(sealed));
  assert.ok(sealed.startsWith(`sealed:v1:${WALLET}:`));
  assert.ok(!sealed.includes("Zahnarzt"));
  assert.equal(openTextWith(key, sealed), "Zahnarzt am Dienstag, 14 Uhr 🦷");
});

test("a value moved to another person does not open", () => {
  const key = randomBytes(32);
  const moved = sealTextWith(key, WALLET, "geheim").replace(WALLET, OTHER);
  assert.throws(() => openTextWith(key, moved), SealedDataError);
});

test("the wrong key and a changed ciphertext are refused", () => {
  const key = randomBytes(32);
  const blob = encryptBytes(key, Buffer.from("x"), WALLET);
  assert.throws(() => decryptBytes(randomBytes(32), blob, WALLET), SealedDataError);
  const raw = Buffer.from(blob, "base64");
  raw[raw.length - 1] ^= 1;
  assert.throws(() => decryptBytes(key, raw.toString("base64"), WALLET), SealedDataError);
});

test("plain values pass through every open function untouched", async () => {
  assert.equal(await openText("hallo"), "hallo");
  assert.equal(await openText(null), null);
  const parts = [{ type: "text", text: "hallo" }];
  assert.equal(await openJson(parts), parts);
  assert.deepEqual(await openJson({ name: "Anna" }), { name: "Anna" });
  const rows = [{ parts, title: "Notizen" }];
  assert.deepEqual(await openRows(rows, ["parts"], ["title"]), [{ parts, title: "Notizen" }]);
});

test("the person's copy of the key opens with their Nostr key only", () => {
  const dataKey = randomBytes(32);
  const userSecret = new Uint8Array(randomBytes(32));
  const wrap = wrapForUser(dataKey, getPublicKeyHex(userSecret));
  const [oneTimePub, payload] = wrap.split(":");
  assert.match(oneTimePub, /^[0-9a-f]{64}$/);
  assert.equal(nip44Decrypt(payload, getConversationKey(userSecret, oneTimePub)), dataKey.toString("base64"));
  assert.throws(() => nip44Decrypt(payload, getConversationKey(new Uint8Array(randomBytes(32)), oneTimePub)));
});

test("the master key is its own secret; without it nothing is sealed", () => {
  const own = randomBytes(32);
  assert.deepEqual(masterKey({ USER_DATA_MASTER_KEY: own.toString("base64") } as never), own);
  assert.equal(masterKey({ CHAT_CONNECTOR_KEY: own.toString("base64") } as never), null);
  assert.equal(masterKey({} as never), null);
  assert.throws(() => masterKey({ USER_DATA_MASTER_KEY: "abc" } as never), SealedDataError);
});
