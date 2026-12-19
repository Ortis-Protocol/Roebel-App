import { SuccessRedirect } from "@/app/roebel-card/success/success-redirect";
import { syncSubscriptionById } from "@/lib/chat/subscription";

export const dynamic = "force-dynamic";

// Stripe Checkout for an AI plan returns here, then hands back to the plans screen in the app.
export default async function ChatPlanReturnPage({ searchParams }: { searchParams: Promise<{ cancelled?: string; id?: string }> }) {
  const { cancelled, id } = await searchParams;
  const isCancelled = cancelled === "true";
  // Activate right here (asks Stripe directly), so the plan is on when the app opens again.
  const row = !isCancelled && id ? await syncSubscriptionById(id).catch(() => null) : null;
  const active = row?.status === "active";
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-foreground mb-2">
          {isCancelled ? "Abgebrochen" : active ? "Dein Abo ist aktiv" : "Zahlung wird geprüft"}
        </h1>
        <p className="text-sm text-muted-foreground mb-6">
          {isCancelled ? "Es wurde nichts abgebucht." : active ? "Zurück zur App …" : "Das dauert einen Moment. Öffne die App und schau gleich noch einmal nach."}
        </p>
        <SuccessRedirect returnTo="roebel://chat/ultra" />
      </div>
    </div>
  );
}
