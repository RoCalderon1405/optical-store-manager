# Status

Read at the start of every session and updated at the end.

**Last updated:** 2026-12-23
**Current stage:** B in progress: design approved; building the real screens. Pull requests and WebKit are still pending

## Next step
1. **Stage B, real screens:** the owner approved Mostrador on 2026-12-23, asked for a dark theme (done in the mockup) and for a component library (Base UI, see `DECISIONS.md`). In this order, each one tested:
   - Done: common components in `src/common/` on Base UI, with the Mostrador look and both themes, tried in the mockup (branch `common-components`).
   - Access, brand and patients on top of `src/core/database/`, following `PLAN.md`. The theme selector goes in Configuración.
   - Mockup for reference: `npm run disenos`, then http://localhost:5196/
2. **Pull requests:** `optical-store-manager` is connected, private, with `main`, the `version-nube` tag and all branches pushed. The GitHub connector gets 404 on it: the owner must give the Claude app access to the repository. Then open pull requests for `ci`, `prueba-tecnica`, `disenos`, `focus`, `english`, `final-design` and `common-components`, in that order, each based on the previous one; merge only with green CI.
3. Manual CI job with WebKit on macOS. If it does not support the storage, record it as "not verified".

## Later ideas
Ideas that come up along the way are written here, not built.

## Done
**Git:** pushed to GitHub on 2026-12-23. Chained branches: `main`, `ci`, `prueba-tecnica`, `disenos`, `focus`, `english`, `final-design`, `common-components`.

**Technical proof passed on 2026-12-23**, in Edge, desktop and phone sizes: 80 tests (`npm run test:browser`, about 5 min).
- `src/core/database/`: persistent SQLite, offline, migrations with a prior copy.
- `src/core/encryption/`: backup that opens with a password or a code.
- `src/modules/backup/`: merges three devices by history, with a simulated Drive.

**Final design** in `disenos/`: Mostrador, approved, light and dark, with fictional data and two brands: 29 tests (`npm run test:disenos`). The other five proposals were removed; they remain in the `disenos` branch.

**Closing review (2026-12-23):** no serious failures. Three findings fixed: lack of space mistaken for a damaged file, a truncated backup displacing the good one of the day, and `.gitignore`.

**CI:** written and tested locally; it has never run on GitHub.

**Phase 1**, cloud version, tag `version-nube`: code-based access, several stores, brand from the logo, patients, staff and registration by link. 47 API tests and the full flow were green on 2026-12-22.

| Reused | Removed when stage B starts |
|---|---|
| `src/shared/palette.ts`, `src/shared/validation.ts`, `src/shared/privacy-notice.ts` | `src/server/` and `src/shared/validacion.ts` (old names it imports), except the table ideas in `src/server/db/schema.ts` |
| `src/app/image.ts`, `src/app/ui.tsx`, `src/app/hooks.ts`, `src/app/estilos.css` | `src/app/api.ts`, `src/app/paginas/Personal.tsx`, `src/app/paginas/Entrar.tsx` |
| `src/app/paginas/Pacientes.tsx`, `Ficha.tsx`, `Configuracion.tsx`, `Registro.tsx` (to be adapted) | `migrations/`, `scripts/crear-optica.ts`, `test/acceso.test.ts`, `test/registro.test.ts` |
| Palette and validation tests in `test/brand.test.ts` | Better Auth, Hono, D1, Resend |

## Pending from the owner
- [x] Create the repository: `optical-store-manager`
- [x] Design: delegated the choice on 2026-12-23; Mostrador with adjustments
- [x] Phones: Android and iPhone
- [x] Approve the final design (2026-12-23)
- [ ] Give the Claude GitHub app access to `optical-store-manager`
- [ ] Borrow an iPhone for testing, before offering the app for iPhone
- [ ] Create the Google Cloud project, with guidance, and authorize the first release (stage B)
- [ ] Fix in their Excel the $2,299 sale dated `129.7` and the expenses with an empty "Afecta utilidad" (stage C)
- [ ] Fixed expenses with monthly amounts, and the card terminal fee (stage D)
- [ ] Privacy notice reviewed by a lawyer, before using real patients

## To solve in stage B
- **Before undoing or restoring:** sync first and warn. Anything that never left the device is discarded, and only one "before replacing" copy remains, which the next one overwrites.
- **Password:** require a minimum length; an empty one is accepted today. Always store the `keys` returned by `sync`. A password conflict needs its own screen: the value is not readable.
- **Renewing keys** (before selling): changing the password does not lock out someone who knows the old one and has an old backup; the recovery code cannot be changed.
- **Orphan backups:** each restore starts a series of files that nobody deletes.
- **Future migrations** that modify `patient`: set `merging = 1`, or they will create false conflicts. Every new editable field goes in `FIELDS` with its trigger.
- **Truncated backup:** if the app closes or the network drops between uploading and verifying, the damaged file may stay in Drive and retention may prefer it over that day's good one. Current data is not affected. Check what the real Drive leaves behind.
- **Production:** `public/_headers` needs `script-src 'self' 'wasm-unsafe-eval'`. It blocks inline scripts, so the theme script of the mockup must become a separate file loaded before the first paint.
- **Dialogs with typed data:** Escape discards it, and Android's back button probably changes page instead of closing. Solve both when a form really saves.
- **zod** probes `eval` once and logs a CSP violation; try `z.config({ jitless: true })` at the app entry.
- **Base UI weight:** about 80 kB gzip in the mockup. Load screens on demand if startup is slow on a real phone.
- **Checkbox** in `src/common/` has not been rendered yet; test it with its first use.
- **Size:** exporting and merging load the whole database in memory; measure on a real phone.

## To verify
- iPhone, Safari and a real Android. Nothing from the technical proof has run there.
- The browser did not promise to keep the data if space runs low (`persist()` answered no). See whether it changes with the installed app.
- If the system restores the browser profile from a copy, the device identity would be repeated and a change could be ignored. No protection.
- A real full disk (only simulated on write) and a power cut in the middle of an operation.
- Dark theme: flash on load and browser bar color on real devices.
- Designs: screen reader, 200% zoom, and fonts on Android and iPhone.
- One run of `npm run check` in a clean clone had 2 failures in about 57 minutes; the computer may have been suspended. It has not been repeated.
- Connecting Google from the installed app on iPhone may fail; test on a real device before promising it.
- How long the Google permission lasts and whether it renews without a tap. The documentation says it is requested from a button.
- Whether creating Calendar events requires verifying the app in order to sell it.
- Whether `fallow` works on Windows.

## Learned
- Playwright uses Edge, already installed (`channel: "msedge"`), to avoid downloading browsers.
- End-to-end tests take about 30 s and API tests about 15 s; they run in parallel.
- An open form must not send fields that did not change: that is how newly registered data was being erased.
- The `npm audit` alerts come from `drizzle-kit`, used only in development. Do not run `npm audit fix --force`: it installs a very old version.
- Reference Excel: `Control_Integral_Optica_AGS.xlsx`, in the owner's Drive. Read only. It has customer names: do not copy them to the repository.
