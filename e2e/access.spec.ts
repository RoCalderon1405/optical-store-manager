import { expect, test, type Page } from "@playwright/test";
import { EMAIL, field, fillSetup, heading, PASSWORD, press, secret, watch } from "./helpers";

const NEXT = "otra clave ficticia 2";

/** Each step in both themes; the app follows the device while it is open. */
async function shot(page: Page, step: string) {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.screenshot({ path: `test-results/capturas/access-${step}-${theme}-${test.info().project.name}.png`, fullPage: true });
  }
}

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
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  await expect(heading(page, "¿Quién está enfrente?")).toBeFocused();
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
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();

  await page.reload();
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Entrar");
  await expect(secret(page, "Contraseña")).toHaveAccessibleDescription("La contraseña no es correcta.");
  await secret(page, "Contraseña").fill(NEXT);
  await press(page, "Entrar");
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  expect(problems).toEqual([]);
});

/** The last one is what 1280x800 becomes at 200% zoom. */
const SIZES = [[1280, 800], [1280, 600], [390, 844], [320, 568], [640, 400]] as const;

/**
 * At every size: no sideways scroll, and each text, field and button is reachable by scrolling and
 * lies inside the screen and inside the rim of the lens.
 */
async function fits(page: Page, step: string) {
  const original = page.viewportSize()!;
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const problems = await page.evaluate(() => {
      const root = document.documentElement;
      const lens = document.querySelector("main")!;
      // With the content out of the way, a point hits the lens only if it is inside its curved edge.
      const bare = document.head.appendChild(document.createElement("style"));
      bare.textContent = "main * { pointer-events: none !important } .ui-toasts { display: none }";
      const found: string[] = root.scrollWidth > root.clientWidth ? ["sideways scroll"] : [];
      for (const element of lens.querySelectorAll("h1, p, label, input, button, code, .ui-hint, .ui-error")) {
        element.scrollIntoView({ block: "center" });
        const control = element.matches("input, button, code");
        const text = document.createRange();
        text.selectNodeContents(element);
        for (const box of control ? [element.getBoundingClientRect()] : text.getClientRects()) {
          // Controls have rounded corners of their own, so they are probed a little inwards.
          const inset = control ? 4 : 1;
          for (const x of [box.left + inset, box.right - inset])
            for (const y of [box.top + inset, box.bottom - inset])
              if (x < 0 || x > root.clientWidth || y < 0 || y > root.clientHeight || document.elementFromPoint(x, y) !== lens)
                found.push(`${element.tagName} "${element.textContent || element.getAttribute("name")}" at ${Math.round(x)},${Math.round(y)}`);
        }
      }
      bare.remove();
      scrollTo(0, 0);
      return found;
    });
    expect(problems, `${step} at ${width}x${height}`).toEqual([]);
    // Both projects set the same sizes: one picture of each is enough.
    if (test.info().project.name !== "escritorio") continue;
    const name = `test-results/capturas/size-${step}-${width}x${height}-${test.info().project.name}`;
    await page.screenshot({ path: `${name}.png` });
    if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)) {
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.screenshot({ path: `${name}-bottom.png` });
      await page.evaluate(() => scrollTo(0, 0));
    }
  }
  await page.setViewportSize(original);
}

test("every step fits any window, also with errors, and the decoration stays out of the way", async ({ page }) => {
  // Every step at every size, with dozens of screenshots in `escritorio`: it can go over the default limit.
  test.slow();
  await page.goto("/");
  await expect(heading(page, "Crea tu acceso")).toBeFocused();
  const wall = page.locator(".access-wall");
  await expect(wall).toHaveAttribute("aria-hidden", "true");
  await expect(wall).toHaveCSS("pointer-events", "none");
  await expect(wall.locator("a, button, input, [tabindex]")).toHaveCount(0);
  await expect(page.getByRole("img")).toHaveCount(0);

  await fits(page, "setup");
  await press(page, "Continuar");
  await expect(field(page, "Correo")).toHaveAttribute("aria-invalid", "true");
  await fits(page, "setup-errors");

  await page.reload();
  const code = await fillSetup(page);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); });
  await press(page, "Copiar");
  await press(page, "Guardar y entrar");
  await expect(field(page, "Últimos 4 caracteres del código")).toHaveAttribute("aria-invalid", "true");
  await fits(page, "code-errors");
  await field(page, "Últimos 4 caracteres del código").fill(code.slice(-4));
  await press(page, "Guardar y entrar");
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();

  await press(page, "Bloquear");
  await fits(page, "unlock");
  // The plain text button keeps a target a finger can hit and a visible focus.
  const forgot = page.getByRole("button", { name: "Olvidé mi contraseña" });
  expect((await forgot.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await secret(page, "Contraseña").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(forgot).toBeFocused();
  await expect(forgot).toHaveCSS("outline-style", "solid");
  await secret(page, "Contraseña").fill("clave equivocada");
  await press(page, "Entrar");
  await expect(secret(page, "Contraseña")).toHaveAttribute("aria-invalid", "true");
  await fits(page, "unlock-error");

  await press(page, "Olvidé mi contraseña");
  await fits(page, "recover");
  await secret(page, "Contraseña nueva").fill("corta");
  await press(page, "Cambiar contraseña y entrar");
  await expect(field(page, "Código de recuperación")).toHaveAttribute("aria-invalid", "true");
  await fits(page, "recover-errors");
});
