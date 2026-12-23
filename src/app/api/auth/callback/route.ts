import { callbackPage } from "@/infrastructure/auth/in-frame-login";

/**
 * Hugging Face sends the sign-in back here (inside the Space iframe). The page
 * finishes it with this browser's nonce; see in-frame-login.ts.
 */
export async function GET() {
  return callbackPage();
}
