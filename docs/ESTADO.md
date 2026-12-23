# Estado

Se lee al empezar cada sesión y se actualiza al terminar.

**Última actualización:** 23/12/2026
**Etapa actual:** A terminada; sigue la B (sin empezar). GitHub y WebKit quedan pendientes

## Siguiente paso
1. **Etapa B, primera tarea: diseño definitivo**, con la skill `ponytail` (nivel full). Base: Mostrador (`disenos/d/mostrador.*`), más dos ajustes: en computadora, lista de pacientes siempre a la vista (de Lista y ficha); tipografía y espacios al nivel de Editorial. La persona pide un resultado muy profesional.
   - Rama nueva desde `disenos`. `developer` afina la maqueta y el orquestador la verifica con capturas en ambos tamaños y ambas marcas. Fuente incluida en la app solo si mejora Android y iPhone.
   - La persona lo ve antes de construir las pantallas reales. Después se retiran las otras cinco propuestas.
   - Sigue: acceso, marca y pacientes sobre `src/nucleo/base/`, según `PLAN.md`.
2. Cuando la persona cree el repositorio **privado y vacío** `RoCalderon1405/gestor-optica`: subir `main`, la etiqueta `version-nube` y las ramas; confirmar que es privado; abrir pull request de `ci`, `prueba-tecnica` y `disenos`, en ese orden; integrar solo con el CI en verde. El conector de GitHub no tiene permiso para crearlo (error 403).
3. Trabajo de CI manual con WebKit en macOS. Si no admite el almacenamiento, anotar "sin comprobar".

## Hecho
**Git:** solo en local, sin copia en GitHub. Ramas en cadena: `main`, `ci`, `prueba-tecnica`, `disenos`.

**Prueba técnica superada el 23/12/2026**, en Edge, tamaño computadora y celular: 80 pruebas (`npm run test:prueba`, unos 5 min).
- `src/nucleo/base/`: SQLite permanente, sin internet, migraciones con copia previa.
- `src/nucleo/cifrado/`: respaldo que se abre con contraseña o código.
- `src/modulos/respaldo/`: combina tres dispositivos por historial, con un Drive simulado.

**Seis diseños** en `disenos/`, con datos ficticios y dos marcas: 27 pruebas (`npm run test:disenos`). Al construir el elegido: decidir si se incluye una fuente (Mostrador y Tablero usan fuentes que solo tiene Windows) y retirar las demás propuestas.

**Revisión de cierre (23/12/2026):** sin fallas graves. Corregidos tres hallazgos: falta de espacio tomada por archivo dañado, respaldo cortado que desplazaba al bueno del día, y `.gitignore`.

**CI:** escrito y probado en local; nunca ha corrido en GitHub.

**Fase 1**, versión en la nube, etiqueta `version-nube`: acceso por código, varias ópticas, marca desde el logo, pacientes, personal y registro por enlace. 47 pruebas de API y flujo completo en verde el 22/12/2026.

| Se aprovecha | Se retira al empezar la etapa B |
|---|---|
| `src/shared/paleta.ts`, `src/shared/validacion.ts`, `src/shared/aviso.ts` | `src/server/`, salvo las ideas de tablas en `src/server/db/schema.ts` |
| `src/app/imagen.ts`, `src/app/ui.tsx`, `src/app/usar.ts`, `src/app/estilos.css` | `src/app/api.ts`, `src/app/paginas/Personal.tsx`, `src/app/paginas/Entrar.tsx` |
| `src/app/paginas/Pacientes.tsx`, `Ficha.tsx`, `Configuracion.tsx`, `Registro.tsx` (se adaptan) | `migrations/`, `scripts/crear-optica.ts`, `test/acceso.test.ts`, `test/registro.test.ts` |
| Pruebas de paleta y validación en `test/marca.test.ts` | Better Auth, Hono, D1, Resend |

## Pendientes de la persona
- [ ] Crear en github.com/new el repositorio `gestor-optica`, privado y sin archivos iniciales
- [x] Diseño: delegó la elección el 23/12/2026; Mostrador con ajustes
- [x] Celulares: Android y iPhone
- [ ] Conseguir un iPhone prestado para probar, antes de ofrecer la app para iPhone
- [ ] Crear el proyecto de Google Cloud, con guía, y autorizar la primera publicación (etapa B)
- [ ] Corregir en su Excel la venta de $2,299 con fecha `129.7` y los gastos con "Afecta utilidad" vacío (etapa C)
- [ ] Gastos fijos con monto mensual y comisión de la terminal (etapa D)
- [ ] Aviso de privacidad revisado por un abogado, antes de usar pacientes reales

## Por resolver en la etapa B
- **Antes de deshacer o restaurar:** sincronizar primero y avisar. Se descarta lo que nunca salió del dispositivo, y solo queda una copia "antes de reemplazar", que la siguiente pisa.
- **Contraseña:** exigir longitud mínima; hoy se acepta vacía. Guardar siempre las `claves` que devuelve `sincronizar`. Un conflicto de contraseña necesita su propia pantalla: el valor no es legible.
- **Renovar claves** (antes de vender): cambiar la contraseña no bloquea a quien sepa la anterior y tenga un respaldo viejo; el código de recuperación no se puede cambiar.
- **Respaldos huérfanos:** cada restauración abre una serie de archivos que nadie borra.
- **Migraciones futuras** que modifiquen `paciente`: poner `combinando = 1`, o crearán conflictos falsos. Cada campo editable nuevo va en `CAMPOS` y con su trigger.
- **Respaldo cortado:** si la app se cierra o se cae la red entre subir y verificar, el archivo dañado puede quedar en Drive y la retención preferirlo al bueno de ese día. No afecta los datos actuales. Ver qué deja el Drive real.
- **Producción:** `public/_headers` necesita `script-src 'self' 'wasm-unsafe-eval'`.
- **Tamaño:** exportar y combinar cargan toda la base en memoria; medir en un celular real.

## Por comprobar
- iPhone, Safari y un Android real. Nada de la prueba técnica se ha corrido ahí.
- El navegador no prometió conservar los datos si falta espacio (`persist()` respondió que no). Ver si cambia con la app instalada.
- Si el sistema restaura el perfil del navegador desde una copia, se repetiría la identidad del dispositivo y un cambio podría ignorarse. Sin protección.
- Disco lleno real (solo se simuló al escribir) y apagón a mitad de una operación.
- Diseños: lector de pantalla, zoom al 200% y fuentes en Android y iPhone.
- Una corrida de `npm run check` en un clon limpio tuvo 2 fallas en unos 57 minutos; quizá se suspendió la computadora. No se ha repetido.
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
