import Link from "next/link";
import { SuccessRedirect } from "@/app/roebel-card/success/success-redirect";
import { createAdminClient } from "@/lib/supabase/admin";
import { confirmCampaignSupport } from "@/lib/org-campaigns-server";

export const dynamic = "force-dynamic";

// Stripe Checkout for an Unterstützen-Aktion returns here. We ask Stripe ourselves (the webhook may
// come later or not at all). Supporters from the app go back to it; web supporters back to the Aktion.
export default async function CampaignThanksPage({ searchParams }: {
  searchParams: Promise<{ id?: string; app?: string; cancelled?: string }>;
}) {
  const { id, app, cancelled } = await searchParams;
  const isCancelled = cancelled === "1";
  const admin = createAdminClient();
  const r = id ? await confirmCampaignSupport(admin, id) : null;
  const paid = r?.status === "paid";
  if (r && !app) {
    // Web: a cancelled checkout goes straight back to the Aktion.
    if (isCancelled) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-stone-50 p-6 text-stone-900">
          <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center">
            <h1 className="mb-2 text-xl font-semibold">Abgebrochen</h1>
            <p className="mb-6 text-sm text-stone-600">Es wurde nichts abgebucht.</p>
            <Link href={`/aktion/${r.campaign_id}`} className="font-semibold text-[#00498B]">Zurück zur Aktion</Link>
          </div>
        </main>
      );
    }
  }
  const returnTo = r ? `roebel://aktion/${r.campaign_id}?unterstuetzt=${isCancelled ? "abgebrochen" : paid ? "danke" : "offen"}` : "";
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-6 text-stone-900">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <h1 className="mb-2 text-xl font-semibold">
          {!r ? "Nicht gefunden" : isCancelled ? "Abgebrochen" : paid ? "Danke fürs Unterstützen!" : "Zahlung wird geprüft …"}
        </h1>
        <p className="mb-6 text-sm text-stone-600">
          {!r ? "" : isCancelled ? "Es wurde nichts abgebucht." : paid ? "Die Zahlungsbestätigung kommt per E-Mail." : "Das dauert meist nur Sekunden. Lade die Seite gleich neu."}
        </p>
        {r && app ? <SuccessRedirect returnTo={returnTo} /> : r ? (
          <Link href={`/aktion/${r.campaign_id}`} className="font-semibold text-[#00498B]">Zur Aktion</Link>
        ) : null}
      </div>
    </main>
  );
}
