import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import { destroyServerSession } from "@/infrastructure/auth/session";

export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: false });
  if (forbidden) return forbidden;
  await destroyServerSession();
  return NextResponse.json({ ok: true });
}
