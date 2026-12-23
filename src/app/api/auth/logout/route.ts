import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  destroyServerSession,
  isRequestHttps,
} from "@/infrastructure/auth/session";

export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: false });
  if (forbidden) return forbidden;
  await destroyServerSession();
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, isRequestHttps(req));
  return res;
}
