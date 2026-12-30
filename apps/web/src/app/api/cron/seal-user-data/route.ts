import { NextRequest, NextResponse } from "next/server";
import { sealBacklog } from "@/lib/chat/sealed-backfill";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Seals AI chats, files, memory and wiki rows that are still stored plain (lib/chat/sealed.ts):
 * everything written before sealing was switched on, or while the key was missing. Runs daily and
 * may be called by hand; a run that finds nothing to do only reads.
 *
 *   GET /api/cron/seal-user-data          seal what can be sealed
 *   GET /api/cron/seal-user-data?dry=1    only count
 *
 * The answer lists, per table, how many rows were sealed and how many still hold plain content
 * (`left`: their owner has sealing off, or USER_DATA_MASTER_KEY is not set). Counts only, no content.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await sealBacklog({ dryRun: req.nextUrl.searchParams.get("dry") === "1" });
    return NextResponse.json({ ok: true, key: Boolean(process.env.USER_DATA_MASTER_KEY), ...result });
  } catch (err) {
    console.error("[cron/seal-user-data]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
