/** The return from Google under the production headers. Google itself is never reached. */
import { expect, test, type Page } from "@playwright/test";
import { SimulatedDrive } from "../test/google-drive";
import { heading, watch } from "./helpers";

/** Keeps what /google hands over, as the app's sign-in would. */
const listen = (page: Page) =>
  page.evaluate(() => {
    const received: string[] = [];
    new BroadcastChannel("google-auth").onmessage = (e) => received.push(e.data);
    Object.assign(window, { received });
  });
const received = (page: Page) => page.evaluate(() => (window as unknown as { received: string[] }).received);
const REPLY = "state=s1&access_token=fictional-token&expires_in=3599&scope=x";

test("the popup hands over the reply through the channel and closes", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page, "Crea tu acceso")).toBeVisible();
  await listen(page);
  const problems = await watch(page);
  const popup = page.waitForEvent("popup");
  // Without an opener, as when Google's pages cut it.
  await page.evaluate((reply) => {
    const opened = window.open("about:blank")!;
    opened.opener = null;
    opened.location.replace(`/google#${reply}`);
  }, REPLY);
  const closed = await popup;
  await expect.poll(() => received(page)).toEqual([REPLY]);
  await expect.poll(() => closed.isClosed()).toBe(true);
  expect(problems).toEqual([]);
});

test("the address is served as is, clears the reply and, if it cannot close, says to go back", async ({ context, page }) => {
  await page.goto("/");
  await listen(page);
  const other = await context.newPage();
  const problems = await watch(other);
  const withExtension = await other.request.get("/google.html", { maxRedirects: 0 });
  expect([withExtension.status(), withExtension.headers().location]).toEqual([307, "/google"]);
  await other.goto("/registro"); // with history, a page that no script opened cannot close itself
  const response = (await other.goto(`/google#${REPLY}`))!;
  // 200 at once: the redirect address registered in Google is this one, without ".html".
  expect(response.status()).toBe(200);
  expect(response.request().redirectedFrom()).toBeNull();
  expect(response.headers()["content-security-policy"]).toContain("connect-src 'self' https://www.googleapis.com;");
  await expect.poll(() => received(page)).toEqual([REPLY]);
  await expect(other.getByText("Regresa a la app.")).toBeVisible();
  expect(new URL(other.url()).hash).toBe("");
  expect(problems).toEqual([]);
});

test("the policy lets the app reach the Drive API and nothing else outside", async ({ context, page }) => {
  const google = new SimulatedDrive();
  await context.route("https://www.googleapis.com/**", google.route);
  await context.route("https://example.com/**", (route) => route.fulfill({ body: "never" }));
  await page.goto("/");
  const get = (url: string) =>
    page.evaluate(([url, token]) => fetch(url!, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.status, () => "blocked"), [url, google.token] as const);
  expect(await get("https://www.googleapis.com/drive/v3/files?q=trashed%20%3D%20false&pageSize=10")).toBe(200);
  expect(await get("https://example.com/x")).toBe("blocked");
});
