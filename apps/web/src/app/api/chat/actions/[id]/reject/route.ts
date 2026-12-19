import { rejectAction } from "@/lib/chat/harness/actions";
import { decisionResponse } from "../../../_lib/actions";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** POST /api/chat/actions/:id/reject {reason?, changes?} — marks rejected; the bot acknowledges, or asks again with the changes (SSE). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return decisionResponse(request, params, "reject", ({ wallet, row, thread, body, emit }) =>
    rejectAction({ wallet, row, thread, reason: typeof body.reason === "string" ? body.reason : null,
      changes: typeof body.changes === "string" ? body.changes : null, emit }));
}
