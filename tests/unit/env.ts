/** Settings for the unit and integration tests. No real service is contacted. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://cag:cag_local_dev@127.0.0.1:5432/cag_test";

export function applyTestEnv() {
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: TEST_DATABASE_URL,
    PLATFORM_ROOT_DOMAIN: "platform.test",
    APP_HOSTS: "app.platform.test",
    EDGE_SHARED_SECRET: "edge-secret-for-tests",
    SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SUPER_ADMIN_EMAILS: "owner@platform.test",
    AUTH_PROVIDER: "test",
    AUTH_TEST_SECRET: "auth-secret-for-tests",
    // SendGrid and Cloudflare are stand-ins: no test ever calls a real service.
    SERVICES_MODE: "fake",
    CLOUDFLARE_CNAME_TARGET: "customers.platform.test",
    // The stand-in Stripe signs its events with this.
    STRIPE_WEBHOOK_SECRET: "whsec_for_tests",
    STORAGE_LOCAL_DIR: ".data/test-files",
  });
  delete process.env.SENDGRID_API_KEY;
  delete process.env.STORAGE_BUCKET;
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ZONE_ID;
}
