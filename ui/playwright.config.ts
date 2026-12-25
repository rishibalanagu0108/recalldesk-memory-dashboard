import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const baseURL = "http://localhost:13000";
const credentials = { username: "test-reviewer", password: "test-password" };
const firebaseMode = process.env.RECALLDESK_E2E_AUTH_MODE === "firebase";
const frontendEnv = {
  RECALLDESK_E2E: "1",
  RECALLDESK_DASHBOARD_ORIGIN: baseURL,
  RECALLDESK_HOSTED: "1",
  RECALLDESK_AUTH_MODE: firebaseMode ? "firebase" : "reviewer",
  RECALLDESK_DASHBOARD_CREDENTIALS: `${credentials.username}:${credentials.password}`,
  RECALLDESK_BACKEND_ORIGIN: "http://127.0.0.1:18765",
  RECALLDESK_API_TOKEN: "test-token-only-for-local-tests-123456",
  NEXT_PUBLIC_API_URL: "/backend",
  NEXT_PUBLIC_USER_ID: "test-reviewer",
  NEXT_PUBLIC_MCP_ORIGIN: "http://127.0.0.1:18765",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_FIREBASE_API_KEY: "test-firebase-api-key",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "recalldesk-test",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "recalldesk-test.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_APP_ID: "test-firebase-app",
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: firebaseMode ? "**/firebase-auth.spec.ts" : "**/dashboard.spec.ts",
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 45_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    httpCredentials: firebaseMode ? undefined : credentials,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: `"${process.env.RECALLDESK_TEST_PYTHON || "python"}" -m tests.e2e_server`,
      cwd: path.resolve(__dirname, "../api"),
      env: { RECALLDESK_E2E_AUTH_MODE: firebaseMode ? "firebase" : "reviewer" },
      url: "http://127.0.0.1:18765/healthz",
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "node scripts/e2e-build.mjs && node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 13000",
      env: frontendEnv,
      url: baseURL,
      timeout: 240_000,
      reuseExistingServer: false,
    },
  ],
});
