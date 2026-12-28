import { NextRequest, NextResponse } from "next/server"
import { refreshPlaceVenues } from "@/lib/place-venues/refresh"

export const runtime = "nodejs"
export const maxDuration = 300

// Weekly: brings the seeded restaurants and businesses of every place except Röbel in line with
// OpenStreetMap. ?place=<ags> limits it to one place, ?dry=1 only reports what would change.
export async function GET(req: NextRequest) {
  const started = Date.now()
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {
    const places = await refreshPlaceVenues({
      deadlineMs: started + 290_000,
      ags: req.nextUrl.searchParams.get("place") ?? undefined,
      dryRun: req.nextUrl.searchParams.get("dry") === "1",
    })
    return NextResponse.json({ places })
  } catch (error) {
    console.error("Place venues cron error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
