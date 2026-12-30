// npx tsx --test src/lib/chat/data-access.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { keyCheck, parseKey } from "./data-access";

test("only base64 of exactly 32 bytes is accepted as a key", () => {
  const key = randomBytes(32);
  assert.deepEqual(parseKey(key.toString("base64")), key);
  for (const bad of [null, 5, "", "abc", randomBytes(31).toString("base64"), randomBytes(33).toString("base64"), key.toString("hex")]) {
    assert.equal(parseKey(bad), null);
  }
});

test("the stored check recognises the key and does not contain it", () => {
  const key = randomBytes(32);
  assert.match(keyCheck(key), /^[0-9a-f]{64}$/);
  assert.equal(keyCheck(key), keyCheck(Buffer.from(key)));
  assert.notEqual(keyCheck(key), keyCheck(randomBytes(32)));
  assert.notEqual(keyCheck(key), key.toString("hex"));
});
