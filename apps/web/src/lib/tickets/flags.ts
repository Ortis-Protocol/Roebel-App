import type { SupabaseClient } from "@supabase/supabase-js";

/** app_settings keys that gate the Stripe Connect ticket surfaces. */
export type TicketFlagKey = "stripe_tickets_enabled" | "stripe_connect_enabled" | "mollie_enabled" | "chat_plans_enabled" | "shop_checkout_enabled" | "org_membership_enabled" | "org_fund_enabled" | "org_dues_enabled" | "org_campaigns_enabled" | "org_space_enabled" | "org_sponsors_enabled" | "org_handover_enabled" | "org_chat_enabled";

/**
 * Server-side twin of the Expo gate in apps/expo/lib/supabase-app-settings.ts. The client
 * flag only hides a button — this one is the one that actually closes the route, so a rolled
 * back pilot cannot be re-opened by an old app build or a hand-crafted signed request.
 *
 * Both are NEW surfaces, so a missing key means OFF. Only an explicit 'true' opens the flag
 * to everyone; any other non-empty value is read as a comma-separated wallet allowlist
 * (compared lowercase). A read failure is treated as OFF: closed is the safe direction.
 */
export async function assertTicketsEnabled(
  admin: SupabaseClient,
  key: TicketFlagKey,
  wallet?: string,
): Promise<boolean> {
  let value: string | null = null;
  try {
    const { data, error } = await admin.from("app_settings").select("value").eq("key", key).maybeSingle();
    if (error) {
      console.error(`[tickets/flags] app_settings ${key} read failed`, error.message);
      return false;
    }
    value = typeof data?.value === "string" ? data.value.trim() : null;
  } catch (err) {
    console.error(`[tickets/flags] app_settings ${key} read threw`, err);
    return false;
  }
  if (!value || value === "false") return false;
  if (value === "true") return true;
  if (!wallet) return false;
  return value
    .toLowerCase()
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .includes(wallet.toLowerCase());
}

/**
 * Whether Mollie is offered to this wallet. The flag must let the wallet in, and while the Mollie
 * rail is still in test mode (`livemode` false) only wallets named in the allowlist count: a
 * blanket 'true' must never hand a test-mode rail to a real organisation, whose buyers would land
 * on a test checkout.
 */
export async function mollieOfferedTo(admin: SupabaseClient, wallet: string, livemode: boolean): Promise<boolean> {
  if (!(await assertTicketsEnabled(admin, "mollie_enabled", wallet))) return false;
  if (livemode) return true;
  return !(await assertTicketsEnabled(admin, "mollie_enabled"));
}
