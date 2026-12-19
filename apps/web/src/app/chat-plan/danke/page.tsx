import { SuccessRedirect } from "@/app/roebel-card/success/success-redirect";
import { settlePlan } from "@/lib/chat/subscriptions";

export const dynamic = "force-dynamic";

// Stripe Checkout for a chat plan returns here, then hands back to the app.
export default async function ChatPlanThanksPage({
  searchParams,
}: {
  searchParams: Promise<{ cancelled?: string; id?: string }>;
}) {
  const { cancelled, id } = await searchParams;
  const isCancelled = cancelled === "true";
  if (!isCancelled && id) await settlePlan(id).catch((err) => console.error("[chat-plan/danke]", err));
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-8 text-center">
        <h1 className="text-xl font-semibold text-foreground mb-2">{isCancelled ? "Abgebrochen" : "Danke!"}</h1>
        <p className="text-sm text-muted-foreground mb-6">
          {isCancelled ? "Es wurde nichts abgebucht. Zurück zur App …" : "Dein Plan wird freigeschaltet. Zurück zur App …"}
        </p>
        <SuccessRedirect returnTo={`roebel://chat/ultra${isCancelled ? "?cancelled=1" : ""}`} />
      </div>
    </div>
  );
}
