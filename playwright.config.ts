import { defineConfig, devices } from "@playwright/test";

const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.trim();
const storefrontFixture = process.env.E2E_STOREFRONT_FIXTURE === "1";
const fixtureUrl = "http://127.0.0.1:55432";
const baseURL = externalBaseUrl || (storefrontFixture ? "http://127.0.0.1:3027" : "http://127.0.0.1:3000");

export default defineConfig({
  testDir: "./e2e",
  ...(storefrontFixture ? { outputDir: "test-results/storefront-e2e" } : {}),
  fullyParallel: true,
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  ...(externalBaseUrl
    ? {}
    : storefrontFixture
      ? {
          webServer: [
            { command: "node e2e/fixtures/storefront-server.mjs", url: `${fixtureUrl}/health` },
            {
              command: "npx next dev --hostname 127.0.0.1 --port 3027",
              url: `${baseURL}/loja/sincro-sneakers`,
              timeout: 120_000,
              env: {
                STOREFRONT_FIXTURE_DEV: "1",
                APP_URL: baseURL,
                NEXT_PUBLIC_SUPABASE_URL: fixtureUrl,
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "storefront-e2e-local",
              },
            },
          ],
        }
      : {
          webServer: {
            command: "npm run dev",
            url: "http://127.0.0.1:3000",
            reuseExistingServer: !process.env.CI,
          },
        }),
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
