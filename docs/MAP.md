# Map

Which file corresponds to each thing. Updated when each stage closes.

## Kept and built upon
| Function | Where | Tests |
|---|---|---|
| Open the database and run transactions (`openDatabase`) | `src/core/database/connection.ts` | `prueba/base.spec.ts` |
| SQLite inside the Worker, storage and copies | `src/core/database/worker.ts` | same |
| Tables and migrations | `src/core/database/schema.ts`, `migrations.ts` | same |
| Encryption, password and recovery code | `src/core/encryption/encryption.ts` | `prueba/cifrado.spec.ts` |
| Rules for merging devices | `src/modulos/respaldo/dominio.ts` | `prueba/sincronizacion.spec.ts` |
| Sync, check, import, export, change password | `src/modulos/respaldo/casos.ts` | same |
| Reading and writing the backup; editable fields (`CAMPOS`) | `src/modulos/respaldo/repositorio.ts` | same |
| Colors from the logo | `src/shared/paleta.ts`, `src/app/imagen.ts` | `test/marca.test.ts` |

## Development only, never reaches production
| What | Where | Command |
|---|---|---|
| Page and tests of the technical base (simulated Drive in `ayuda.ts`) | `prueba/` | `npm run test:prueba` |
| Six design proposals; fictional data in `datos.ts`, one pair per design in `d/` | `disenos/` | `npm run disenos`, `npm run test:disenos` |
| Focus hooks: next step on session start, blocked edits | `.claude/hooks/focus.mjs`, `.claude/settings.json` | `npm run test:hooks` |
| Checks on GitHub | `.github/workflows/ci.yml` | |

## Phase 1, removed in stage B
`src/server/`, `migrations/`, `scripts/`, `e2e/fase1.spec.ts` and part of `src/app/`. What is reused: table in `STATUS.md`.
