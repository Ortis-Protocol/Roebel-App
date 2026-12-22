import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { stripeConnect, isConnectLivemode, webBaseUrl } from "@/lib/stripe-connect";
import { platformFeeCents } from "@/lib/payments";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { assertTicketsEnabled } from "@/lib/tickets/flags";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Stripe Checkout needs ≥ 30 min until expires_at; a held piece is free again after this. */
const HOLD_MINUTES = 31;
const MAX_QUANTITY = 5;
const SHIP_COUNTRIES = ["DE", "AT", "NL", "BE", "LU", "DK", "PL", "CZ", "FR", "CH"] as const;

const RESERVE_ERRORS: Record<string, [number, string]> = {
  not_on_sale: [409, "Dieses Angebot ist gerade nicht online kaufbar."],
  sold_out: [409, "Leider ausverkauft."],
  bad_variant: [400, "Bitte wähle eine Variante."],
  bad_delivery: [400, "Diese Lieferart gibt es für dieses Angebot nicht."],
  bad_quantity: [400, "Diese Menge ist nicht möglich."],
};

// POST { listing_id, variant?, quantity?, delivery: 'shipping'|'pickup' } → { url }
// Public: buyers come from a shared link and need no app account. Price, shipping and the
// seller come from the listing row (shop_reserve), never from the request.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const listingId = String(body?.listing_id ?? "");
  const variant = typeof body?.variant === "string" && body.variant.trim() ? body.variant.trim().slice(0, 60) : null;
  const quantity = Number(body?.quantity ?? 1);
  const delivery = body?.delivery === "shipping" ? "shipping" : body?.delivery === "pickup" ? "pickup" : null;
  if (!UUID_RE.test(listingId) || !delivery || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return jsonFail(400, "BAD_REQUEST", "Angaben unvollständig.");
  }

  const admin = createAdminClient();
  const { data: listing } = await admin.from("marketplace_listings")
    .select("id, title, account_id, seller_wallet_address, sale_enabled, status, delivery_time, media_urls")
    .eq("id", listingId).maybeSingle();
  if (!listing || !listing.sale_enabled || listing.status !== "active" || !listing.account_id) {
    return jsonFail(409, "NOT_ON_SALE", RESERVE_ERRORS.not_on_sale[1]);
  }
  // Pilot gate on the SELLER (app_settings.shop_checkout_enabled: 'true' or a wallet allowlist).
  if (!(await assertTicketsEnabled(admin, "shop_checkout_enabled", listing.seller_wallet_address ?? ""))) {
    return jsonFail(503, "DISABLED", "Der Online-Kauf ist für dieses Angebot noch nicht freigeschaltet.");
  }
  const connected = await connectedAccountRow(admin, listing.account_id);
  if (!connected?.charges_enabled) return jsonFail(409, "PAYMENTS_UNAVAILABLE", "Der Verkäufer kann gerade noch keine Zahlungen annehmen.");

  const { data: order, error } = await admin.rpc("shop_reserve", {
    p_listing_id: listingId, p_variant: variant, p_quantity: quantity, p_delivery: delivery,
    p_buyer_wallet: null, p_hold_minutes: HOLD_MINUTES,
  });
  if (error || !order) {
    const key = Object.keys(RESERVE_ERRORS).find((k) => (error?.message ?? "").includes(k));
    if (key) return jsonFail(RESERVE_ERRORS[key][0], key.toUpperCase(), RESERVE_ERRORS[key][1]);
    console.error("[shop/checkout] reserve", error);
    return jsonFail(500, "DB_ERROR", "Reservierung fehlgeschlagen. Bitte versuche es erneut.");
  }

  const feeCents = platformFeeCents(order.amount_cents);
  const { data: org } = await admin.from("accounts").select("name").eq("id", listing.account_id).maybeSingle();
  const image = (listing.media_urls as string[] | null)?.[0];
  try {
    const session = await stripeConnect.checkout.sessions.create(
      {
        mode: "payment", locale: "de", submit_type: "pay",
        // Card covers Apple Pay / Google Pay; async methods would outlive the hold.
        payment_method_types: ["card"],
        line_items: [{
          quantity: order.quantity,
          price_data: {
            currency: "eur", unit_amount: order.unit_cents,
            product_data: {
              name: `${order.title}${order.variant ? ` – ${order.variant}` : ""}`,
              description: `Von ${org?.name ?? "Verkäufer"}${listing.delivery_time ? ` · Lieferzeit ${listing.delivery_time}` : ""}`,
              ...(image ? { images: [image] } : {}),
            },
          },
        }],
        ...(delivery === "shipping"
          ? {
            shipping_address_collection: { allowed_countries: [...SHIP_COUNTRIES] },
            shipping_options: [{
              shipping_rate_data: {
                type: "fixed_amount", display_name: order.shipping_cents ? "Versand" : "Versandkostenfrei",
                fixed_amount: { amount: order.shipping_cents, currency: "eur" },
              },
            }],
            phone_number_collection: { enabled: false },
          }
          : { phone_number_collection: { enabled: true } }),
        payment_intent_data: { application_fee_amount: feeCents, description: `${order.quantity}× ${order.title}` },
        expires_at: Math.floor(new Date(order.expires_at).getTime() / 1000),
        client_reference_id: order.id,
        metadata: { kind: "shop_order", order_id: order.id, listing_id: listingId },
        success_url: `${webBaseUrl()}/kaufen/danke?order=${order.id}`,
        cancel_url: `${webBaseUrl()}/kaufen/${listingId}?abgebrochen=1`,
      },
      { stripeAccount: connected.stripe_account_id },
    );
    await admin.from("shop_orders").update({
      stripe_checkout_session_id: session.id, stripe_account_id: connected.stripe_account_id,
      livemode: isConnectLivemode(), fee_cents: feeCents,
    }).eq("id", order.id);
    if (!session.url) throw new Error("no checkout url");
    return jsonOk({ order_id: order.id, url: session.url });
  } catch (err) {
    await admin.from("shop_orders").update({ status: "cancelled" }).eq("id", order.id);
    console.error("[shop/checkout] stripe", err);
    return jsonFail(502, "STRIPE_ERROR", "Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.");
  }
}
