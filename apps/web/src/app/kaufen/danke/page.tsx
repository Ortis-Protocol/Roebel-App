import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeConnect } from "@/lib/stripe-connect";
import { formatCents, settleShopSession } from "@/lib/shop/settle";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Stripe Checkout returns here. We ask Stripe for the session ourselves (the webhook may come
// later or not at all) and settle through the same checks as the webhook.
async function confirm(orderId: string) {
  const admin = createAdminClient();
  const { data: o } = await admin.from("shop_orders")
    .select("id, title, variant, quantity, amount_cents, delivery, status, stripe_account_id, stripe_checkout_session_id, account_id")
    .eq("id", orderId).maybeSingle();
  if (!o) return null;
  if (o.status === "pending" && o.stripe_account_id && o.stripe_checkout_session_id) {
    try {
      const s: Stripe.Checkout.Session = await stripeConnect.checkout.sessions.retrieve(
        o.stripe_checkout_session_id, {}, { stripeAccount: o.stripe_account_id },
      );
      await settleShopSession(admin, s, o.stripe_account_id);
    } catch (err) {
      console.error("[kaufen/danke] confirm", err);
    }
  }
  const { data: fresh } = await admin.from("shop_orders").select("status").eq("id", orderId).maybeSingle();
  const { data: org } = await admin.from("accounts").select("name, contact_email").eq("id", o.account_id).maybeSingle();
  return { ...o, status: (fresh?.status as string | undefined) ?? o.status, org };
}

export default async function DankePage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  const o = order && UUID_RE.test(order) ? await confirm(order) : null;
  const paid = o && ["paid", "shipped"].includes(o.status);
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-6 text-stone-900">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center">
        {paid && o ? (
          <>
            <h1 className="text-2xl font-semibold">Danke für deine Bestellung!</h1>
            <p className="mt-3 text-stone-600">
              {o.quantity}× {o.title}{o.variant ? ` (${o.variant})` : ""} · {formatCents(o.amount_cents)}
            </p>
            <p className="mt-4 text-sm text-stone-600">
              {o.delivery === "shipping"
                ? `${o.org?.name ?? "Der Verkäufer"} verschickt deine Bestellung und schreibt dir, sobald sie unterwegs ist.`
                : `${o.org?.name ?? "Der Verkäufer"} meldet sich wegen der Abholung.`}
              {" "}Die Zahlungsbestätigung kommt per E-Mail.
            </p>
            {o.org?.contact_email && <p className="mt-4 text-xs text-stone-500">Fragen: {o.org.contact_email}</p>}
          </>
        ) : o ? (
          <>
            <h1 className="text-xl font-semibold">Zahlung wird geprüft …</h1>
            <p className="mt-3 text-sm text-stone-600">Das dauert meist nur Sekunden. Lade die Seite gleich neu. Es wird nichts doppelt abgebucht.</p>
          </>
        ) : (
          <h1 className="text-xl font-semibold">Bestellung nicht gefunden</h1>
        )}
      </div>
    </main>
  );
}
