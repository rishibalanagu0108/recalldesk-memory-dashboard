import { expect, test } from "@playwright/test";

test("dashboard and API proxy require reviewer credentials", async ({ request, baseURL }) => {
  // Use raw fetch so the unauthenticated requests cannot inherit Playwright's HTTP credentials.
  for (const path of ["/", "/backend/api/v1/stats?user_id=test-reviewer"]) {
    const result = await fetch(new URL(path, baseURL), { redirect: "manual" });
    expect(result.status).toBe(401);
    expect(result.headers.get("www-authenticate")).toContain("Basic");
    const invalid = await fetch(new URL(path, baseURL), {
      headers: { Authorization: `Basic ${Buffer.from("wrong:wrong").toString("base64")}` },
    });
    expect(invalid.status).toBe(401);
  }
  const authorized = await request.get("/backend/api/v1/stats?user_id=test-reviewer");
  expect(authorized.status()).toBe(200);
  expect(await authorized.json()).toMatchObject({ total_apps: 1 });
  const crossOrigin = await request.post("/backend/api/v1/memories", {
    headers: { Origin: "https://wrong.example" }, data: { user_id: "test-reviewer", text: "blocked" },
  });
  expect(crossOrigin.status()).toBe(403);
});

test("create, search and edit a memory, then inspect apps and settings", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 500 && response.url().includes("localhost:13000")) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create Memory" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Memories" }).click();
  await page.getByRole("main").getByRole("button", { name: "Create Memory" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Save Memory" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Memory", { exact: true }).fill("Browser test: learning FastAPI");
  await page.getByRole("button", { name: "Save Memory" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Browser test: learning FastAPI", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 Memory", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Browser test: learning FastAPI", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Search memories...").fill("no-match-browser-test");
  await expect(page.getByText("No memories found")).toBeVisible();
  await page.getByPlaceholder("Search memories...").fill("FastAPI");
  await expect(page.getByText("Browser test: learning FastAPI", { exact: true })).toBeVisible();

  await page.getByText("Browser test: learning FastAPI", { exact: true }).click();
  await expect(page).toHaveURL(/\/memory\/[a-f0-9-]+$/);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Memory", { exact: true })).toHaveValue("Browser test: learning FastAPI");
  await dialog.getByLabel("Memory", { exact: true }).fill("Browser test: mastering FastAPI");
  await dialog.getByRole("button", { name: "Update Memory" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Browser test: mastering FastAPI", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Browser test: mastering FastAPI", { exact: true })).toBeVisible();

  await page.goto("/apps");
  await expect(page.getByText("Memories Created")).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset Defaults" })).toBeVisible();
  expect(errors).toEqual([]);
});
