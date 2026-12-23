# Decisiones

Una fila por decisión vigente. Si algo cambia, se agrega una fila nueva y se marca la anterior como reemplazada; no se borra.

| Fecha | Decisión | Motivo | Se descartó |
|---|---|---|---|
| 22/12/2026 | Los datos viven en la aplicación, en el dispositivo | Un solo cobro, sin mensualidad, funciona sin internet | Servidor en Cloudflare (fase 1, etiqueta `version-nube`) y AWS (más caro y complejo) |
| 22/12/2026 | La usa una sola persona por óptica | Es el caso de pluslens y de locales pequeños | Roles, permisos y personal |
| 22/12/2026 | Respaldo cifrado en el Google Drive de la persona, con aviso de datos más nuevos al abrir | Pasar datos entre celular y computadora como en WhatsApp | Sincronización por servidor propio |
| 22/12/2026 | Si hubo cambios en dos dispositivos se combinan; pagos y stock solo se agregan | No perder ni duplicar dinero | Reemplazar sin preguntar |
| 22/12/2026 | Exportar e importar a mano siempre disponible | No depender de Google | |
| 22/12/2026 | Web instalable (PWA), un solo código | Celular y computadora sin pagar tiendas | App nativa en tiendas |
| 22/12/2026 | Correo y contraseña locales, con código de recuperación | Sin servidor no se puede restablecer por correo | Código de acceso por correo (queda en `version-nube`) |
| 22/12/2026 | Citas en el Google Calendar de la persona, que invita al paciente por correo | Invitaciones sin servidor ni costo | Resend |
| 22/12/2026 | Registro del paciente por página web y WhatsApp, pegado en la app | Conserva el registro a distancia sin servidor | Enlaces con token en servidor |
| 22/12/2026 | Solo datos de contacto y del examen | Es lo que se necesita | Antecedentes médicos |
| 22/12/2026 | Aviso de privacidad pospuesto | Decisión de la persona. **Necesario antes de usar pacientes reales** | |
| 22/12/2026 | Sin reparto entre socios | No es viable aún | Módulo 50/50 del Excel |
| 22/12/2026 | Marca por óptica: nombre, logo y colores desde el logo | Poder distribuirla | |
| 22/12/2026 | Primero un mes de uso en pluslens, luego una óptica de confianza | Validar antes de vender | Distribuir desde el inicio |
| 22/12/2026 | Arquitectura por módulos (dominio, casos, repositorio, pantallas) | Limpia y SOLID sin capas de más | |
| 22/12/2026 | `fallow` y hooks para código repetido; Claude corrige | Detectar en cuanto aparece | Scripts que reescriben código solos |
| 22/12/2026 | Sin harness por ahora; OpenSpec se prueba en la etapa B con el respaldo | Aún no hay módulos nuevos que especificar | Superpowers y RSC (repiten planeación y agentes) |
| 22/12/2026 | No instalar `find-skills` | Snyk la marca crítica: puede actualizar skills en silencio y reemplazar cambios locales | `--bypass-audit` |
| 22/12/2026 | Agentes: `orchestrator` Opus, `developer` Sonnet, `reviewer` Sonnet | Pedido de la persona; casi todo toca datos o dinero | `developer` en Haiku por defecto |
| 22/12/2026 | Funciona en Android y iPhone | Pedido de la persona. No tiene iPhone: se simula, y se prueba en uno prestado antes de ofrecerla para iPhone | Dar por bueno el iPhone solo con simulación |
| 22/12/2026 | Skill `ponytail` en todo el código, copiada de `../marketing` | Pedido de la persona; evita código de más | |
| 23/12/2026 | SQLite oficial (WASM) en un Worker, una sola pestaña a la vez | Única forma probada de guardar una base completa en el dispositivo sin servidor | Varias pestañas a la vez |
| 23/12/2026 | Cada dispositivo escribe solo sus propios archivos en Drive | Dos subidas a la vez no se pisan | Un archivo compartido |
| 23/12/2026 | Combinar campo por campo, con número de escritura por dispositivo | Un reloj mal puesto no decide nada | Comparar por hora |
| 23/12/2026 | Restaurar o deshacer da identidad nueva al dispositivo | Repetir números haría que los demás ignoraran cambios | Conservar la identidad |
| 23/12/2026 | Los pacientes no se borran por ahora | Reaparecerían al combinar; borrar exige registrar la baja | |
| 23/12/2026 | Skills `frontend-design` (Anthropic) y `web-design-guidelines` (Vercel), copiadas y leídas | Ya aprobadas en el plan; son solo texto | Instalador que se actualiza solo |
| 23/12/2026 | Diseño: Mostrador, con la lista siempre a la vista en computadora y tipografía más cuidada | La persona delegó la elección y pidió algo muy profesional; es el más rápido con un cliente enfrente y sirve igual en celular y computadora | Editorial, Agenda primero, Lista y ficha, Tablero y Cinematográfica como base |

## Por decidir
- Si el precio incluye actualizaciones, o se cobran aparte.
- Nombre y dominio neutrales para vender la app.
