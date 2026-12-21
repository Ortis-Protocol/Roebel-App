// Inhaberschaft übergeben: pure rules shared by /api/org-handover (and its test).

export type FromAfter = "admin" | "member" | "leave";
export type HandoverStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";
export const HANDOVER_DAYS = 14;
const WALLET_RE = /^0x[0-9a-f]{40}$/;

export type HandoverStart = { to_wallet: string; from_after: FromAfter; message: string | null };

/** Checks what an owner sends to start a handover. */
export function parseHandoverStart(
  payload: Record<string, unknown>,
  ownWallet: string,
): { ok: true; value: HandoverStart } | { ok: false; message: string } {
  const to = String(payload.to_wallet ?? "").trim().toLowerCase();
  if (!WALLET_RE.test(to)) return { ok: false, message: "Bitte wähle eine Person aus." };
  if (to === ownWallet.toLowerCase()) return { ok: false, message: "Du kannst nicht an dich selbst übergeben." };
  const after = String(payload.from_after ?? "admin");
  if (after !== "admin" && after !== "member" && after !== "leave") {
    return { ok: false, message: "Bitte wähle, wie du dabei bleibst." };
  }
  const message = String(payload.message ?? "").trim();
  if (message.length > 500) return { ok: false, message: "Die Nachricht ist zu lang (höchstens 500 Zeichen)." };
  return { ok: true, value: { to_wallet: to, from_after: after, message: message || null } };
}

/** A pending request past its date counts as expired, even before anyone touches it. */
export function effectiveStatus(row: { status: HandoverStatus; expires_at: string }, now = new Date()): HandoverStatus {
  return row.status === "pending" && new Date(row.expires_at).getTime() < now.getTime() ? "expired" : row.status;
}

/** German message for a reason accept_org_handover() returns. */
export function acceptFailure(reason: string): string {
  switch (reason) {
    case "expired": return "Diese Anfrage ist abgelaufen.";
    case "not_owner": return "Die Person ist nicht mehr Inhaber dieser Organisation.";
    case "wrong_wallet": return "Diese Anfrage ist nicht an dich gerichtet.";
    case "not_pending": return "Diese Anfrage wurde schon beantwortet oder zurückgezogen.";
    default: return "Diese Anfrage gibt es nicht.";
  }
}
