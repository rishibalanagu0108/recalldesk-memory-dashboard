import { expect, test, type Page } from "@playwright/test";

test("Firebase mode exchanges a verified token, proxies the session, and blocks legacy access", async ({ request, baseURL }) => {
  const prefix = "/backend/api/v1";
  const origin = baseURL!;
  expect((await request.get(`${prefix}/me`)).status()).toBe(401);
  expect((await request.get("/")).status()).toBe(401);

  const crossOrigin = await request.post(`${prefix}/auth/session`, {
    headers: { Origin: "https://wrong.example", Authorization: "Bearer alice" },
  });
  expect(crossOrigin.status()).toBe(403);
  const expired = await request.post(`${prefix}/auth/session`, {
    headers: { Origin: origin, Authorization: "Bearer expired" },
  });
  expect(expired.status()).toBe(401);

  const authenticated = await request.post(`${prefix}/auth/session`, {
    headers: { Origin: origin, Authorization: "Bearer alice" },
  });
  expect(authenticated.status()).toBe(200);
  const setCookie = authenticated.headers()["set-cookie"];
  expect(setCookie).toContain("recalldesk_session=");
  expect(setCookie).toMatch(/httponly/i);
  expect(setCookie).toMatch(/secure/i);
  // This local HTTP test sends the secure cookie explicitly; production uses HTTPS.
  const cookie = setCookie.split(";")[0];
  const me = await request.get(`${prefix}/me`, { headers: { Cookie: cookie } });
  expect(me.status()).toBe(200);
  const profile = await me.json();
  expect(profile.email).toBe("alice@example.test");
  expect(await (await request.get(`${prefix}/me?user_id=another-user`, { headers: { Cookie: cookie } })).json()).toEqual(profile);
  expect((await request.get("/", { headers: { Cookie: cookie } })).status()).toBe(200);
  const ownMemories = await request.get(`${prefix}/memories?user_id=portfolio-demo`, { headers: { Cookie: cookie } });
  expect(ownMemories.status()).toBe(200);
  expect((await ownMemories.json()).total).toBe(0);
  expect((await request.get(`${prefix}/config/mem0/llm`, { headers: { Cookie: cookie } })).status()).toBe(403);

  const headers = { Origin: origin, Cookie: cookie };
  const registered = await request.post(`${prefix}/apps`, { headers, data: { name: "browser agent" } });
  expect(registered.status()).toBe(201);
  const app = await registered.json();
  const issued = await request.post(`${prefix}/api-keys`, { headers, data: { app_id: app.id, name: "browser key" } });
  expect(issued.status()).toBe(201);
  const key = await issued.json();
  expect(key.secret).toMatch(/^rdk_/);
  expect(issued.headers()["cache-control"]).toContain("no-store");
  const listed = await request.get(`${prefix}/api-keys`, { headers: { Cookie: cookie } });
  expect(listed.status()).toBe(200);
  expect(await listed.text()).not.toContain(key.secret);
  const revoked = await request.delete(`${prefix}/api-keys/${key.id}`, { headers });
  expect(revoked.status()).toBe(200);

  const logout = await request.post(`${prefix}/auth/logout`, { headers: { Origin: origin, Cookie: cookie } });
  expect(logout.status()).toBe(200);
  expect(logout.headers()["set-cookie"]).toMatch(/max-age=0/i);
  expect((await request.get(`${prefix}/me`, { headers: { Cookie: cookie } })).status()).toBe(401);
});


async function mockFirebase(page: Page) {
  let name = "carol";
  let verified = true;
  const token = () => {
    const now = Math.floor(Date.now() / 1000);
    return `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ sub: `uid-${name}`, user_id: `uid-${name}`, iat: now, exp: now + 3600, auth_time: now, aud: "recalldesk-test" })).toString("base64url")}.synthetic`;
  };
  await page.route(/https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//, async route => {
    const request = route.request();
    const url = request.url();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") { await route.fulfill({ status: 204, headers }); return; }
    let body: object;
    if (url.includes("accounts:signInWithPassword") || url.includes("accounts:signUp")) {
      const data = request.postDataJSON();
      name = data.email.split("@")[0];
      verified = !url.includes("accounts:signUp");
      body = { localId: `uid-${name}`, email: data.email, idToken: token(), refreshToken: `refresh-${name}`, expiresIn: "3600", registered: true };
    } else if (url.includes("accounts:lookup")) {
      body = { users: [{ localId: `uid-${name}`, email: `${name}@example.test`, emailVerified: verified, providerUserInfo: [{ providerId: "password", email: `${name}@example.test` }], createdAt: "1660000000000", lastLoginAt: `${Date.now()}` }] };
    } else if (url.includes("/token")) {
      body = { access_token: token(), id_token: token(), refresh_token: `refresh-${name}`, expires_in: "3600", token_type: "Bearer", user_id: `uid-${name}`, project_id: "recalldesk-test" };
    } else if (url.includes("accounts:sendOobCode")) {
      body = { email: `${name}@example.test` };
    } else if (url.includes("recaptchaConfig")) {
      body = { recaptchaEnforcementState: [] };
    } else { await route.abort(); return; }
    await route.fulfill({ status: 200, headers, json: body });
  });
}

