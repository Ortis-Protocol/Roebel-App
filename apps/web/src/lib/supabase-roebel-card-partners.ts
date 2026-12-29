// Browser-side reads for the Röbel Card partner pages. Writes: app/actions/roebel-card-partner.ts.
// Mirrors apps/expo/lib/supabase-roebel-card-partners.ts so org owners can
// register from either platform against the same roebel_card_partners table.

import { createClient } from "@/lib/supabase/client";
import type { AgreementMetadata } from "@/lib/roebel-card-agreement-metadata";
import type {
  PartnerStatus,
  Rechtsform,
  RoebelCardPartnerRow,
} from "@/types/roebel-card-voucher";

export type { PartnerStatus, Rechtsform, RoebelCardPartnerRow };
export { RECHTSFORM_LABELS } from "@/types/roebel-card-voucher";

export interface CreatePartnerInput {
  accountId: string;
  rechtsform: Rechtsform;
  vatId: string | null;
  iban: string;
  bic: string | null;
  accountHolder: string;
  agreementMetadata: AgreementMetadata;
}

export async function fetchPartnerByAccountId(
  accountId: string,
): Promise<RoebelCardPartnerRow | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("roebel_card_partners")
    .select("*")
    .eq("account_id", accountId)
    .maybeSingle();

  if (error) {
    if (error.code === "PGRST116") return null;
    console.error("fetchPartnerByAccountId error:", error);
    return null;
  }
  return (data as RoebelCardPartnerRow | null) ?? null;
}

// ---------------------------------------------------------------------------
// Charges (read-only for the partner-facing dashboard)
// ---------------------------------------------------------------------------

export type RoebelCardChargeStatus =
  | "pending"
  | "approved"
  | "declined"
  | "expired"
  | "reversed";

export interface RoebelCardChargeRow {
  id: string;
  card_id: string;
  partner_id: string;
  amount_cents: number;
  offer_id: string | null;
  status: RoebelCardChargeStatus;
  partner_note: string | null;
  created_at: string;
  expires_at: string;
  approved_at: string | null;
  declined_at: string | null;
}

/**
 * Fetch a partner's charges from the last `days` days (default 90). Used by
 * the Übersicht and Transaktionen pages. The 90-day window plus the
 * idx_roebel_charges_partner index keeps this a single, fast query — KPIs
 * and the revenue chart both derive from the same array client-side so we
 * never round-trip twice for the same screen.
 */
export async function fetchChargesForPartner(
  partnerId: string,
  days = 90,
): Promise<RoebelCardChargeRow[]> {
  const supabase = createClient();
  const sinceIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("roebel_card_charges")
    .select(
      "id, card_id, partner_id, amount_cents, offer_id, status, partner_note, created_at, expires_at, approved_at, declined_at",
    )
    .eq("partner_id", partnerId)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("fetchChargesForPartner error:", error);
    return [];
  }
  return (data ?? []) as RoebelCardChargeRow[];
}
