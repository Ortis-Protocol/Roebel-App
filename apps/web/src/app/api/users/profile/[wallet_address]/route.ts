import { NextRequest, NextResponse } from "next/server";
import { readPrivateFields } from "@/lib/private/fields";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicProfile } from "@/lib/supabase-users";

/**
 * GET /api/users/profile/[wallet_address]?viewer=0x...
 * Fetch a privacy-filtered public profile
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ wallet_address: string }> }
) {
  const { wallet_address } = await params;

  if (!wallet_address) {
    return NextResponse.json(
      { error: "wallet_address is required" },
      { status: 400 }
    );
  }

  const viewerWallet = request.nextUrl.searchParams.get("viewer");

  const result = await getPublicProfile(wallet_address, viewerWallet);

  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  const { email_public: emailPublic, ...profile } = result.data!;
  if (emailPublic) {
    try {
      profile.email = (await readPrivateFields(createAdminClient(), wallet_address)).email;
    } catch (error) {
      console.error("[users/profile] email not read", error);
    }
  }
  return NextResponse.json({ success: true, profile });
}
