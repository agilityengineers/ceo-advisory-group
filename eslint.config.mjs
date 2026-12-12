import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    ".next-e2e/**",
    ".data/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The design export is reference material, not code we maintain.
    "design/**",
    "drizzle/**",
    "test-results/**",
    "playwright-report/**",
  ]),
  {
    // Every log line goes through src/server/log.ts, which keeps keys,
    // tokens, codes and visitors' emails and phone numbers out of the log.
    files: ["src/**", "worker/**"],
    rules: { "no-console": "error" },
  },
  {
    // One site never sees another site's data. Feature code reaches the
    // database through siteDb(), which is locked to one site. Only the
    // server core, the super admin screens and the public file route may
    // use the unlocked door.
    files: ["src/features/**", "src/app/**", "src/ui/**"],
    ignores: ["src/features/admin/**", "src/app/api/**", "src/app/files/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/server/db/client",
              importNames: ["platformDb"],
              message:
                "Use siteDb(siteId, ...) so the query is locked to one site. platformDb is for the server core and super admin screens only.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
