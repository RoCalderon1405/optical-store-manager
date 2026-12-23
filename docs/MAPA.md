# Mapa

Qué archivo corresponde a cada cosa. Se actualiza al cerrar cada etapa.

## Se conserva y se construye encima
| Función | Dónde | Pruebas |
|---|---|---|
| Abrir la base y hacer transacciones (`abrirBase`) | `src/nucleo/base/conexion.ts` | `prueba/base.spec.ts` |
| SQLite dentro del Worker, almacenamiento y copias | `src/nucleo/base/trabajador.ts` | igual |
| Tablas y migraciones | `src/nucleo/base/esquema.ts`, `migraciones.ts` | igual |
| Cifrado, contraseña y código de recuperación | `src/nucleo/cifrado/cifrado.ts` | `prueba/cifrado.spec.ts` |
| Reglas para combinar dispositivos | `src/modulos/respaldo/dominio.ts` | `prueba/sincronizacion.spec.ts` |
| Sincronizar, revisar, importar, exportar, cambiar contraseña | `src/modulos/respaldo/casos.ts` | igual |
| Lectura y escritura del respaldo; campos editables (`CAMPOS`) | `src/modulos/respaldo/repositorio.ts` | igual |
| Colores desde el logo | `src/shared/paleta.ts`, `src/app/imagen.ts` | `test/marca.test.ts` |

## Solo para desarrollo, no llega a producción
| Qué | Dónde | Comando |
|---|---|---|
| Página y pruebas de la base técnica (Drive simulado en `ayuda.ts`) | `prueba/` | `npm run test:prueba` |
| Seis propuestas de diseño; datos ficticios en `datos.ts`, una pareja por diseño en `d/` | `disenos/` | `npm run disenos`, `npm run test:disenos` |
| Comprobaciones en GitHub | `.github/workflows/ci.yml` | |

## Fase 1, se retira en la etapa B
`src/server/`, `migrations/`, `scripts/`, `e2e/fase1.spec.ts` y parte de `src/app/`. Qué se aprovecha: tabla en `ESTADO.md`.
