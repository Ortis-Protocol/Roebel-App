// Settlement of shop orders (server only): Stripe Connect webhook and the return page's
// confirm call both land here, so a missing webhook delivery never loses an order.
import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface ShopOrderRow {
  id: string;
  listing_id: string;
  account_id: string;
  title: string;
  variant: string | null;
  quantity: number;
  amount_cents: number;
  fee_cents: number;
  delivery: "shipping" | "pickup";
  status: string;
  stripe_account_id: string | null;
  stripe_checkout_session_id: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  shipping_address: Record<string, string | null> | null;
}

const ORDER_COLS = "id, listing_id, account_id, title, variant, quantity, amount_cents, fee_cents, delivery, status, stripe_account_id, stripe_checkout_session_id, buyer_name, buyer_email, shipping_address";

export function formatCents(c: number): string {
  return `${(c / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function shippingOf(s: Stripe.Checkout.Session): { name: string | null; address: Stripe.Address | null } {
  const x = s as unknown as {
    collected_information?: { shipping_details?: { name?: string; address?: Stripe.Address } | null } | null;
    shipping_details?: { name?: string; address?: Stripe.Address } | null;
  };
  const d = x.collected_information?.shipping_details ?? x.shipping_details ?? null;
  return { name: d?.name ?? null, address: d?.address ?? null };
}

/**
 * Settles a paid Checkout Session of kind=shop_order. The metadata only NAMES the order: the
 * connected account, the session id and the amount must be the ones the order was created with.
 * A payment after the hold expired is still a real payment → paid + late_payment.
 * Returns false on a mismatch (caller flags it), true when settled or nothing to do.
 */
export async function settleShopSession(
  admin: SupabaseClient, s: Stripe.Checkout.Session, account: string | null | undefined,
): Promise<boolean> {
  const orderId = s.metadata?.order_id;
  if (!orderId || s.payment_status !== "paid") return true;
  const { data } = await admin.from("shop_orders").select(ORDER_COLS).eq("id", orderId).maybeSingle();
  const o = data as ShopOrderRow | null;
  const matches = !!o
    && !!o.stripe_account_id && o.stripe_account_id === account
    && !!o.stripe_checkout_session_id && o.stripe_checkout_session_id === s.id
    && (s.amount_total ?? 0) >= o.amount_cents;
  if (!matches) {
    console.error("[shop] settlement mismatch", { order_id: orderId, session_id: s.id, account: account ?? null });
    return false;
  }
  if (["paid", "shipped", "refunded"].includes(o.status)) return true;

  const ship = shippingOf(s);
  const a = ship.address;
  const patch = {
    status: "paid",
    paid_at: new Date().toISOString(),
    late_payment: o.status !== "pending",
    stripe_payment_intent_id: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? null,
    buyer_name: ship.name ?? s.customer_details?.name ?? null,
    buyer_email: s.customer_details?.email ?? null,
    buyer_phone: s.customer_details?.phone ?? null,
    shipping_address: a ? { line1: a.line1, line2: a.line2, postal_code: a.postal_code, city: a.city, country: a.country } : null,
  };
  // Only the first settle wins (webhook and confirm can race).
  const { data: won, error } = await admin.from("shop_orders").update(patch)
    .eq("id", o.id).in("status", ["pending", "expired", "cancelled"]).select("id");
  if (error) throw new Error(`shop settle: ${error.message}`);
  if (won && won.length) await notifySeller(admin, { ...o, ...patch } as ShopOrderRow);
  return true;
}

/** Best effort: e-mail to the organisation + push to its owners/admins. Never throws. */
async function notifySeller(admin: SupabaseClient, o: ShopOrderRow): Promise<void> {
  try {
    const { data: org } = await admin.from("accounts").select("name, contact_email").eq("id", o.account_id).maybeSingle();
    const { data: owners } = await admin.from("account_owners").select("wallet_address").eq("account_id", o.account_id).in("role", ["owner", "admin"]);
    const what = `${o.quantity}× ${o.title}${o.variant ? ` (${o.variant})` : ""}`;
    const addr = o.shipping_address
      ? [o.shipping_address.line1, o.shipping_address.line2, [o.shipping_address.postal_code, o.shipping_address.city].filter(Boolean).join(" "), o.shipping_address.country]
        .filter(Boolean).join("\n")
      : null;

    const { resend, EMAIL_CONFIG } = await import("@/lib/resend");
    if (resend && org?.contact_email) {
      await resend.emails.send({
        from: EMAIL_CONFIG.fromNewsletter,
        to: org.contact_email,
        subject: `Neue Bestellung: ${what}`,
        text: [
          `Neue Bestellung für ${org.name}:`, "",
          what, `Betrag: ${formatCents(o.amount_cents)} (Ortis-Gebühr ${formatCents(o.fee_cents)})`,
          o.delivery === "shipping" ? "Lieferung: Versand" : "Lieferung: Abholung", "",
          `Kunde: ${o.buyer_name ?? "–"}`, o.buyer_email ? `E-Mail: ${o.buyer_email}` : "",
          addr ? `\nLieferadresse:\n${o.buyer_name ?? ""}\n${addr}` : "", "",
          "Wenn das Paket raus ist, sag im Chat einfach: „Bestellung ist verschickt“.",
        ].filter((l) => l !== null).join("\n"),
        ...(o.buyer_email ? { replyTo: o.buyer_email } : {}),
      });
    }

    const wallets = (owners ?? []).map((r) => r.wallet_address as string).filter(Boolean);
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (wallets.length && supabaseUrl && serviceKey) {
      await fetch(`${supabaseUrl}/functions/v1/send-notification`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({
          type: "shop_order", walletAddresses: wallets,
          title: "Neue Bestellung 🎉", body: `${what} · ${formatCents(o.amount_cents)}`.slice(0, 140),
          data: { type: "shop_order", order_id: o.id },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    }
  } catch (err) {
    console.error("[shop] notify seller failed (non-fatal)", err);
  }
}
