import { expect, test, type Page } from "@playwright/test";
import { contrast as contraste } from "../src/shared/palette";
import { MARCAS } from "./comun";
import { PACIENTES, RESUMEN, saldo } from "./datos";

/** Lo que se ve y se puede tocar mide al menos 44 px. */
const chicos = (page: Page) => page.locator("a, button, input, select").evaluateAll((els) => els
  .filter((e) => e.checkVisibility() && !e.classList.contains("saltar"))
  .map((e) => ({ texto: (e.textContent || e.getAttribute("aria-label") || e.tagName).slice(0, 40), ...e.getBoundingClientRect().toJSON() }))
  .filter((r) => r.width < 43.5 || r.height < 43.5)
  .map((r) => `${r.texto}: ${Math.round(r.width)}x${Math.round(r.height)}`));

/** Contraste sencillo: color del texto contra el primer fondo sólido de sus ancestros (ignora degradados). */
async function sinContraste(page: Page) {
  const textos = await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (c: string) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
    const hex = (c: number[]) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    const mezclar = (arriba: number[], abajo: number[]) => [0, 1, 2].map((i) => (arriba[i]! * arriba[3]! + abajo[i]! * (255 - arriba[3]!)) / 255);
    return [...document.querySelectorAll<HTMLElement>("body *")].filter((e) =>
      e.checkVisibility() && !e.closest(".solo-lector, .saltar, option, svg") &&
      (e.matches("input, select") || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
    ).map((e) => {
      const capas: number[][] = [];
      for (let a: HTMLElement | null = e; a; a = a.parentElement) {
        const c = rgba(getComputedStyle(a).backgroundColor);
        if (c[3]) capas.push(c);
        if (c[3] === 255) break;
      }
      const fondo = capas.reduceRight((abajo, capa) => mezclar(capa, abajo), [255, 255, 255]);
      const s = getComputedStyle(e);
      const px = parseFloat(s.fontSize);
      return { texto: (e.textContent || e.tagName).trim().slice(0, 40), color: hex(mezclar(rgba(s.color), fondo)), fondo: hex(fondo), minimo: px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5 };
    });
  });
  return textos.filter((t) => contraste(t.color, t.fondo) < t.minimo).map((t) => `${t.texto}: ${t.color} sobre ${t.fondo} = ${contraste(t.color, t.fondo).toFixed(2)}`);
}

const desborde = (page: Page) => page.evaluate(() => {
  const ancho = document.documentElement.clientWidth;
  // También dentro de columnas con desplazamiento propio.
  const cajas = [...document.querySelectorAll<HTMLElement>("body, body *")].filter((e) =>
    !e.closest(".solo-lector, select") && ["auto", "scroll"].includes(getComputedStyle(e).overflowY) && e.scrollWidth > e.clientWidth + 1);
  return document.documentElement.scrollWidth > ancho || cajas.length > 0;
});

let fallas: string[];
test.beforeEach(({ page }) => {
  fallas = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") fallas.push(m.text()); });
  page.on("pageerror", (e) => fallas.push(e.message));
  page.on("request", (r) => { if (!/^(http:\/\/localhost:5197|data:)/.test(r.url())) fallas.push("Petición externa: " + r.url()); });
});
test.afterEach(() => expect(fallas).toEqual([]));

async function revisar(page: Page, anchos: number[]) {
  const original = page.viewportSize()!;
  for (const width of anchos) {
    await page.setViewportSize({ width, height: original.height });
    expect(await desborde(page), `desplazamiento horizontal a ${width}`).toBe(false);
    expect(await chicos(page), `objetivos táctiles a ${width}`).toEqual([]);
  }
  await page.setViewportSize(original);
  expect(await sinContraste(page), "contraste").toEqual([]);
}

test("la raíz y el enlace ya compartido abren Mostrador", async ({ page }) => {
  for (const ruta of ["/", "/?d=mostrador"]) {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Quién está enfrente?");
  }
});