test("personal dashboard signs in two accounts and manages an agent key lifecycle", async ({ page, browser, baseURL }) => {
  await mockFirebase(page);
  await page.goto("/");
  await expect(page).toHaveURL(/sign-in/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByLabel("Email address").fill("carol@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Connection setup", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect an AI agent" })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("button", { name: "Create Memory" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Memories" }).click();
  await page.getByRole("main").getByRole("button", { name: "Create Memory" }).click();
  await page.getByRole("dialog").getByLabel("Memory", { exact: true }).fill("Carol private browser memory");
  await page.getByRole("button", { name: "Save Memory" }).click();
  await expect(page.getByText("Carol private browser memory", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Agent keys", exact: true }).click();
  await page.getByLabel("Agent name").fill("Carol's agent");
  await page.getByRole("button", { name: "Register agent" }).click();
  await expect(page.getByRole("link", { name: "Carol's agent" })).toBeVisible();
  await page.getByRole("link", { name: "Apps", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Carol's agent" })).toBeVisible();
  await page.getByRole("link", { name: "View details for Carol's agent" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Carol's agent" })).toBeVisible();
  await page.getByRole("link", { name: "Agent keys", exact: true }).click();
  await page.getByLabel("Key name").fill("Carol key");
  await page.getByRole("checkbox", { name: "Write memories" }).check();
  await page.getByRole("button", { name: "Issue key" }).click();
  const secret = await page.getByTestId("new-api-key").textContent();
  expect(secret).toMatch(/^rdk_/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByTestId("new-api-key")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Carol key/ })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Custom memory instructions").fill("Carol preference");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  const other = await browser.newContext({ baseURL });
  try {
    const bob = await other.newPage();
    await mockFirebase(bob);
    await bob.goto("/sign-in");
    await bob.getByLabel("Email address").fill("dave@example.test");
    await bob.getByLabel("Password", { exact: true }).fill("test-password");
    await bob.getByRole("button", { name: "Sign in", exact: true }).click();
    await bob.getByText("Connection setup", { exact: true }).click();
    await expect(bob.getByRole("heading", { name: "Connect an AI agent" })).toBeVisible({ timeout: 20000 });
    await expect(bob.getByText("No memories found")).toBeVisible();
    await expect(bob.getByText("Carol private browser memory", { exact: true })).toHaveCount(0);
    await bob.getByRole("link", { name: "Agent keys", exact: true }).click();
    await expect(bob.getByText("No API keys issued yet.")).toBeVisible();
    await expect(bob.getByText("Carol key")).toHaveCount(0);
    await bob.getByRole("link", { name: "Settings" }).click();
    await expect(bob.getByLabel("Custom memory instructions")).toHaveValue("");
  } finally { await other.close(); }

  await page.getByRole("link", { name: "Agent keys", exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Rotate Carol key", exact: true }).click();
  const replacement = await page.getByTestId("new-api-key").textContent();
  expect(replacement).not.toBe(secret);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("row", { name: /Carol key.*Active/ }).getByRole("button", { name: "Revoke Carol key", exact: true }).click();
  await expect(page.getByText("Revoked", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/sign-in/);
});

test("signup, email verification and password reset screens", async ({ page }) => {
  await mockFirebase(page);
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill("unverified@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByText("Verification email sent.")).toBeVisible();
  await page.getByRole("button", { name: "I've verified my email" }).click();
  await expect(page.getByText("Email is not verified yet.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await page.getByLabel("Email address").fill("unverified@example.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If an account exists, a password reset link has been sent.")).toBeVisible();
});
