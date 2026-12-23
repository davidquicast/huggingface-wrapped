import { NextResponse } from "next/server";
import { getOAuthConfig } from "@/infrastructure/auth/oauth";
import { getGalleryDatasetConfig } from "@/infrastructure/dataset/gallery-client";
import { generationGate } from "@/infrastructure/runtime/gate";

/** Liveness for the container health check: no network, so a slow Hub never marks the app unhealthy. */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: "hf-wrapped-2026",
      year: 2026,
      oauthConfigured: getOAuthConfig().enabled,
      inferenceEnabled: Boolean(process.env.HF_TOKEN2?.trim() && process.env.HF_INFERENCE_BILL_TO?.trim()),
      galleryConfigured: Boolean(getGalleryDatasetConfig().datasetId),
      generations: generationGate().stats,
      timestamp: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
