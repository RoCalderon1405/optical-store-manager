/** Fictional data only. */
import { expect, type Page } from "@playwright/test";

export const EMAIL = "persona@example.com";
export const PASSWORD = "clave ficticia 1";

export const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
export const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
/** Password inputs have no textbox role. */
export const secret = (page: Page, name: string) => page.getByLabel(name, { exact: true });
export const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

/** Collects console errors, uncaught errors and CSP violations of the page. */
export async function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.exposeFunction("cspViolation", (v: string) => problems.push(v));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) =>
    (window as unknown as { cspViolation: (v: string) => void }).cspViolation(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  return problems;
}

export async function fillSetup(page: Page) {
  await expect(heading(page, "Crea tu acceso")).toBeFocused();
  await field(page, "Correo").fill(EMAIL);
  await secret(page, "Contraseña").fill(PASSWORD);
  await secret(page, "Repetir contraseña").fill(PASSWORD);
  await press(page, "Continuar");
  await expect(heading(page, "Guarda tu código de recuperación")).toBeFocused();
  return (await page.getByTestId("recovery-code").textContent())!;
}

/** First run up to the home. */
export async function createAccess(page: Page) {
  const code = await fillSetup(page);
  await field(page, "Últimos 4 caracteres del código").fill(code.slice(-4));
  await press(page, "Guardar y entrar");
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
}
