"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { currentActor, reason } from "@/lib/venues/actor"
import { assertAccount } from "@/lib/venues/service"
import { ibanLast4, normalizeIban } from "@/lib/iban"
import type { CreatePartnerInput } from "@/lib/supabase-roebel-card-partners"
import type { RoebelCardPartnerRow } from "@/types/roebel-card-voucher"

type Result<T> = { success: true; data: T } | { success: false; error: string }

/** Registers an organisation as a partner; always waits for approval. Owners and admins of the organisation only. */
export async function registerPartner(input: CreatePartnerInput): Promise<Result<RoebelCardPartnerRow>> {
  try {
    const db = createAdminClient()
    await assertAccount(db, await currentActor(), input.accountId)
    const iban = normalizeIban(input.iban)
    const { data, error } = await db.from("roebel_card_partners").insert({
      account_id: input.accountId, iban_last4: ibanLast4(iban), bic: input.bic || null, account_holder: input.accountHolder,
      rechtsform: input.rechtsform, vat_id: input.vatId || null, agreement_metadata: input.agreementMetadata,
      agreement_version: input.agreementMetadata.agreement_version, agreement_signed_at: input.agreementMetadata.accepted_at,
      status: "pending",
    }).select().single()
    if (error) throw error
    const { error: ibanError } = await db.rpc("set_partner_iban", { p_partner_id: data.id, p_iban_plain: iban })
    if (ibanError) throw ibanError
    return { success: true, data: data as RoebelCardPartnerRow }
  } catch (error) {
    console.error("registerPartner", error)
    return { success: false, error: reason(error, "Der Antrag konnte nicht gespeichert werden.") }
  }
}

/** New IBAN for payouts. set_partner_iban encrypts it and sets the last four digits. */
export async function changePartnerIban(partnerId: string, ibanPlain: string): Promise<Result<null>> {
  try {
    const db = createAdminClient()
    const { data } = await db.from("roebel_card_partners").select("account_id").eq("id", partnerId).maybeSingle()
    await assertAccount(db, await currentActor(), data?.account_id)
    const { error } = await db.rpc("set_partner_iban", { p_partner_id: partnerId, p_iban_plain: normalizeIban(ibanPlain) })
    if (error) throw error
    return { success: true, data: null }
  } catch (error) {
    console.error("changePartnerIban", error)
    return { success: false, error: reason(error, "Die IBAN konnte nicht gespeichert werden.") }
  }
}
