import { expect, test, type Page } from "@playwright/test";
import { EMAIL, field, fillSetup, heading, PASSWORD, press, secret, watch } from "./helpers";

const NEXT = "otra clave ficticia 2";

/** Screenshots: light on the desktop, dark on the phone. */
test.beforeEach(async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: info.project.name === "celular" ? "dark" : "light" });
});

const shot = (page: Page, step: string) =>
  page.screenshot({ path: `test-results/capturas/access-${step}-${test.info().project.name}.png`, fullPage: true });

test("first run, reload, unlock, block and forgotten password", async ({ page }) => {
  const problems = await watch(page);
  await page.goto("/");
  await expect(heading(page, "Crea tu acceso")).toBeVisible();
  await shot(page, "1-setup");

  // Empty.
  await press(page, "Continuar");
  await expect(field(page, "Correo")).toBeFocused();
  await expect(field(page, "Correo")).toHaveAccessibleDescription("Correo no válido");
  await expect(secret(page, "Contraseña")).toHaveAccessibleDescription("Mínimo 10 caracteres Usa al menos 10 caracteres");

  // Invalid: short and different, then only different.
  await field(page, "Correo").fill("sin-arroba");
  await secret(page, "Contraseña").fill("corta");
  await secret(page, "Repetir contraseña").fill("otra");
  await press(page, "Continuar");
  await expect(secret(page, "Contraseña")).toHaveAttribute("aria-invalid", "true");
  await shot(page, "2-setup-errors");
  await field(page, "Correo").fill(EMAIL);
  await secret(page, "Contraseña").fill(PASSWORD);
  await secret(page, "Repetir contraseña").fill(`${PASSWORD}x`);
  await press(page, "Continuar");
  await expect(secret(page, "Repetir contraseña")).toHaveAccessibleDescription("Las contraseñas no coinciden");

  // Fixing the other field is enough.
  await secret(page, "Contraseña").fill(`${PASSWORD}x`);
  await secret(page, "Repetir contraseña").press("Enter");
  await expect(heading(page, "Guarda tu código de recuperación")).toBeFocused();
  await page.reload();

  // Closing on the code screen starts again.
  const first = await fillSetup(page);
  await page.reload();
  const code = await fillSetup(page);
  expect(code).not.toBe(first);
  expect(code).toMatch(/^([2-9A-HJ-NP-Z]{4}-){6}[2-9A-HJ-NP-Z]{4}$/);
  await shot(page, "3-code");

  await press(page, "Copiar");
  await expect(page.getByRole("status")).toContainText("Código copiado");
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); });
  await press(page, "Copiar");
  await expect(page.getByRole("alert")).toContainText("No se pudo copiar");

  await press(page, "Guardar y entrar");
  await expect(field(page, "Últimos 4 caracteres del código")).toHaveAttribute("aria-invalid", "true");
  await field(page, "Últimos 4 caracteres del código").fill(code.slice(-4).toLowerCase());
  await press(page, "Guardar y entrar");
  await expect(page.getByText("La aplicación está en construcción.")).toBeVisible();
  await expect(heading(page, "Todo listo")).toBeFocused();
  await shot(page, "4-open");

  await page.reload();
  await expect(heading(page, "Entrar")).toBeFocused();
  await expect(field(page, "Correo")).toHaveValue(EMAIL);
  await shot(page, "5-unlock");
  await secret(page, "Contraseña").fill("clave equivocada");
  await secret(page, "Contraseña").press("Enter");
  await expect(secret(page, "Contraseña")).toHaveAccessibleDescription("La contraseña no es correcta.");
  await shot(page, "6-wrong-password");
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Mostrar contraseña");
  await expect(secret(page, "Contraseña")).toHaveAttribute("type", "text");
  await press(page, "Ocultar contraseña");
  await expect(secret(page, "Contraseña")).toHaveAttribute("type", "password");
  await press(page, "Entrar");
  await press(page, "Bloquear");
  await expect(heading(page, "Entrar")).toBeFocused();
  await expect(secret(page, "Contraseña")).toHaveValue("");

  await press(page, "Olvidé mi contraseña");
  await expect(heading(page, "Recupera tu acceso")).toBeFocused();
  await press(page, "Cambiar contraseña y entrar");
  await expect(field(page, "Código de recuperación")).toHaveAccessibleDescription("Escribe tu código de recuperación");
  await field(page, "Código de recuperación").fill("2222-2222");
  await secret(page, "Contraseña nueva").fill(NEXT);
  await secret(page, "Repetir contraseña").fill(NEXT);
  await press(page, "Cambiar contraseña y entrar");
  await expect(field(page, "Código de recuperación")).toHaveAccessibleDescription("El código de recuperación no es correcto.");
  await shot(page, "7-recover");
  await field(page, "Código de recuperación").fill(code.toLowerCase().replaceAll("-", " "));
  await press(page, "Cambiar contraseña y entrar");
  await expect(heading(page, "Todo listo")).toBeVisible();

  await page.reload();
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Entrar");
  await expect(secret(page, "Contraseña")).toHaveAccessibleDescription("La contraseña no es correcta.");
  await secret(page, "Contraseña").fill(NEXT);
  await press(page, "Entrar");
  await expect(heading(page, "Todo listo")).toBeVisible();
  expect(problems).toEqual([]);
});
