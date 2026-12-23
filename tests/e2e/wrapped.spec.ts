import { expect, test } from "@playwright/test";

test("signed-out visitors see a prominent sign-in and no token box", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Sign in with Hugging Face/ })).toBeVisible();
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  await expect(page.getByText(/Sign in to see the wall/)).toBeVisible();
});

test("anonymous API access is rejected", async ({ request }) => {
  expect((await request.post("/api/wrapped", { data: { mode: "individual" } })).status()).toBe(401);
  expect((await request.get("/api/gallery")).status()).toBe(401);
  expect((await request.get("/api/me")).status()).toBe(401);
});

test("signed-in story plays end to end with no page scroll inside the story", async ({ page }) => {
  test.skip(!process.env.HF_TOKEN, "Local sign-in needs HF_TOKEN");
  await page.goto("/api/auth/login");
  await page.getByRole("button", { name: /Unwrap my 2026/ }).click();
  const stage = page.locator("[aria-roledescription=story]");
  await expect(stage).toBeVisible({ timeout: 90_000 });
  const label = (await stage.getAttribute("aria-label")) ?? "";
  const total = Number(label.match(/of (\d+)/)?.[1] ?? 1);
  for (let i = 1; i < total; i++) {
    const overflow = await stage.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
    expect(overflow).toBe(false);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(400);
  }
  await expect(page.getByRole("radio", { name: /Story/ })).toBeVisible();
  await page.getByRole("radio", { name: /Square/ }).click();
  const png = await page.request.get("/api/wrapped/share-card?mode=individual&format=square");
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toContain("image/png");
});
