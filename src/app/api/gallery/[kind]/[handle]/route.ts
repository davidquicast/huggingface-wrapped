import { NextResponse } from "next/server";
import { HandleSchema } from "@/domain/schemas";
import { verifyMediaToken } from "@/infrastructure/auth/media-token";
import { readServerSession } from "@/infrastructure/auth/session";
import { readGalleryImage, THUMB_WIDTH } from "@/infrastructure/dataset/gallery-client";

export async function GET(req: Request, ctx: { params: Promise<{ kind: string; handle: string }> }) {
  const { kind, handle } = await ctx.params;
  const q = new URL(req.url).searchParams;
  if (!verifyMediaToken(q.get("t"), kind, handle) && !(await readServerSession())) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const h = HandleSchema.safeParse(handle);
  if ((kind !== "user" && kind !== "organization") || !h.success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const thumb = q.get("w") === String(THUMB_WIDTH);
  let image: Buffer | null;
  try {
    image = await readGalleryImage(kind, h.data, thumb);
  } catch (err) {
    console.error("[gallery] Image unavailable:", (err as Error).name);
    return NextResponse.json({ error: "Image unavailable" }, { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } });
  }
  if (!image) return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

  return new NextResponse(new Uint8Array(image), {
    headers: {
      "Content-Type": thumb ? "image/webp" : "image/png",
      // The URL changes with the card (`v`), so a copy can live as long as its token.
      "Cache-Control": "private, max-age=7200",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
