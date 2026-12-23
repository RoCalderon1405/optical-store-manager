import { expect, test, type Page } from "@playwright/test";

const ready = (page: Page) => page.getByText("La aplicación está en construcción.");

/** Collects console errors, uncaught errors and CSP violations of the page. */
async function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.exposeFunction("cspViolation", (v: string) => problems.push(v));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) =>
    (window as unknown as { cspViolation: (v: string) => void }).cspViolation(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  return problems;
}

test("opens the database under the production headers, also after reloading", async ({ page }) => {
  const problems = await watch(page);
  const response = (await page.goto("/"))!;
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(headers["x-robots-tag"]).toBe("noindex");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  await expect(ready(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--primario-claro"))).toBe("#0E2A56");
  await page.reload();
  await expect(ready(page)).toBeVisible();
  // Any other path serves the app too.
  await page.goto("/pacientes");
  await expect(ready(page)).toBeVisible();
  expect(problems).toEqual([]);
  await page.screenshot({ path: `test-results/capturas/app-${test.info().project.name}.png` });
});

test("a second tab says why it cannot open, and retrying works once the first one closes", async ({ context, page }) => {
  await page.goto("/");
  await expect(ready(page)).toBeVisible();
  const second = await context.newPage();
  const problems = await watch(second);
  await second.goto("/");
  const message = second.getByRole("alert");
  const retry = second.getByRole("button", { name: "Reintentar" });
  await expect(message).toHaveText("La app ya está abierta en otra pestaña. Ciérrala y vuelve a intentar.");
  await second.screenshot({ path: `test-results/capturas/app-other-tab-${test.info().project.name}.png` });
  // Retrying too early changes nothing.
  await retry.click();
  await expect(message).toContainText("otra pestaña");
  await page.close();
  await retry.click();
  await expect(ready(second)).toBeVisible();
  expect(problems).toEqual([]);
});

test("the theme is set before the first paint and follows the device", async ({ page }) => {
  // Nothing can be painted before <body> exists: the theme has to be there by then.
  await page.addInitScript(() => new MutationObserver((_changes, observer) => {
    if (!document.body) return;
    (window as unknown as { themeAtBody: string | undefined }).themeAtBody = document.documentElement.dataset.theme;
    observer.disconnect();
  }).observe(document, { childList: true, subtree: true }));
  const atBody = () => page.evaluate(() => (window as unknown as { themeAtBody?: string }).themeAtBody);
  const background = () => page.locator("body").evaluate((e) => getComputedStyle(e).backgroundColor);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  expect(await atBody()).toBe("dark");
  await expect(ready(page)).toBeVisible();
  expect(await background()).toBe("rgb(18, 21, 26)");
  await page.screenshot({ path: `test-results/capturas/app-dark-${test.info().project.name}.png` });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await background()).toBe("rgb(255, 255, 255)");
  await page.reload();
  expect(await atBody()).toBe("light");
});
