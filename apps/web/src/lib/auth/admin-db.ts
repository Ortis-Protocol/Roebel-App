import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createAdminClient } from "@/lib/supabase/admin"
import { requireAdminActor } from "@/lib/venues/actor"

/** Database access for the admin dashboard: refuses anyone without a dashboard login, then uses the service role.
 *  Server actions can be called without opening the page, so the check has to be here and not only in the middleware. */
export async function adminDb(): Promise<SupabaseClient> {
  await requireAdminActor()
  return createAdminClient()
}
