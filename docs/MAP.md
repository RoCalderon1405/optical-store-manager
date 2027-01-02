# Map

Which file corresponds to each thing. Updated when each stage closes.

## Kept and built upon
| Function | Where | Tests |
|---|---|---|
| App entry: opens the database, loading and error states | `src/app/main.tsx`, `src/app/app.css` | `e2e/app.spec.ts` |
| Access: create, open from a backup (`Restore`), unlock, recover (`AccessGate` holds the open keys) | `src/modules/access/` | `test/access.test.ts`, `browser-tests/access.spec.ts`, `e2e/access.spec.ts` |
| Header, moving between screens (unsaved changes warning); the brand goes to Inicio | `src/app/Shell.tsx` | `e2e/store.spec.ts`, `e2e/dashboard.spec.ts` |
| "Inicio" (empty address): appointments of today, invitations left to send or review, jobs to deliver, cash, low stock and last backup, read in one transaction; each figure comes from the function of its list, agenda or closing | `src/modules/dashboard/` | `test/dashboard.test.ts`, `browser-tests/dashboard.spec.ts`, `e2e/dashboard.spec.ts`, `e2e/invitations.spec.ts` |
| Addresses of the pages (`parseRoute`) | `src/app/routes.ts` | `test/routes.test.ts` |
| Backup notices under the header | `src/app/BackupNotices.tsx` | `e2e/drive.spec.ts` |
| Store name, WhatsApp, address, time zone, logo and colors; Configuración | `src/modules/store/` | `test/store.test.ts`, `browser-tests/sync.spec.ts`, `e2e/store.spec.ts` |
| Patients: validation, age, search, creating and editing | `src/modules/patients/` | `test/patients.test.ts`, `browser-tests/patients.spec.ts`, `browser-tests/sync.spec.ts` |
| Patient screens: list and search (`#pacientes`), record, register and edit; their addresses and history | `src/modules/patients/screens/`, `src/app/Shell.tsx`, `src/app/history.ts` | `e2e/patients.spec.ts` |
| Registration without a server: link, message and reading it back | `src/modules/patients/registration.ts` | `test/registration.test.ts` |
| Public registration page (`/registro`, second Vite entry; never loads the database) | `registro.html`, `src/app/registration.tsx`, `src/modules/patients/screens/Registration.tsx` | `e2e/registration.spec.ts` |
| Sending the link and pasting the reply in "Nuevo paciente"; fields shared by both forms | `src/modules/patients/screens/RegistrationTools.tsx`, `PatientFields.tsx` | same |
| Eye exams: rules, recording and correcting; each exam merges whole | `src/modules/exams/` | `test/exams.test.ts`, `browser-tests/exams.spec.ts`, `browser-tests/sync.spec.ts` |
| Exam screens: section of the patient record and form; `Shell` hands them to the patient screens | `src/modules/exams/screens/`, `src/app/Shell.tsx` | `e2e/exams.spec.ts` |
| Inventory: products, movements, stock computed from them; product conflicts | `src/modules/inventory/` | `test/inventory.test.ts`, `browser-tests/inventory.spec.ts`, `browser-tests/sync.spec.ts` |
| Importing the store's Excel: what each row is (ready, doubtful, ignored); `readImport` and `importProducts` | `src/modules/inventory/import.ts`, `use-cases.ts` | `test/import.test.ts`, `browser-tests/import.spec.ts` (builds its files with `xlsx.ts`), `browser-tests/sync.spec.ts` |
| Import screen (`#inventario/importar`): choose the file, report, confirm and result | `src/modules/inventory/screens/ImportScreen.tsx` | `e2e/import.spec.ts` |
| Reading one sheet of an .xlsx, without a library | `src/shared/xlsx.ts` | `browser-tests/import.spec.ts` |
| Inventory screens: list, product with its movements, product and movement forms; their addresses | `src/modules/inventory/screens/`, `src/app/Shell.tsx`, `src/app/routes.ts` | `e2e/inventory.spec.ts`, `test/routes.test.ts` |
| Sales: totals, balance, overdue, folio, fees and the stock they take; `createSale`, progress, payments, refunds, returns, cancelling and lists | `src/modules/sales/` | `test/sales.test.ts`, `browser-tests/sales.spec.ts`, `browser-tests/sync.spec.ts` |
| Sales screens: list and filters, new sale and warranty, record, progress, payment, refund, return and cancel; their addresses | `src/modules/sales/screens/`, `src/app/Shell.tsx`, `src/app/routes.ts` | `e2e/sales.spec.ts`, `test/routes.test.ts`, `test/sales.test.ts` (search, filters, texts and suggested credit) |
| Sales of a patient inside the record; fees per method in Configuración; `Shell` hands both over | `src/modules/sales/screens/PatientSales.tsx`, `FeeSettings.tsx` | `e2e/sales.spec.ts` |
| Conflict view of a sale's progress; `Shell` hands it to Respaldo | `src/modules/sales/screens/ProgressValue.tsx` | |
| Voiding a mistyped charge: opposite payment `void-<id>` (`voidOf`, `splitVoided` in `sales/domain.ts`; `voidPayment`); «Anular pago» in the sale record | `src/modules/sales/` | `test/sales.test.ts`, `browser-tests/sales.spec.ts`, `browser-tests/sync.spec.ts`, `e2e/sales.spec.ts` |
| Returns that may be repeated: rule (`repeatedReturns` in `sales/domain.ts`), answer (`reviewReturn`), table `return_review`; asked in the sale record, listed in Ventas | `src/modules/sales/` | `test/sales.test.ts`, `browser-tests/sales.spec.ts`, `browser-tests/sync.spec.ts`, `e2e/sales.spec.ts` |
| PDFs of a sale (note and laboratory order): what each one says, and what never goes in; the small PDF writer, no library | `src/modules/sales/documents.ts`, `pdf.ts` | `test/documents.test.ts` |
| "Documentos" section of the sale record: exam of the order, share or save | `src/modules/sales/screens/Documents.tsx` | `e2e/documents.spec.ts` |
| Handing a file to the browser's downloads | `src/common/download.ts` | `e2e/backup.spec.ts`, `e2e/documents.spec.ts` |
| Expenses and fixed expenses: rules, share of each day, recording, correcting and changing the amount; their conflict views | `src/modules/expenses/` | `test/money-stage.test.ts`, `browser-tests/money.spec.ts`, `browser-tests/sync.spec.ts` |
| "Dinero": expenses and fixed expenses, their lists, forms and addresses (`#dinero`); "Gastos", "Gastos fijos", "Caja" and "Cierres" switch in `MoneyNav`, where its views are added | `src/modules/expenses/screens/`, `src/common/MoneyNav.tsx`, `src/app/Shell.tsx`, `src/app/routes.ts` | `e2e/money.spec.ts`, `test/routes.test.ts` |
| What the forms of sales, money and appointments share: one save at a time, errors at their field, unsaved and stale changes; payment method; what a form that corrects something opened (`useOpened`), errors meant for the person (`UserError`) | `src/common/form.tsx`, `useOpened.ts`, `MethodSelect.tsx`, `src/shared/errors.ts` | `e2e/sales.spec.ts`, `e2e/money.spec.ts` |
| Appointments: rules, overlaps, creating, moving and changing status, lists of a range of dates; their conflict view | `src/modules/appointments/` | `test/appointments.test.ts`, `browser-tests/appointments.spec.ts`, `browser-tests/sync.spec.ts` |
| "Agenda" (`#agenda`, day and week with the date in the address), record of an appointment and form (`#cita-nueva[/date][/patient]`, `#cita/<id>`); "Citas de hoy" is in `dashboard`, "Agendar cita" in the patient record; "Avisar al paciente" in the record (WhatsApp and Google Calendar links; texts in `appointments/domain.ts`, `whatsappLink` in `src/shared/validation.ts`) | `src/modules/appointments/screens/`, `src/app/routes.ts`, `src/app/Shell.tsx` | `e2e/agenda.spec.ts`, `e2e/midnight.spec.ts`, `test/routes.test.ts` |
| Invitations by Google Calendar: when there is one, its fingerprint and what to do (`appointments/domain.ts`); `sendInvitation`, `sendInvitations`, `listInvitations`, `readInvitations` (for Inicio), `invitationStatus` (`use-cases.ts`); what this device sent, table `invitation` (not merged; marked unknown by `replace` in `src/core/database/worker.ts`) | `src/modules/appointments/` | `test/appointments.test.ts`, `browser-tests/appointments.spec.ts`, `browser-tests/sync.spec.ts` |
| Invitation screens: state and buttons in the record, pending ones in the agenda, sending after saving (`sendAfterSave`); the checkbox is in `AppointmentForm`. All hidden without the Google setup | `src/modules/appointments/screens/Invitations.tsx` | `e2e/invitations.spec.ts`, with the simulator `test/google-calendar.ts` |
| Events in the person's Google Calendar | `src/core/google/calendar.ts` | `test/calendar.test.ts`, with the simulator `test/google-calendar.ts` |
| Cash: movements, counts and what there should be in the drawer (`expectedCash`) | `src/modules/closings/` | same |
| Weekly and monthly closings, computed: cash and result of a period (`closingOf`, `readClosing`) | `src/modules/closings/domain.ts`, `use-cases.ts` | `test/closings.test.ts`, `browser-tests/money.spec.ts` |
| "Caja" (expected cash, last count, history, money in or out, counting; `#dinero/caja`) and "Cierres" (week or month, the period in the address; `#dinero/cierres`) | `src/modules/closings/screens/`, `src/app/routes.ts` | `e2e/closings.spec.ts`, `test/routes.test.ts` |
| Money: showing whole cents, reading what is typed in pesos and the payment methods | `src/shared/money.ts` | `test/money.test.ts` |
| Choosing one patient by name or phone (new sale and appointment) | `src/common/PatientPicker.tsx`, `picker.css` | `e2e/sales.spec.ts`, `e2e/agenda.spec.ts` |
| List beside its detail (patients, inventory, sales and money): focus, place in the list, rows drawn, layout | `src/common/useListDetail.ts`, `list-detail.css`, `nav.ts`, `useFocusFirstError.ts` | `e2e/patients.spec.ts`, `e2e/inventory.spec.ts` |
| Reading for a screen, with its retry (`useRead`) | `src/common/useRead.ts` | `e2e/closings.spec.ts`, `e2e/dashboard.spec.ts` |
| Today in the store's time zone (set from Configuración; `src/app/main.tsx` hands it over) and long dates, day names and ranges for screens | `src/common/dates.ts` | `test/store.test.ts`, `test/dates.test.ts`, `e2e/store.spec.ts` |
| Screens left open pass to the new day: today, as a value that renders again when it changes (`useToday`), used by Inicio, the agenda, Caja, Cierres and the sales list; `useRead` keeps what is shown meanwhile | `src/common/useToday.ts`, `useRead.ts` | `e2e/midnight.spec.ts` |
| Failed writes without the typed data in the error (`quietWrite`) | `src/core/database/errors.ts` | `browser-tests/patients.spec.ts`, `browser-tests/exams.spec.ts` |
| Whole tables `(id, data)`: reading, inserting and editing against what was opened (`wholeTable`); used by exams and inventory | `src/core/database/wholeTable.ts` | `browser-tests/exams.spec.ts` |
| Shared field rules (name, phone, email, birth date, age) | `src/shared/validation.ts` | `test/patients.test.ts` |
| zod without `eval`; must be imported first | `src/app/zod.ts` | `e2e/` (CSP check) |
| Theme before the first paint (`window.theme`) | `public/theme.js`, `src/common/theme.ts` | same |
| Opening without internet and new versions: service worker, its file list (written by `vite.config.ts` when building), notice | `src/app/sw.js`, `src/app/offline.tsx`, `vite.config.ts` | `e2e/offline.spec.ts` |
| Installing the app, iPhone steps, manifest and icons | `src/common/install.tsx`, `public/manifest.webmanifest`, `public/*.png` | same |
| Production headers and static hosting | `public/_headers`, `wrangler.jsonc` | same |
| Open the database and run transactions (`openDatabase`) | `src/core/database/connection.ts` | `browser-tests/database.spec.ts` |
| SQLite inside the Worker, storage and copies | `src/core/database/worker.ts` | same |
| Tables and migrations | `src/core/database/schema.ts`, `migrations.ts` | same |
| Encryption, password and recovery code | `src/core/encryption/encryption.ts` | `browser-tests/encryption.spec.ts` |
| Google permission: popup to the public page `/google` (third Vite entry), token only in memory | `src/core/google/auth.ts`, `google.html`, `src/app/google.ts` | `test/google.test.ts`, `e2e/google.spec.ts` |
| One request to a Google API: time limit, retries and errors | `src/core/google/call.ts` | `test/google.test.ts`, `test/calendar.test.ts` |
| Reading and writing files in Drive | `src/core/google/drive.ts` | `test/google.test.ts`, with the simulator `test/google-drive.ts` |
| Rules for merging devices | `src/modules/backup/domain.ts` | `browser-tests/sync.spec.ts` |
| Sync, import, export, change password; automatic backup while unlocked (`createBackupSession`) | `src/modules/backup/use-cases.ts` | same, `e2e/drive.spec.ts` |
| What this device remembers of its backups (last one, 3 day count), in `localStorage` | `src/modules/backup/repository.ts`, rules in `domain.ts` | `test/backup-screens.test.ts`, `e2e/drive.spec.ts` |
| Reading and writing the backup; editable fields (`FIELDS`) | `src/modules/backup/repository.ts` | same |
| "Respaldo" screen: Google Drive, the file saved and merged by hand, and choosing between two values (`Conflicts`) | `src/modules/backup/screens/` | `test/backup-screens.test.ts`, `e2e/backup.spec.ts`, `e2e/drive.spec.ts` |
| Common components (button, field, password, select, checkbox, dialog, notices) | `src/common/*.tsx` | `disenos/disenos.spec.ts` |
| Colors, type and spacing, light and dark | `src/common/common.css` | same |
| Store colors as CSS variables | `src/common/storeColors.ts` | `test/brand.test.ts` |
| Colors from the logo | `src/shared/palette.ts`, `src/modules/store/screens/image.ts` | `test/brand.test.ts` |

## Development only, never reaches production
| What | Where | Command |
|---|---|---|
| Page and tests of the technical base (simulated Drive in `sync.spec.ts`) | `browser-tests/` | `npm run test:browser` |
| Fictional store of 5,000 patients: times of each read and a backup file to open in the app (only on request) | `browser-tests/scale.spec.ts` | `SCALE=1 npx playwright test -c browser-tests/playwright.config.ts scale` |
| Small fictional store to try the app by hand: writes `tienda-ficticia.gop`, password `clave ficticia 1` | `browser-tests/scale.spec.ts` | `npm run seed` |
| Approved design (Mostrador), light and dark; fictional data in `datos.ts` | `disenos/` | `npm run disenos`, `npm run test:disenos` |
| Focus hooks: next step on session start, blocked edits | `.claude/hooks/focus.mjs`, `.claude/settings.json` | `npm run test:hooks` |
| Layers, one database connection, dead and repeated code (`fallow`), also when an agent finishes and before `git push` | `.fallowrc.json`, `fallow-layers.json`, `.claude/hooks/checks.mjs` | `npm run check:code`, `npm run test:hooks` |
| Every module is in this map | `test/map.test.ts` | `npm test` |
| Checks on GitHub | `.github/workflows/ci.yml` | |
