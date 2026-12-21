import { SuccessRedirect } from "@/app/roebel-card/success/success-redirect";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncDuesById } from "@/lib/org-dues-stripe";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Stripe Checkout for a Mitgliedsbeitrag returns here. We ask Stripe ourselves (the webhook may
// come later or not at all), then hand back to the app's membership screen.
export default async function DuesThanksPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; cancelled?: string }>;
}) {
  const { id, cancelled } = await searchParams;
  const isCancelled = cancelled === "1" || cancelled === "true";
  const admin = createAdminClient();
  const row = id && UUID_RE.test(id)
    ? isCancelled
      ? (await admin.from("org_dues_subscriptions").select("account_id, status").eq("id", id).maybeSingle()).data
      : await syncDuesById(id, admin).catch(() => null)
    : null;
  const paid = !!row && (row.status === "active" || row.status === "past_due");
  const orgId = row?.account_id as string | undefined;
  const returnTo = `roebel://mitglied/${orgId ?? ""}?beitrag=${isCancelled ? "abgebrochen" : paid ? "danke" : "offen"}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-6 text-stone-900">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <h1 className="mb-2 text-xl font-semibold">
          {isCancelled ? "Abgebrochen" : paid ? "Danke für deinen Beitrag!" : "Zahlung wird geprüft …"}
        </h1>
        <p className="mb-6 text-sm text-stone-600">
          {isCancelled
            ? "Es wurde nichts abgebucht. Zurück zur App …"
            : paid
              ? "Dein Mitgliedsbeitrag ist eingerichtet. Die Bestätigung kommt per E-Mail. Zurück zur App …"
              : "Das dauert meist nur Sekunden, bei Lastschrift auch ein paar Tage. Zurück zur App …"}
        </p>
        {orgId ? <SuccessRedirect returnTo={returnTo} /> : null}
      </div>
    </main>
  );
}
