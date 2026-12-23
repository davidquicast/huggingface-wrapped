import { NextResponse } from "next/server";
import { readServerSession } from "@/infrastructure/auth/session";
import { readPublicOverview } from "@/infrastructure/hf-hub/org-membership";

/** Signed-in user's public profile bits: PRO status and public org memberships (quick picks). */
export async function GET() {
  const s = await readServerSession();
  if (!s) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  // Optional: the app works without it.
  const profile = await readPublicOverview(s.session.username);

  return NextResponse.json(
    {
      username: s.session.username,
      displayName: s.session.displayName,
      avatarUrl: s.session.avatarUrl,
      isPro: profile?.isPro ?? false,
      orgs: profile?.orgs.slice(0, 24) ?? [],
    },
    { headers: { "Cache-Control": "private, max-age=60" } },
  );
}
