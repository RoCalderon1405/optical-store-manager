# Plan: gestor para ópticas pequeñas

Aprobado el 22/12/2026. "Tú" es la persona dueña del proyecto. El avance está en `ESTADO.md`.

## Contexto
Decisiones tuyas: lo usa **una sola persona**, los datos viven **en la aplicación**, el respaldo va a **su Google Drive** como en WhatsApp, y se vende con **un solo cobro** a locales pequeños. Debe llevar inventario, ventas, abonos, un tablero de control y un calendario que invite al paciente por correo.

Reemplaza los planes anteriores. Se quitan roles, personal y el servidor de la fase 1.

## Cómo funciona
**App.** Una web instalable en Android, iPhone y computadora, con un solo código. Trabaja sin internet; solo lo necesita para instalarse, actualizarse, respaldar e invitar. Se publica como archivos estáticos en Cloudflare, gratis.

**Datos.** Base SQLite en el dispositivo, con almacenamiento permanente. En iPhone exige instalarse antes de capturar, porque ahí el navegador y la app instalada guardan datos por separado.

**Acceso.** Un correo y una contraseña, guardados en el dispositivo. Al inicio se entrega un código de recuperación, porque sin servidor no hay forma de restablecer por correo. El código de acceso por correo queda solo en la versión archivada.

### Respaldo en Google Drive
1. Conectas tu cuenta de Google una vez. La app solo puede ver los archivos que ella misma crea.
2. Tras cada cambio sube un archivo **cifrado** a una carpeta visible, "Gestor óptica". Conserva los últimos 7 días.
3. Al abrir en el otro dispositivo, compara versiones: *"Hay datos más nuevos del celular, de hoy a las 6:40 p. m. ¿Actualizar?"*

| Situación | Qué hace |
|---|---|
| Drive es más nuevo y aquí no hubo cambios | Ofrece actualizar |
| Aquí es más nuevo | Sube el respaldo |
| Hubo cambios en ambos | Avisa y **combina**; si el mismo dato cambió en los dos, muestra ambos para elegir |

- Antes de actualizar guarda una copia local para deshacer.
- La comparación usa el historial de versiones, no solo la hora, porque los relojes pueden fallar.
- Pagos y movimientos de stock solo se agregan, nunca se editan; combinar no altera el dinero.
- También se puede exportar e importar el archivo a mano, sin Google.
- El archivo se abre con tu contraseña o con el código de recuperación. **Si pierdes los dos, el respaldo no se puede abrir.**

**Límite de Google:** sin servidor, el permiso dura poco y renovarlo pide un toque tuyo. Por eso, al abrir puede aparecer un botón **"Buscar cambios"** en vez de hacerlo solo. Si han pasado 3 días sin respaldo, la app lo avisa en grande.

### Calendario e invitaciones
- Agenda por día y semana, sin empalmes, dentro de la app y sin internet.
- Al guardar una cita con correo, se crea el evento en **tu Google Calendar** y Google manda la invitación al paciente. Mover o cancelar la cita le avisa.
- Si no tiene correo, se comparte por WhatsApp. Sin internet, la invitación queda en espera y se envía después.
- La invitación dice solo óptica, fecha, hora y dirección; nada de salud.
- **Para vender la app:** crear eventos puede requerir que Google verifique la aplicación. Sin verificar, muestra una advertencia y admite hasta 100 usuarios. Para pluslens no estorba; el trámite se hace antes de distribuir. Mientras, hay alternativa sin permisos: abrir Google Calendar con la cita ya llena.

## Funciones
**Pacientes:** nombre, teléfono, correo, fecha de nacimiento y tutor si es menor. Registro a distancia: compartes un enlace, el paciente llena una página, te lo manda por WhatsApp y lo pegas en la app.

**Examen** (varios por paciente): fecha, agudeza visual, esfera, cilindro, eje y adición por ojo, distancia pupilar y observaciones.

**Inventario:** altas, resurtidos, mermas, ajustes y alerta de mínimo. Se importa tu Excel con un reporte previo de filas dudosas; el original no se toca.

**Ventas y órdenes:** armazón del inventario, propio o solo micas; mica, tratamientos, laboratorio, costo y notas. Estados: Solicitado, En proceso, Listo, Entregado, Cancelado. Nota de venta y orden de laboratorio en PDF. Devoluciones y garantías.

**Abonos:** cualquier número de pagos, saldo, plazos con fechas y lista de vencidos. Comisión por método de pago.

**Gastos y cortes:** variables y fijos repartidos por día; corte semanal (lunes a domingo) y mensual, con **efectivo** y **resultado** por separado, y arqueo de caja.

**Tablero** (pantalla inicial): citas de hoy, trabajos por entregar, cobrado hoy y en la semana, saldos por cobrar y vencidos, resultado del mes, stock bajo y estado del respaldo.

**Marca:** nombre, logo y colores desde el logo. El icono instalado será el mismo para todas las ópticas.

