# Estado

Se lee al empezar cada sesión y se actualiza al terminar.

**Última actualización:** 22/12/2026
**Etapa actual:** A, en curso

## Siguiente paso
En este orden:
1. Revisar que no haya secretos ni datos reales, hacer el primer commit con la fase 1 tal como está y ponerle la etiqueta `version-nube`.
2. Commit con `docs/`, `AGENTS.md` y los agentes.
3. Crear el repositorio **privado** `gestor-optica` en la cuenta de GitHub de la persona (la misma de `../marketing` y `../pluslens-web`) y subir. La persona lo pidió. `gh` no está instalado: usar el conector de GitHub y `git push`.
4. CI en una rama con pull request.
5. Prueba técnica: SQLite que persista en el dispositivo, cifrado, y sincronización con un Drive simulado. **Si falla algo importante, detenerse y explicarlo.**
6. Seis propuestas de diseño, para que la persona elija una. Ahí termina la etapa A.
7. `docs/MAPA.md` y corregir dos textos que aún describen la versión en la nube: la nota del 22/12 en `../marketing/docs/bitacora.md` (sin commit) y la fila de `Pluslens/gestor` en `../../PROJECTS.md`.

## Hecho
Fase 1, versión en la nube, solo en local y **sin commits**: acceso por código, varias ópticas, marca desde el logo, pacientes, personal y registro por enlace. 47 pruebas de API y flujo completo en verde el 22/12/2026.

| Se aprovecha | Se retira al empezar la etapa B |
|---|---|
| `src/shared/paleta.ts`, `src/shared/validacion.ts`, `src/shared/aviso.ts` | `src/server/`, salvo las ideas de tablas en `src/server/db/schema.ts` |
| `src/app/imagen.ts`, `src/app/ui.tsx`, `src/app/usar.ts`, `src/app/estilos.css` | `src/app/api.ts`, `src/app/paginas/Personal.tsx`, `src/app/paginas/Entrar.tsx` |
| `src/app/paginas/Pacientes.tsx`, `Ficha.tsx`, `Configuracion.tsx`, `Registro.tsx` (se adaptan) | `migrations/`, `scripts/crear-optica.ts`, `test/acceso.test.ts`, `test/registro.test.ts` |
| Pruebas de paleta y validación en `test/marca.test.ts` | Better Auth, Hono, D1, Resend |

## Pendientes de la persona
- [ ] Elegir diseño (fin de la etapa A)
- [x] Celulares: Android y iPhone
- [ ] Conseguir un iPhone prestado para probar, antes de ofrecer la app para iPhone
- [ ] Crear el proyecto de Google Cloud, con guía, y autorizar la primera publicación (etapa B)
- [ ] Corregir en su Excel la venta de $2,299 con fecha `129.7` y los gastos con "Afecta utilidad" vacío (etapa C)
- [ ] Gastos fijos con monto mensual y comisión de la terminal (etapa D)
- [ ] Aviso de privacidad revisado por un abogado, antes de usar pacientes reales

## Por comprobar
- Conectar Google desde la app instalada en iPhone puede fallar; probar en un equipo real antes de prometerlo.
- Cuánto dura el permiso de Google y si se renueva sin un toque. La documentación indica que se pide desde un botón.
- Si crear eventos de Calendar exige verificar la app para venderla.
- Si `fallow` funciona en Windows.

## Aprendido
- Playwright usa Edge, ya instalado (`channel: "msedge"`), para no descargar navegadores.
- Las pruebas de extremo a extremo tardan unos 30 s y las de API unos 15 s; corren en paralelo.
- Un formulario abierto no debe mandar campos que no cambiaron: así se borraban datos recién registrados.
- Las alertas de `npm audit` vienen de `drizzle-kit`, que solo se usa al desarrollar. No aplicar `npm audit fix --force`: instala una versión muy vieja.
- Excel de referencia: `Control_Integral_Optica_AGS.xlsx`, en el Drive de la persona. Solo lectura. Tiene nombres de clientes: no copiarlos al repositorio.
