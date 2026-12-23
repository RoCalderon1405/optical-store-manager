# Gestor para ópticas pequeñas

App web instalable que usa una sola persona por óptica. Los datos viven en el dispositivo y se respaldan cifrados en su Google Drive. Interfaz y código en español. Reglas comerciales generales en `../AGENTS.md`.

**El código actual es la fase 1, una versión en la nube que se retira.** No construir encima de `src/server/`.

## Antes de trabajar
1. `docs/ESTADO.md`: dónde vamos y el siguiente paso.
2. `docs/PLAN.md`: solo la sección de lo que se va a hacer.
3. `docs/DECISIONES.md`: antes de proponer un cambio de rumbo. No reabrir decisiones tomadas sin un motivo nuevo.
4. `docs/MAPA.md`, cuando exista: qué archivos corresponden a cada función.

Al terminar, actualizar `ESTADO.md` y, si aplica, `DECISIONES.md` y `MAPA.md`.

## Arquitectura
- `src/modulos/<modulo>/`: `dominio.ts` (reglas puras), `casos.ts` (acciones; reciben lo que necesitan como parámetro), `repositorio.ts` (único que consulta la base) y `pantallas/`.
- `src/nucleo/`: única conexión a la base, migraciones, cifrado, sesión y Google. `src/comun/`: componentes y utilidades.
- Las dependencias van hacia adentro. Un módulo no usa archivos internos de otro.
- Reutilizar antes de crear. Sin interfaces, capas ni dependencias "por si acaso".

## Reglas que no se rompen
- **No perder datos:** copia local antes de importar, actualizar o migrar. Una operación termina completa o no cambia nada.
- **Dinero y stock:** centavos enteros. Pagos y movimientos solo se agregan; se corrigen con otro movimiento. Fechas de negocio en la zona horaria de la óptica.
- **Respaldo:** siempre cifrado. Comparar por historial de versiones, no solo por hora.
- **Privacidad:** sin datos de salud en correos, invitaciones, URL ni registros. Pruebas solo con personas ficticias. Datos reales, respaldos y claves fuera de git.
- **Actualizaciones:** una migración ya publicada no se edita; se prueba desde la versión anterior.

## Requiere autorización de la persona
Publicar, cambiar DNS, gastar, conectar su cuenta de Google, usar datos reales o ampliar el alcance. El repositorio privado `optical-store-manager` ya está autorizado.

## Comprobaciones
- `npm run check`: lint, tipos y pruebas.
- `npm run test:e2e`: flujo completo en Edge, escritorio y celular. Capturas en `test-results/capturas/`.

## Ponytail
Cargar la skill `ponytail` (nivel full) antes de escribir o revisar código: el cambio más pequeño que resuelva todo el encargo. No recorta pruebas, validación, seguridad, accesibilidad ni protección de datos.

## Agentes
`orchestrator` coordina, `developer` implementa y `reviewer` revisa al cerrar cada etapa. Uno a la vez, salvo tareas que no tocan los mismos archivos.
