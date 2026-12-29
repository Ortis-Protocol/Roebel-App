import { redirect } from "next/navigation"
import { ListingError, confirmEmailToken, readEmailToken } from "@/lib/listings/service"

export const dynamic = "force-dynamic"
export const metadata = { robots: { index: false }, referrer: "no-referrer" as const }

// Link from the claim email. Opening it changes nothing (mail scanners open links too); the button confirms.
export default async function ListingClaimPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ fehler?: string }> }) {
  const { token } = await params
  const { fehler } = await searchParams
  const request = await readEmailToken(token)

  async function confirm() {
    "use server"
    let failed = false
    try {
      await confirmEmailToken(token)
    } catch (e) {
      if (!(e instanceof ListingError)) console.error("[listings] confirm", e)
      failed = true
    }
    redirect(`/claim/listing/${token}${failed ? "?fehler=1" : ""}`)
  }

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-4 px-6 py-16 text-stone-800">
      {!request || fehler ? (
        <>
          <h1 className="text-2xl font-semibold">Der Link gilt nicht mehr</h1>
          <p className="text-stone-600">Er ist abgelaufen oder der Eintrag wurde schon übernommen. In der Ortis-App können Sie einen neuen Link anfordern.</p>
        </>
      ) : request.status === "confirmed" ? (
        <>
          <h1 className="text-2xl font-semibold">„{request.name}“ ist übernommen</h1>
          <p className="text-stone-600">In der Ortis-App finden Sie den Eintrag jetzt unter Ihren Organisationen und können ihn bearbeiten.</p>
        </>
      ) : (
        <form action={confirm} className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Eintrag „{request.name}“ übernehmen?</h1>
          <p className="text-stone-600">
            Die Person, die in der Ortis-App angefragt hat, kann den Eintrag danach bearbeiten. Bestätigen Sie nur, wenn Sie das sind oder jemand aus Ihrem Team.
          </p>
          <button type="submit" className="min-h-12 rounded-xl bg-stone-900 px-5 py-3 font-medium text-white hover:bg-stone-700">
            Übernahme bestätigen
          </button>
        </form>
      )}
    </main>
  )
}
