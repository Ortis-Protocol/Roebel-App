import { test } from "node:test"
import assert from "node:assert/strict"
import { issueOwnerToken, OWNER_SESSION_SEC, readOwnerToken } from "./owner-token"
import { signSession, verifySessionToken } from "./session"

const secret = "test-secret-with-enough-length"
const wallet = "0x" + "aB".repeat(20)
const now = 1_800_000_000_000

test("a token names its wallet until it expires", () => {
  const token = issueOwnerToken(wallet, secret, now)
  assert.equal(readOwnerToken(token, secret, now), wallet.toLowerCase())
  assert.equal(readOwnerToken(token, secret, now + OWNER_SESSION_SEC * 1000 + 1000), null)
})

test("changed, foreign and malformed tokens are refused", () => {
  const token = issueOwnerToken(wallet, secret, now)
  const [, exp, sig] = token.split(".")
  assert.equal(readOwnerToken(`0x${"11".repeat(20)}.${exp}.${sig}`, secret, now), null)
  assert.equal(readOwnerToken(`${wallet.toLowerCase()}.${Number(exp) + 9}.${sig}`, secret, now), null)
  assert.equal(readOwnerToken(token, "another-secret-another-secret", now), null)
  for (const bad of [undefined, null, "", "a.b", `${token}.x`, "{}"]) assert.equal(readOwnerToken(bad, secret, now), null)
})

test("owner and admin sessions never pass for each other", async () => {
  process.env.SESSION_SECRET = secret
  assert.equal(await verifySessionToken(issueOwnerToken(wallet, secret, Date.now())), null)
  const admin = await signSession({ username: "x", createdAt: Date.now() })
  assert.ok(await verifySessionToken(admin))
  assert.equal(readOwnerToken(admin, secret, Date.now()), null)
})
