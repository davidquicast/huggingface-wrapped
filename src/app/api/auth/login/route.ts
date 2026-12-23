import { NextResponse } from "next/server";
import { resolvePublicOrigin } from "@/infrastructure/auth/oauth";

/** Sign-in starts in the app (POST /api/auth/start): this address only leads to the home page. */
export async function GET(req: Request) {
  return NextResponse.redirect(`${resolvePublicOrigin(req)}/`);
}
