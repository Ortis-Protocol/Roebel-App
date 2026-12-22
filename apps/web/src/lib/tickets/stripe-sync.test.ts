import { test } from "node:test";
import assert from "node:assert/strict";
import { needsStripeSync, stripeSessionOutcome, type StripeOrderRow } from "./stripe-sync";

const order: StripeOrderRow = {
  id: "11111111-1111-4111-8111-111111111111", status: "pending", rail: "stripe", amount_cents: 1500,
  created_at: new Date().toISOString(), stripe_account_id: "acct_1", stripe_checkout_session_id: "cs_1",
};
const session = { id: "cs_1", status: "complete", payment_status: "paid", amount_total: 1500, client_reference_id: order.id, metadata: { order_id: order.id } };

test("a paid session for this order settles it", () => {
  assert.equal(stripeSessionOutcome(order, session), "paid");
});
test("another session, another order or a smaller amount never settles", () => {
  assert.equal(stripeSessionOutcome(order, { ...session, id: "cs_2" }), "mismatch");
  assert.equal(stripeSessionOutcome(order, { ...session, metadata: { order_id: "x" } }), "mismatch");
  assert.equal(stripeSessionOutcome(order, { ...session, amount_total: 1499 }), "mismatch");
});
test("unpaid sessions stay open until Stripe expires them", () => {
  assert.equal(stripeSessionOutcome(order, { ...session, status: "open", payment_status: "unpaid" }), "open");
  assert.equal(stripeSessionOutcome(order, { ...session, status: "expired", payment_status: "unpaid" }), "closed");
});
test("only pending and recently expired Stripe orders are checked", () => {
  assert.equal(needsStripeSync(order), true);
  assert.equal(needsStripeSync({ ...order, status: "expired" }), true);
  assert.equal(needsStripeSync({ ...order, status: "expired", created_at: new Date(Date.now() - 3 * 86400000).toISOString() }), false);
  assert.equal(needsStripeSync({ ...order, status: "paid" }), false);
  assert.equal(needsStripeSync({ ...order, status: "cancelled" }), false);
  assert.equal(needsStripeSync({ ...order, rail: "mollie" }), false);
  assert.equal(needsStripeSync({ ...order, stripe_checkout_session_id: null }), false);
});
