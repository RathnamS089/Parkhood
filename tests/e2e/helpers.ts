import { expect, type APIRequestContext, type Page } from "@playwright/test";

export async function signInDemo(page: Page, next = "/") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: /driver@parkfee\.dev/ }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Collects uncaught page errors and React hydration errors. Map tile network failures are ignored. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|ERR_TUNNEL|tile\.openstreetmap/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/**
 * Clears the in-process rush engine (live holds, the line, the simulator) so a
 * run never sees holds or bookings left over from an earlier run or project.
 */
export async function resetRush(request: APIRequestContext) {
  const r = await request.post("/api/rush/demo", { data: { action: "reset_all" } });
  expect(r.ok()).toBeTruthy();
}
