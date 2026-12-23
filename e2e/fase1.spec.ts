import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("configurar la óptica, dar de alta y completar el registro del paciente", async ({ page, browser }, info) => {
  test.setTimeout(60_000);
  const optica = info.project.name;
  const correo = `${optica}@example.com`;
  const foto = (n: string) => page.screenshot({ path: `test-results/capturas/${optica}-${n}.png`, fullPage: true });

  await page.goto(`/entrar?optica=${optica}`);
  await page.getByLabel("Correo").fill(correo);
  await page.getByRole("button", { name: "Enviar código" }).click();
  await expect(page.getByLabel("Código")).toBeVisible();
  let codigo = "";
  await expect.poll(() => (codigo = readFileSync(".wrangler/e2e/servidor.log", "utf8").match(new RegExp(`${correo} \\|.*\\| (\\d{6})`))?.[1] ?? "")).toMatch(/\d{6}/);
  await page.getByLabel("Código").fill(codigo);
  await page.getByRole("button", { name: "Entrar" }).click();

  // La primera vez lleva a configurar.
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  await page.getByLabel("Logo", { exact: true }).setInputFiles("../marketing/brand/pluslens-horizontal-color.svg");
  await expect(page.getByText("Tomamos estos colores de tu logo")).toBeVisible();
  await page.getByLabel("Correo").fill("contacto@example.com");
  await page.getByLabel("Dirección").fill("Calle Prueba 1, Aguascalientes");
  await page.getByRole("button", { name: "Usar un borrador" }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Configuración guardada.")).toBeVisible();
  await expect(page.locator("aside img")).toBeVisible();
  await foto("1-configuracion");

  await page.getByRole("link", { name: "Pacientes" }).click();
  await page.getByRole("button", { name: "Nuevo paciente" }).click();
  await page.getByLabel("Nombre completo").fill("Sofía Prueba Ruiz");
  await page.getByLabel("Teléfono").fill("449 555 0101");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.getByRole("button", { name: "Crear enlace" }).click();
  const wa = await page.getByRole("link", { name: "Compartir por WhatsApp" }).getAttribute("href");
  const url = decodeURIComponent(wa!).match(/http:\/\/localhost\S+/)![0];
  await foto("2-ficha");

  const otro = await browser.newContext({ ...info.project.use });
  const p = await otro.newPage();
  await p.goto(url);
  await expect(p.getByRole("heading", { name: "Completa tu registro" })).toBeVisible();
  await p.getByLabel("Fecha de nacimiento").fill("2018-03-04");
  await p.getByLabel("Madre, padre o tutor", { exact: true }).fill("Laura Ruiz");
  await p.getByLabel("Uso lentes").check();
  await p.getByLabel("Leí el aviso").check();
  await p.getByLabel(/^Firma/).fill("Laura Ruiz");
  await p.screenshot({ path: `test-results/capturas/${optica}-3-registro.png`, fullPage: true });
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await p.getByRole("button", { name: "Terminar registro" }).click();
  await expect(p.getByRole("heading", { name: "Tu registro está completo" })).toBeVisible();
  await p.goto("about:blank");
  await p.goto(url);
  await expect(p.getByText("Este enlace venció o ya se usó")).toBeVisible();
  await otro.close();

  // La ficha seguía abierta desde antes: guardar una nota no debe borrar lo que registró el paciente.
  await page.getByLabel("Notas internas").fill("Nota de prueba");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByLabel("Fecha de nacimiento")).toHaveValue("2018-03-04");
  await page.reload();
  await expect(page.getByLabel("Notas internas")).toHaveValue("Nota de prueba");
  await expect(page.getByLabel("Madre, padre o tutor")).toHaveValue("Laura Ruiz");
  await expect(page.getByText("Usa lentes")).toBeVisible();
  await expect(page.getByText("aceptado por Laura Ruiz, madre, padre o tutor")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Personal" }).click();
  await page.getByRole("button", { name: "Agregar persona" }).click();
  await page.getByLabel("Nombre completo").fill("Doctor Prueba");
  await page.getByLabel("Correo").fill(`doc-${optica}@example.com`);
  await page.getByRole("button", { name: "Dar acceso" }).click();
  // La casilla se marca cuando el servidor confirma.
  const total = page.getByRole("region", { name: "Doctor Prueba" }).getByLabel("Acceso total");
  await total.click();
  await expect(total).toBeChecked();
  await foto("4-personal");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("heading", { name: "Entrar al gestor" })).toBeVisible();
  await foto("5-entrar");
});
