import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests. They run against a real copy of the app, signed in
 * through the test sign-in, with its own database. A second small server
 * hands out the design files so screens can be compared with what was drawn.
 */

// Two runs side by side need their own ports, and each its own copy of the project and its own database.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const DESIGN_PORT = Number(process.env.E2E_DESIGN_PORT ?? 3101);
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://cag:cag_local_dev@127.0.0.1:5432/cag_e2e";

export const E2E_ENV = {
  NEXT_DIST_DIR: ".next-e2e",
  DATABASE_URL: E2E_DATABASE_URL,
  PLATFORM_ROOT_DOMAIN: "localhost",
  APP_HOSTS: `localhost:${E2E_PORT}`,
  EDGE_SHARED_SECRET: "edge-secret-for-e2e",
  SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  SUPER_ADMIN_EMAILS: "owner@e2e.test",
  AUTH_PROVIDER: "test",
  AUTH_TEST_SECRET: "auth-secret-for-e2e",
  // SendGrid and Cloudflare are stand-ins: no test ever calls a real service.
  SERVICES_MODE: "fake",
  CLOUDFLARE_API_TOKEN: "",
  CLOUDFLARE_ZONE_ID: "",
  CLOUDFLARE_CNAME_TARGET: "customers.localhost",
  STORAGE_LOCAL_DIR: ".data/e2e-files",
  SENDGRID_API_KEY: "",
  STORAGE_BUCKET: "",
};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One shared database, so one test at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: "off",
    // Text is drawn the same on every machine: GitHub's runners would
    // otherwise snap letters to whole pixels, as their font settings ask.
    // A dashboard answers on addresses of its own, which here lead to this machine.
    launchOptions: { args: ["--font-render-hinting=none", "--host-resolver-rules=MAP chair-dashboard.com 127.0.0.1,MAP chairdashboard.com 127.0.0.1"] },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /phone\.spec\.ts/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone\.spec\.ts/ },
  ],
  webServer: [
    {
      command: `npx next dev -p ${E2E_PORT}`,
      url: `http://localhost:${E2E_PORT}/api/health`,
      env: E2E_ENV,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `node tests/e2e/design-server.mjs ${DESIGN_PORT}`,
      url: `http://localhost:${DESIGN_PORT}/SuperAdmin.dc.html`,
      reuseExistingServer: false,
    },
  ],
});
