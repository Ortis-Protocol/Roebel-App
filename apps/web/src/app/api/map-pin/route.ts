import { NextResponse } from "next/server";
import { isOwnStorageImage, renderPinImage } from "@/lib/maps/pin-image";

export const runtime = "nodejs";

const MAX_BYTES = 15 * 1024 * 1024;

/** GET /api/map-pin?src=<public storage url>: a logo as a round pin for the app's map. */
export async function GET(request: Request) {
  const src = new URL(request.url).searchParams.get("src") ?? "";
  if (!isOwnStorageImage(src, process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    return NextResponse.json({ error: "src not allowed" }, { status: 400 });
  }
  try {
    const res = await fetch(src, { signal: AbortSignal.timeout(10_000), redirect: "error" });
    if (!res.ok) return NextResponse.json({ error: "image not found" }, { status: 404 });
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) {
      return NextResponse.json({ error: "image too large" }, { status: 413 });
    }
    const png = await renderPinImage(Buffer.from(await res.arrayBuffer()));
    // Uploads get a new file name, so a pin never changes under its URL.
    return new NextResponse(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=2592000, s-maxage=31536000, immutable" },
    });
  } catch (error) {
    console.error("[map-pin]", error);
    return NextResponse.json({ error: "image could not be drawn" }, { status: 422 });
  }
}
