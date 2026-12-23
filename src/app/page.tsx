import { WrappedApp } from "@/components/app/WrappedApp";
import { readServerSession } from "@/infrastructure/auth/session";
import { previewAllowed } from "@/infrastructure/security/preview-mode";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const serverSession = await readServerSession();
  const params = await searchParams;
  const authError = params.auth_error ? params.auth_error.slice(0, 60).replace(/[^a-z0-9_ -]/gi, "") : null;

  return (
    <WrappedApp
      initialUser={
        serverSession
          ? {
              username: serverSession.session.username,
              displayName: serverSession.session.displayName,
              avatarUrl: serverSession.session.avatarUrl,
              authMethod: serverSession.session.authMethod,
            }
          : null
      }
      initialAuthError={authError}
      previewEnabled={previewAllowed(serverSession?.session.username)}
    />
  );
}
