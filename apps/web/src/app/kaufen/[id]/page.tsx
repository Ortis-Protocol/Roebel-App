import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { BuyBox, type BuyVariant } from "./buy-box";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ListingRow {
  id: string;
  title: string;
  description: string | null;
  price: number;
  media_urls: string[] | null;
  status: string;
  account_id: string | null;
  seller_wallet_address: string | null;
  sale_enabled: boolean;
  stock: number | null;
  variants: { name: string; price_cents: number; stock: number | null }[];
  delivery: "shipping" | "pickup" | "both";
  shipping_cents: number | null;
  delivery_time: string | null;
}

async function load(id: string) {
  if (!UUID_RE.test(id)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("marketplace_listings")
    .select("id, title, description, price, media_urls, status, account_id, seller_wallet_address, sale_enabled, stock, variants, delivery, shipping_cents, delivery_time")
    .eq("id", id).maybeSingle();
  const l = data as ListingRow | null;
  if (!l || l.status !== "active") return null;
  const { data: org } = l.account_id
    ? await admin.from("accounts").select("name, address, contact_email, website_url").eq("id", l.account_id).maybeSingle()
    : { data: null };
  const buyable = l.sale_enabled && !!l.account_id
    && (await assertTicketsEnabled(admin, "shop_checkout_enabled", l.seller_wallet_address ?? ""))
    && !!(await connectedAccountRow(admin, l.account_id))?.charges_enabled;
  return { l, org: org as { name: string; address: string | null; contact_email: string | null; website_url: string | null } | null, buyable };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const r = await load((await params).id);
  if (!r) return { title: "Angebot nicht gefunden" };
  const img = r.l.media_urls?.[0];
  return {
    title: `${r.l.title}${r.org ? ` – ${r.org.name}` : ""}`,
    description: r.l.description?.slice(0, 160) ?? undefined,
    openGraph: { title: r.l.title, description: r.l.description?.slice(0, 160) ?? undefined, ...(img ? { images: [img] } : {}) },
  };
}

function euro(cents: number): string {
  return `${(cents / 100).toLocaleString("de-DE", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;
}

export default async function KaufenPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ abgebrochen?: string }>;
}) {
  const r = await load((await params).id);
  if (!r) notFound();
  const { l, org, buyable } = r;
  const { abgebrochen } = await searchParams;
  const images = (l.media_urls ?? []).slice(0, 4);
  const variants: BuyVariant[] = l.variants.length
    ? l.variants.map((v) => ({ name: v.name, priceCents: v.price_cents }))
    : [{ name: null, priceCents: Math.round(l.price * 100) }];

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <div className="mx-auto max-w-5xl px-5 py-8 md:py-14">
        <div className="grid gap-8 md:grid-cols-2 md:gap-12">
          <div className="space-y-3">
            {images.length ? (
              <>
                <div className="relative aspect-square overflow-hidden rounded-2xl bg-stone-200">
                  <Image src={images[0]} alt={l.title} fill sizes="(min-width: 768px) 50vw, 100vw" className="object-cover" priority />
                </div>
                {images.length > 1 && (
                  <div className="grid grid-cols-3 gap-3">
                    {images.slice(1).map((src) => (
                      <div key={src} className="relative aspect-square overflow-hidden rounded-xl bg-stone-200">
                        <Image src={src} alt="" fill sizes="20vw" className="object-cover" />
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="aspect-square rounded-2xl bg-stone-200" />
            )}
          </div>

          <div className="flex flex-col">
            {org && <p className="text-sm font-medium text-stone-500">{org.name}</p>}
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{l.title}</h1>
            <p className="mt-3 text-2xl">
              {variants.length > 1 ? `ab ${euro(Math.min(...variants.map((v) => v.priceCents)))}` : euro(variants[0].priceCents)}
            </p>

            {abgebrochen && <p className="mt-4 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">Zahlung abgebrochen. Es wurde nichts abgebucht.</p>}

            <div className="mt-6">
              {buyable ? (
                <BuyBox
                  listingId={l.id}
                  variants={variants}
                  delivery={l.delivery}
                  shippingCents={l.shipping_cents ?? 0}
                />
              ) : (
                <p className="rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">
                  Online-Kauf bald möglich.{org?.contact_email ? ` Fragen gern an ${org.contact_email}.` : ""}
                </p>
              )}
            </div>

            <dl className="mt-6 space-y-1 text-sm text-stone-600">
              <div>
                <dt className="inline font-medium text-stone-800">Lieferung: </dt>
                <dd className="inline">
                  {l.delivery === "pickup" ? "Abholung" : l.delivery === "shipping" ? "Versand" : "Versand oder Abholung"}
                  {l.delivery !== "pickup" && ` (${l.shipping_cents ? euro(l.shipping_cents) : "versandkostenfrei"})`}
                  {l.delivery_time ? `, ${l.delivery_time}` : ""}
                </dd>
              </div>
            </dl>

            {l.description && <p className="mt-6 whitespace-pre-line leading-relaxed text-stone-700">{l.description}</p>}

            <div className="mt-10 border-t border-stone-200 pt-5 text-xs leading-relaxed text-stone-500">
              <p>
                Verkäufer und Vertragspartner: {org?.name ?? "–"}
                {org?.address ? `, ${org.address}` : ""}
                {org?.contact_email ? `, ${org.contact_email}` : ""}.
              </p>
              <p className="mt-2">
                Preise inkl. gesetzlicher Umsatzsteuer, sofern ausgewiesen; Kleinunternehmer nach § 19 UStG weisen keine Umsatzsteuer aus.
                Bei Kauf im Fernabsatz hast du ein gesetzliches Widerrufsrecht von 14 Tagen ab Erhalt der Ware; der Widerruf geht formlos an den Verkäufer.
              </p>
              <p className="mt-2">Bezahlung sicher über Stripe. Die Plattform Ortis vermittelt den Kauf.</p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
