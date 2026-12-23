/** Runs once when the server starts (Next.js convention). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startServer } = await import("./infrastructure/runtime/startup");
  startServer();
}