**Pospuesto:** el aviso de privacidad, pendiente antes de usar pacientes reales porque la graduación es dato de salud.

## Stack y arquitectura
React 19, Vite, Tailwind 4, SQLite WASM con Drizzle, cifrado nativo del navegador, API de Google Drive y Calendar, Vitest y Playwright.

```
src/modulos/<modulo>/   acceso, optica, pacientes, examenes, inventario, ventas,
                        gastos, cortes, citas, tablero, respaldo
  dominio.ts        reglas puras
  casos.ts          qué hace la app; recibe lo que necesita como parámetro
  repositorio.ts    único lugar del módulo que consulta la base
  pantallas/
src/nucleo/         conexión única, migraciones, cifrado, sesión, Google
src/comun/          componentes y utilidades
src/registro/       página del paciente, sin acceso a la base
```
Dependencias hacia adentro; un módulo no usa archivos internos de otro; sin interfaces "por si acaso". Dinero en centavos enteros e identificadores UUID.

**Se aprovecha de la fase 1:** `src/shared/paleta.ts`, `src/shared/validacion.ts`, `src/app/imagen.ts`, `src/app/ui.tsx`, pantallas de pacientes y configuración, y las tablas útiles. **Se retira:** `src/server/`, Better Auth, Hono, D1 y Resend; quedan en git con la etiqueta `version-nube`.

## Calidad, memoria y agentes
- **Código repetido:** `fallow` detecta duplicados, código muerto y saltos entre capas (si falla en Windows: `jscpd` y `dependency-cruiser`). Corre cuando Claude termina con cambios en `src/`, antes de `git push` y en cada pull request. Claude corrige lo que detecte.
- **Memoria:** `docs/MAPA.md` (función → archivos, tablas y pruebas) y `docs/DECISIONES.md`, con una revisión automática que falla si el mapa se desactualiza. OpenSpec se prueba en la etapa B con el respaldo en Drive.
- **Agentes:** `orchestrator` coordina, `developer` implementa y `reviewer` revisa al cerrar cada etapa.
- **Repositorio privado** `optical-store-manager`, ramas con pull request y **CI** (lint, tipos, arquitectura, pruebas, compilación y flujo completo). **CD** con botón manual, desde la primera publicación.

## Etapas
Cada una termina con algo que puedes probar.

| Etapa | Contenido |
|---|---|
| **A. Base** | Guardar la fase 1, repositorio y CI. **Prueba técnica** de base local, cifrado y sincronización, con un Drive simulado. **6 propuestas de diseño** para elegir |
| **B. Pacientes y respaldo** | Arquitectura, hooks y mapa; acceso, marca, pacientes, exámenes, registro por WhatsApp; respaldo en Drive y archivo manual |
| **C. Inventario y ventas** | Importar Excel, stock, órdenes, abonos, PDF, garantías |
| **D. Dinero y tablero** | Gastos, cortes, arqueo y tablero |
| **E. Calendario** | Agenda e invitaciones |
| **F. Uso real** | Un mes en pluslens; luego una óptica de confianza |
| **G. Venta** (se autoriza aparte) | Código de activación, verificación de Google, nombre y dominio neutrales |

Si la prueba técnica de la etapa A falla en algo importante, me detengo y te lo explico antes de seguir.

**Propuestas de diseño:** Editorial, Mostrador, Agenda primero, Lista y ficha, Tablero y Cinematográfica. Cada una con tablero, pacientes y ficha, en celular y computadora, con el logo de pluslens y otro ficticio. Skills por instalar: `frontend-design` y `web-design-guidelines`; ambas pasan las auditorías.

## Lo que necesitaré de ti
- Elegir un diseño al final de la etapa A.
- Para la B: crear un proyecto gratis en Google Cloud con tu cuenta (te guío) y autorizar la primera publicación. Google necesita una dirección real para probar en tus dispositivos.
- Para la C y D: datos corregidos del Excel, gastos fijos y comisión de la terminal.

## Verificación
- **Datos:** persisten al cerrar, sin internet y tras actualizar desde una versión anterior.
- **Respaldo:** dos dispositivos simulados en cada caso de la tabla; subida interrumpida, reloj adelantado, contraseña incorrecta, archivo dañado o de otra óptica. Nunca se pierde un pago ni se duplica.
- **Dinero:** semanas entre dos meses, abonos, comisiones, reembolsos, garantías y fijos sin duplicar. Comparar noviembre con el Excel y explicar cada diferencia.
- **Tablero:** cada cifra coincide con su corte o lista.
- **Citas:** crear, mover y cancelar; sin correo; sin internet; sin duplicar invitaciones.
- **Hooks:** un duplicado, una segunda conexión y un módulo fuera del mapa, puestos a propósito, deben detectarse.
- **Reales, con tu cuenta:** Drive y Calendar en un Android, un iPhone si lo usas y una computadora. En iPhone, conectar Google desde una app instalada puede dar problemas; se prueba antes de prometerlo.
- **Flujo completo** en escritorio y celular, con contraste AA y uso con teclado.
