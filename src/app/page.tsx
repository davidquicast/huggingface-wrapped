import { WrappedApp } from "@/components/app/WrappedApp";
import { previewAllowed } from "@/infrastructure/security/preview-mode";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const params = await searchParams;
  const authError = params.auth_error ? params.auth_error.slice(0, 60).replace(/[^a-z0-9_ -]/gi, "") : null;

  return (
    <WrappedApp
      initialAuthError={authError}
      previewEnabled={previewAllowed(null)}
    />
  );
}
