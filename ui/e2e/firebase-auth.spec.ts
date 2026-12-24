import { expect, test } from "@playwright/test";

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
