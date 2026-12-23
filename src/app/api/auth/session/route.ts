import { NextResponse } from "next/server";
import { getOAuthConfig } from "@/infrastructure/auth/oauth";
import { readServerSession } from "@/infrastructure/auth/session";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  const oauth = getOAuthConfig();
  const localDevSignInEnabled =
    process.env.NODE_ENV !== "production" &&
    Boolean(process.env.HF_TOKEN?.trim());
  const oauthConfigured = oauth.enabled || localDevSignInEnabled;
  const serverSession = await readServerSession();

  if (!serverSession) {
    return NextResponse.json({
      authenticated: false,
      oauthConfigured,
      user: null,
    }, NO_STORE);
  }

  return NextResponse.json({
    authenticated: true,
    oauthConfigured,
    user: {
      username: serverSession.session.username,
      displayName: serverSession.session.displayName,
      avatarUrl: serverSession.session.avatarUrl,
      authMethod: serverSession.session.authMethod,
    },
  }, NO_STORE);
}
