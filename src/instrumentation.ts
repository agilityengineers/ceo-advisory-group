export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkStorageConfig } = await import("@/server/services/storage");
    checkStorageConfig();
  }
}