for (const tema of ["light", "dark"] as const) for (const m of MARCAS) {
  const oscuro = tema === "dark" ? "-oscuro" : "";
  test(`mostrador con ${m.id}${oscuro}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: tema });
    const proyecto = test.info().project.name;
    const anchos = proyecto === "celular" ? [360, 390] : [768, 1440];
    const foto = async (pantalla: string) => {
      await page.evaluate(() => window.scrollTo(0, 0));
      // Las barras fijas quedan donde se ven en la pantalla, no a media captura.
      const alto = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll("main, .lista")].map((e) => e.scrollHeight + 57)));
      const v = page.viewportSize()!;
      const base = `test-results/disenos/mostrador-${m.id}-${proyecto}-${pantalla}${oscuro}`;
      await page.screenshot({ path: `${base}-vista.png` });
      await page.setViewportSize({ width: v.width, height: Math.max(v.height, alto) });
      await page.screenshot({ path: `${base}.png`, fullPage: true });
      await page.setViewportSize(v);
    };
    const secciones = page.getByRole("navigation", { name: "Secciones" });

    await page.goto(`/?d=mostrador&m=${m.id}&p=tablero`);
    await expect(page.locator(".logo").first()).toHaveAttribute("alt", m.nombre);
    await expect(page.locator("#contenido")).toContainText(/\$[\d,]+/);
    await revisar(page, anchos);
    await foto("tablero");

    // La barra del navegador sigue al encabezado.
    await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
    const encabezado = await page.locator("header").evaluate((e) => getComputedStyle(e).backgroundColor);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", encabezado);

    // Acción activa.
    const cobrar = page.getByRole("button", { name: /^Cobrar abono/ });
    await cobrar.click();
    await page.mouse.move(0, 0);
    await revisar(page, anchos);
    await foto("filtro");
    await cobrar.click();

    await secciones.getByRole("link", { name: "Pacientes" }).click();
    const filas = page.locator("[data-paciente]");
    await expect(filas).toHaveCount(PACIENTES.length);
    await revisar(page, anchos);
    await foto("pacientes");

    await page.getByRole("button", { name: /^Nuevo paciente/ }).first().click();
    await expect(page.getByRole("status")).toContainText("no se guarda");

    const busca = page.getByRole("searchbox");
    await busca.fill("zzz");
    await expect(filas).toHaveCount(0);
    await expect(page.locator("#contenido")).toContainText("zzz");
    await revisar(page, anchos);
    await busca.fill("555 0159");
    await expect(filas).toHaveCount(1);
    await busca.fill("guadalupe de los angeles");
    await expect(filas).toHaveCount(1);
    await expect(filas).toHaveAttribute("data-paciente", "p4");

    // Con teclado: el enlace recibe el foco y se abre con Enter.
    await filas.getByRole("link").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-nombre]")).toHaveText(PACIENTES[3]!.nombre);
    await expect(page).toHaveURL(/p=ficha&id=p4$/);
    await revisar(page, anchos);
    await foto("ficha");

    // Menor con tutor, sin correo, sin examen y saldo vencido.
    for (const [id, texto] of [["p3", "Laura Mora Díaz"], ["p5", "Sin correo"], ["p12", "Ximena"], ["p1", "encido"]] as const) {
      await page.goto(`/?d=mostrador&m=${m.id}&p=ficha&id=${id}`);
      await expect(page.locator("#contenido main")).toContainText(texto);
      await revisar(page, anchos);
    }
  });
}

test("mostrador: en computadora la lista no se va y conserva búsqueda, filtro y posición", async ({ page }) => {
  test.skip(test.info().project.name !== "computadora");
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/?d=mostrador&m=pluslens&p=tablero");
  const filas = page.locator("[data-paciente]");
  const busca = page.getByRole("searchbox");
  await expect(busca).toHaveCount(1);
  await expect(filas).toHaveCount(PACIENTES.length);

  await page.getByRole("button", { name: /^Cobrar abono/ }).click();
  await busca.fill("a");
  const cuantas = await filas.count();
  const lista = page.locator(".d-mostrador .resultados");
  await lista.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const posicion = await lista.evaluate((e) => e.scrollTop);
  expect(posicion).toBeGreaterThan(0);

  const ultima = filas.last().getByRole("link");
  await ultima.click();
  await expect(page.locator("[data-nombre]")).toBeVisible();
  await expect(busca).toHaveValue("a");
  await expect(filas).toHaveCount(cuantas);
  await expect(ultima).toBeVisible();
  await expect(ultima).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-paciente] [aria-current]")).toHaveCount(1);
  expect(await lista.evaluate((e) => e.scrollTop)).toBe(posicion);

  await page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Pacientes" }).click();
  await expect(busca).toHaveValue("a");
  await expect(filas).toHaveCount(cuantas);
});

test("mostrador: en celular la búsqueda se conserva al volver de la ficha", async ({ page }) => {
  test.skip(test.info().project.name !== "celular");
  await page.goto("/?d=mostrador&m=pluslens&p=tablero");
  const filas = page.locator("[data-paciente]");
  const busca = page.getByRole("searchbox");
  await busca.fill("555 0159");
  await filas.getByRole("link").click();
  await expect(page.locator("[data-nombre]")).toBeVisible();
  await expect(busca).toHaveCount(0);

  await page.getByRole("link", { name: /Volver/ }).click();
  await expect(busca).toHaveValue("555 0159");
  await expect(filas).toHaveCount(1);

  await filas.getByRole("link").click();
  await page.goBack();
  await expect(busca).toHaveValue("555 0159");
  await expect(filas).toHaveCount(1);
});

test("mostrador: un adeudo vencido en parte muestra el total y cuánto está vencido", async ({ page }) => {
  // Nadie en datos.ts debe una parte vencida y otra no: se le agrega a p1 una orden vigente solo en esta prueba.
  await page.route(/\/datos\.ts/, async (route) => {
    const response = await route.fetch();
    const extra = `\nPACIENTES[0].ordenes.push({ folio: "A-999", fecha: "2026-12-20", detalle: "Micas de repuesto", estado: "Solicitado", total: 50000, costo: 20000, entrega: "2026-12-30", vence: "2027-01-20" });`;
    await route.fulfill({ response, body: (await response.text()) + extra });
  });
  const anchos = test.info().project.name === "celular" ? [360, 390] : [980, 1440];

  await page.goto("/?d=mostrador&m=pluslens&p=pacientes");
  const fila = page.locator('[data-paciente="p1"] .importe');
  await expect(fila.locator("b")).toHaveText("$1,700");
  await expect(fila.locator("span")).toHaveText("Vencido $1,200");
  await expect(fila).toHaveClass(/alerta/);
  await expect(page.locator('[data-paciente="p7"] .importe span')).toHaveText("Vencido");
  await revisar(page, anchos);

  await page.goto("/?d=mostrador&m=pluslens&p=ficha&id=p1");
  const saldoFicha = page.locator(".saldo");
  await expect(saldoFicha.locator("b")).toHaveText("$1,700");
  await expect(saldoFicha.locator("span")).toHaveText(["Saldo", "Vencido $1,200"]);
  await expect(saldoFicha).toHaveClass(/alerta/);
  await revisar(page, anchos);

  await page.goto("/?d=mostrador&m=pluslens&p=ficha&id=p7");
  await expect(saldoFicha.locator("span")).toHaveText(["Saldo vencido"]);
});

test("mostrador: la pestaña Mostrador empieza de cero para el siguiente cliente", async ({ page }) => {
  await page.goto("/?d=mostrador&m=pluslens&p=tablero");
  const busca = page.getByRole("searchbox");
  const pestana = page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Mostrador" });
  const cobrar = page.getByRole("button", { name: /^Cobrar abono/ });
  await cobrar.click();
  await busca.fill("maria");
  await page.locator('[data-paciente="p1"]').getByRole("link").click();
  await expect(page.locator("[data-nombre]")).toBeVisible();

  // Abrir en otra pestaña no borra lo de esta.
  const otra = page.context().waitForEvent("page");
  await pestana.click({ modifiers: ["Control"] });
  await (await otra).close();
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Pacientes" }).click();
  await expect(busca).toHaveValue("maria");

  await pestana.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Quién está enfrente?");
  await expect(busca).toHaveValue("");
  await expect(page.locator('button[aria-pressed="true"]')).toHaveCount(0);
});

test("mostrador: el tema automático sigue al dispositivo, también mientras está abierto", async ({ page }) => {
  const html = page.locator("html");
  const fondo = () => page.locator(".d-mostrador").evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.getByRole("combobox", { name: "Tema" })).toHaveValue("auto");
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect(await fondo()).toBe("rgb(18, 21, 26)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await fondo()).toBe("rgb(255, 255, 255)");
});

test("mostrador: el tema elegido gana al del dispositivo y se recuerda", async ({ page }) => {
  const html = page.locator("html");
  const tema = page.getByRole("combobox", { name: "Tema" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await tema.selectOption("dark");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(tema).toHaveValue("dark");
  await expect(html).toHaveAttribute("data-theme", "dark");

  await tema.selectOption("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(tema).toHaveValue("light");
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("mostrador: el tema funciona aunque el almacenamiento esté bloqueado", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new DOMException("bloqueado", "SecurityError"); } }));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("combobox", { name: "Tema" }).selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("las cifras cuadran con las fichas", () => {
  test.skip(test.info().project.name !== "computadora");
  const abonos = PACIENTES.flatMap((p) => p.abonos);
  expect(RESUMEN.porCobrar).toBe(PACIENTES.reduce((n, p) => n + saldo(p), 0));
  expect(RESUMEN.hoy).toBe(40000);
  expect(RESUMEN.semana).toBe(abonos.filter((a) => a.fecha >= "2026-12-21").reduce((n, a) => n + a.monto, 0));
  expect(RESUMEN.vencidos.map((p) => p.id)).toEqual(["p10", "p1", "p7"]);
  for (const p of PACIENTES) for (const o of p.ordenes) {
    const pagos = p.abonos.filter((a) => a.folio === o.folio).reduce((n, a) => n + a.monto, 0);
    expect(pagos, o.folio).toBeLessThanOrEqual(o.total);
  }
  for (const p of PACIENTES) for (const a of p.abonos) expect(p.ordenes.some((o) => o.folio === a.folio)).toBe(true);
});
