# Status

Read at the start of every session and updated at the end.

**Last updated:** 2026-12-27
**Current stage:** step 4, close the prototype (branch `scale`). Stages A to E are in `main` with green CI (#4 merged on 2026-12-27). WebKit and the owner's trials are still pending

## Next step
**Now (the owner said "adelante" on 2026-12-27), without their tests:** 1. Fictional store of 5,000 patients: done. 2. Test gaps: done for a stale cancellation, unreadable returns, lists of more than 100 sales and expenses, and "Reintentar" in Ventas and Gastos; data changing under the forms of a fixed expense still has no screen test. Then: fix known limits that touch money or stock (propose first those that change how it is calculated or merged), WebKit on GitHub, final review, short guide in Spanish and a draft of the privacy notice.

**Measured with 5,000 patients, 8,000 sales and 15,200 payments** (this computer; screens with the main thread 4 times slower, which does not slow the database worker, so a phone will be slower): unlock to Inicio 3.7 s, Ventas 1.7 s, form of a new appointment 1.4 s, a sale 0.8 s, restore 5 s; reads alone: Inicio 0.9 s, merge 2 s. **Backups are compressed before encrypting since 2026-12-27** (approved by the owner; format version 2, version 1 files no longer open): 26.1 MB became 7.6 MB. Making the file went from 0.6 to 0.9 s; not measured: pauses on a slow phone, real iPhone and Android. Uploads to Drive use a resumable session since 2026-12-27, because a multipart request takes at most 5 MB; only simulated: to check with the real Drive that the browser can read the session address (`Location`). A cut upload starts over, and it has 120 s: below about 0.5 Mbps of upload a 7.6 MB backup would never get there. Each automatic backup still uploads the whole file, downloads it again and downloads the newest of every device.

**Authorized by the owner on 2026-12-23, only this time:** work through to the end of stage E without waiting for their approval between stages, committing and pushing each step to the private repository. It does not include releasing the app on the internet, spending, connecting their Google account or using real data. Each stage closes with a review and a self-assessment of at least 9 of 10, with what was not verified said plainly. The design is in `DESIGN-B-E.md`.

**Order approved by the owner on 2026-12-24:** a complete prototype first, with a simulated Google; the real Google goes last.
- **1. Close stage B:** the items of step 4 below, plus voiding an exam. Then one pull request from `backup` into `main`, and a trial on a real Android by cable, without publishing.
- **2. Foundations, nothing visible changes:** one "changed since you opened it" error and notice; one list of tables for merging, with the two shapes of the design; a common piece for whole tables; routes and notices out of `Shell.tsx`; checks for layers and repeated code; React lint for all of `src`; remove `react-router`; `docs/ARCHITECTURE.md` and a test that fails if a module is missing from `MAP.md`. Done on branch `foundations`: the single stale error and notice, React lint, `react-router` removed, the single list of tables for merging, the common piece for whole tables, routes and backup notices out of `Shell.tsx`, checks for layers and repeated code, `ARCHITECTURE.md` and the `MAP.md` test (2026-12-25). Closing review (2026-12-25): 8 of 10, no data loss; its findings are fixed with tests (a failed merge no longer removes the undo of the previous one). Self-assessment 9 of 10; not verified: `fallow` on GitHub and the hooks in a real session. Pending: its pull request, after #2.
- **Next: step 3, line 1, inventory** (branch `inventory`): data layer done (migration 6, `product`, `stock_movement`, merging) and screens done (list, record, form and movements, with the header ready for five sections; 2026-12-25). Pending: the owner's trial, real phones, a screen reader, and speed with thousands of products. Excel import: reading, classifying and saving done, with a local copy first and products allowed without price (2026-12-25). Not verified with the owner's real file. Import screen with its report done (`#inventario/importar`, 2026-12-25); not verified: real phones' file pickers, thousands of rows, and classifying again after a merge has no test. Sales data layer done (migration 7: `sale`, `sale_progress`, `sale_return`, `payment` rebuilt; 2026-12-25); not verified: thousands of sales, a full disk during migration 7, `saveFees` with a stale value, and the two-device tests on the phone size after the last fix. Sales screens done (list and filters, new sale and warranty, record, progress, payment, refund, return, cancel, sales inside the patient record and fees in Configuración; 2026-12-26); not verified: real phones, a screen reader, a list of more than 100 sales, and screen tests for a stale cancellation, "Reintentar" and unreadable returns. Pending: the owner's trial. Stage D data layer done (migration 8: `expense`, `fixed_expense`, `cash_movement`, `cash_count`, expected cash and merging; no screens or closings yet). Closings calculation done (`src/modules/closings/`, weekly and monthly, cash and result apart; 2026-12-26); not verified: its speed with thousands of sales. Section "Dinero" done with Gastos and Gastos fijos (`#dinero`, 2026-12-26); not verified: real phones, a screen reader, a merge while one of its forms is open, more than 100 expenses, and screen tests for "Reintentar". Screens of Caja and Cierres done (`#dinero/caja`, `#dinero/cierres`; 2026-12-26); not verified: real phones, a screen reader, more than 100 rows of cash history, and a real merge with them open. Known: cash collected or paid after counting is not carried to the next day; the screen says to count when closing the day and warns, that day and the following ones, if something is recorded afterwards. Dashboard done as home, "Inicio": jobs to deliver, collected today and this week, owed and overdue, month's result, low stock and last backup, each from the function of its list or closing; Pacientes moved to `#pacientes` and the filters of Ventas and Inventario have addresses (2026-12-26). Not verified: speed with thousands of sales, real phones, and a screen reader. Closing review of stage D (2026-12-26): 6 of 10, no lost records. Fixed, each with a test: a fixed expense whose amount changes on two devices no longer doubles (it asks which one stays); Caja warns the following days of cash recorded after the last count; cash has no fee and a fee never moves the drawer; Inicio, Caja, Cierres and the sales list pass to the new day when left open. Self-assessment 9 of 10, provided that the whole suite passes on GitHub. Not verified: the whole e2e and browser suites after these fixes (only the affected parts ran here), real phones, a screen reader, thousands of sales. Known limits of stage D, not fixed: correcting a laboratory cost or voiding an expense changes a closing already seen, without a trace; the same fixed expense paid on two devices counts twice in the cash (Gastos points it out since 2026-12-28, to void one); two counts of the same day are ordered by each device's clock; a fixed expense can still double if one device sets its end date by hand and changes the amount while another changes it without having seen that, and choosing mismatched sides of its two conflicts can leave a gap or an overlap; if a sale was charged to several cards, a fee returned in cash goes to the first one; a sale left open, Gastos and dates already filled in a form do not pass to the new day by themselves. The owner has been asked to confirm that #3 is green. **Stage E, on branch `agenda`** (from `closings`; its pull request only at the close): 1. Done: appointments data layer (migration 9, overlaps, merging; 2026-12-26). 2. Done: agenda screens by day and week, record, form, "Agendar cita" from the patient record and "Citas de hoy" first in Inicio (2026-12-26); not verified: real phones and their date and time pickers, a screen reader. 3. Done: store address in Configuración, WhatsApp message and filled in Google Calendar link in the record of a scheduled appointment, neither with the name nor the reason; Inicio lists only the ones still scheduled (2026-12-26); not verified: the links opened in the real WhatsApp and Google Calendar. 4. Invitations with a simulated Google Calendar. Sending rules done (migration 10, table `invitation` of this device only; 2026-12-26); never run against the real Google: how it returns the time zone, whether restoring a cancelled event emails the patient, and what the emails look like. Known limits: a cancellation made on another device goes out only when the device that sent the invitation syncs, or never if that one is lost; moving there what this one sent asks before overwriting; if the Google account changes, the events of the old one stay in it. Screens done (form, record, pending ones in Agenda, sending right after saving when there is permission; 2026-12-26); not verified: leaving or locking while sending, a merge or a new day with them open, a blocked Google window, a screen reader. 5. Done: closing review of stage E (2026-12-26): 6 of 10, no data loss and no private data leaked. Fixed, each with a test: invitations need the store's time zone; the permissions of Drive and Calendar live side by side; after undoing a merge or opening a backup, what Google has is asked again; a failed send is told and Inicio counts what is left. Self-assessment 9 of 10, provided that the whole suite passes on GitHub. Not verified: the real Google, in particular that an event cancelled and scheduled again can be restored (its documentation does not settle it), real phones, a screen reader, and the whole e2e and browser suites after these fixes. More known limits: a second device shows as pending what another already sent, and sending it only notes it, without another email; Atendida and No asistió leave the event in Google; changing the store's address does not update invitations already sent. **Next:** #4 (`agenda` into `main`, opened by the owner) must be green in its last run, and the owner tries the stage; then merge it and go on with step 4. PDFs done (sales note without prescription, laboratory order without phone or prices, from the sale record, shared or saved; own PDF writer, no new dependency; 2026-12-26); not verified: real phones (the share sheet and their PDF viewers), printing on paper, and a screen reader. Five findings of the closing review of stage C fixed with tests: warning when a conflict undoes a cancellation, a row like a product without SKU goes to review, the order warns that it carries the prescription, a price of 0 in Excel counts as none, and a refund returns no more fee than was charged (2026-12-26). The review gave 6.5 of 10, with no data loss in the main paths. Store time zone added to Configuración and used by every business date (2026-12-26), without waiting for the owner's answer; not verified: merging it between two devices, and `/registro` still uses the device's zone. Known limits, not fixed: the same return recorded on two devices is shown to void since 2026-12-28, but not if the credit or products differ, nor a second identical one typed on purpose on both devices; an .xlsx with a huge number of empty rows may be slow; progress being edited is lost if the sale was cancelled on another device; a product captured by hand between reading the import report and confirming it is not flagged.
- **3. Features, up to two developers in separate worktrees:** line 1 is inventory and Excel, sales, PDF, closings and dashboard; line 2 is agenda, expenses, invitations. Shared files (migrations, table list, navigation) are integrated one at a time.
- **4. Close the prototype:** fictional store for development with 5,000 patients, final review of at least 9 of 10, short guide in Spanish for the store.
- **5. With the owner:** Google Cloud project, real Drive and Calendar, first release. Each needs authorization.

Detail of what is in progress:

1. **Stage B, real screens:** the owner approved Mostrador on 2026-12-23, asked for a dark theme (done in the mockup) and for a component library (Base UI, see `DECISIONS.md`). In this order, each one tested:
   - Done: common components in `src/common/` on Base UI, with the Mostrador look and both themes, tried in the mockup (branch `common-components`).
   - Done: phase 1 removed; the app opens the local database under the production headers, with loading and error states (branch `access`).
   - Done: access, `src/modules/access/`: first run with recovery code, unlock, lock and forgotten password (branch `access`).
   - Done: approved look for the access screens (blurred display wall, form inside a lens; see `DECISIONS.md`), light and dark, on branch `access`. Blur cost on a modest phone not verified.
   - Done: store brand, app header and Configuración with the theme selector, `src/modules/store/` (branch `brand`).
   - Done: patient data layer, `src/modules/patients/`: migration 4 with email, birth date and guardian, validation, search and merging (branch `patients`).
   - Done: patient screens: list with search, record, register and edit, with a general unsaved changes warning (branch `patients`).
   - Done: exam data layer, `src/modules/exams/`: migration 5, validation and merging of whole exams (branch `exams`).
   - Done: exam screens inside the patient record: newest and earlier exams, recording and correcting (branch `exams`).
   - Done: registration by WhatsApp: the store's number in Configuración, the public page `/registro`, and sending the link and pasting the reply in "Nuevo paciente", with readable phones and the unread date warned at its field (branch `registration`). Approved by the owner on 2026-12-23. Pending: real phones and WhatsApp.
   - Next: the backup, on branch `backup`, in this order:
     1. Done: "Respaldo" screen with the manual file: save it, merge one, and choose when both devices changed the same thing. Pending: the owner's trial, together with step 2, and saving and picking the file on real phones.
     2. Done: first run: "Ya uso la app en otro dispositivo" opens a backup file with the password or the recovery code. Pending: the owner's trial of steps 1 and 2, and real phones.
     3. Done: Google Drive: connection, "Buscar cambios", automatic upload and the 3 day warning, tested only against a simulated Google. Without a client id the screen says it is not available yet.
     4. Findings of the closing review of stage B (2026-12-24, 6.5 of 10, no loss of current data found), each with a test:
        - Done: Backup: tell on the home screen that the permission ended; "Buscar cambios" also uploads this device's changes when both changed; a truncated file must not displace the good one of its day; explain how to recover with a lost phone.
        - Done: Patients: a form open during a merge must not overwrite what arrived; the same in Configuración. An unreadable exam is reported, not deleted.
        - Done: undo the last merge from Respaldo, backing up first and warning. An exam recorded by mistake can be voided.
        - Done: open without internet, install, and update when a new version is published (asks before reloading and waits for a backup in progress). On iPhone and iPad the first run only explains how to install. Pending: real phones.
     5. Second closing review (2026-12-24): 7.5 of 10, no data loss found. Fixed, each with a test:
        - Done: a merge that was applied but whose upload fails must refresh the screens and say so, not report that everything failed.
        - Done: if an exam cannot be read, the newest readable one must not be shown as the current prescription.
     6. Next: the pull request from `backup` into `main`, with green CI.
   - Mockup for reference: `npm run disenos`, then http://localhost:5196/
2. **Pull requests:** every branch is pushed. #1 (`ci` into `main`) is merged and its CI was green. The repository is private again (the owner confirmed it on 2026-12-23). On 2026-12-25 the GitHub connector got 404 reading it and opening pull requests (before, it could read it): the Claude GitHub app needs write access; GitHub CLI was not used then, by the owner's choice. `backup` contains every earlier branch, so a single pull request from it replaces the chain; merge only with green CI. #2 (`backup` into `main`) exists since 2026-12-25 and merges without conflicts; its CI result cannot be read with git alone, so the owner confirms it is green before merging. CI only runs on pull requests, so it has never run on inventory, sales, expenses or closings: on 2026-12-26 the owner was asked to open one from `closings` into `main`, which includes #2. It is #3 (`closings` into `main`, opened by the owner on 2026-12-26); its result cannot be read from here. The owner confirmed it green and merged it on 2026-12-26, with all of #2 inside; a second, identical merge commit was pushed by mistake (`95f442c`, same content). #2 failed one test of 140, a race of the test itself when two update checks coincide, fixed on `agenda`. One pull request per stage from now on. How much to run is in `AGENTS.md`: the affected parts per task, everything once per stage on GitHub. GitHub CLI (`gh`) is authorized since 2026-12-26, only for this repository: open pull requests, read their checks and merge when green and the owner has tried the stage. A push to a branch with a run in progress cancels that run.
3. Manual CI job with WebKit on macOS. If it does not support the storage, record it as "not verified".

## Later ideas
Ideas that come up along the way are written here, not built.
- Export sales and expenses to Excel, for the accountant. Not approved yet.
- Their Excel splits the profit 50/50 between two partners and records contributions and reimbursements. It is not in the plan; ask before building it.
- A payment or refund recorded on two devices counts twice: ask about it, as with returns. The owner left it for later on 2026-12-28.

## Done
**Git:** pushed to GitHub on 2026-12-23. Chained branches: `main`, `ci`, `prueba-tecnica`, `disenos`, `focus`, `english`, `final-design`, `common-components`, `access`, `brand`, `patients`, `exams`, `registration`.

**Technical proof passed on 2026-12-23**, in Edge, desktop and phone sizes: 80 tests (`npm run test:browser`, about 5 min).
- `src/core/database/`: persistent SQLite, offline, migrations with a prior copy.
- `src/core/encryption/`: backup that opens with a password or a code.
- `src/modules/backup/`: merges three devices by history, with a simulated Drive.

**Final design** in `disenos/`: Mostrador, approved, light and dark, with fictional data and two brands: 29 tests (`npm run test:disenos`). The other five proposals were removed; they remain in the `disenos` branch.

**Closing review (2026-12-23):** no serious failures. Three findings fixed: lack of space mistaken for a damaged file, a truncated backup displacing the good one of the day, and `.gitignore`.

**CI:** green for #1 and #3. #4 (`agenda` into `main`) and `main` failed on 2026-12-27 only because two encrypted backup tests ran out of time on a slow runner (38 of the 40 minutes allowed); they now have more time, e2e and browser tests run as two jobs (`check` and `browser`), and merging no longer repeats the run. GitHub does not block a red merge on this plan: check that both jobs are green, on a branch up to date with `main`, before merging.

**Phase 1**, cloud version, tag `version-nube`: code-based access, several stores, brand from the logo, patients, staff and registration by link. 47 API tests and the full flow were green on 2026-12-22.

Its code was removed from the branch `access`. To adapt from the tag when each screen is built: `src/app/ui.tsx`, `src/app/hooks.ts`, `src/app/paginas/{Pacientes,Ficha,Configuracion,Registro}.tsx` and the table ideas in `src/server/db/schema.ts`.

## Pending from the owner
- [x] Create the repository: `optical-store-manager`
- [x] Design: delegated the choice on 2026-12-23; Mostrador with adjustments
- [x] Phones: Android and iPhone
- [x] Approve the final design (2026-12-23)
- [x] Make `optical-store-manager` private again (2026-12-23)
- [x] Access to GitHub from here: GitHub CLI, authorized on 2026-12-26 (the Claude GitHub app is no longer needed)
- [ ] Borrow an iPhone for testing, before offering the app for iPhone
- [ ] Create the Google Cloud project, with guidance, and authorize the first release (stage B)
- [ ] Fix in their Excel the $2,299 sale dated `129.7` and the expenses with an empty "Afecta utilidad" (stage C)
- [ ] Fixed expenses with monthly amounts, and the card terminal fee (stage D)
- [ ] Privacy notice reviewed by a lawyer, before using real patients

## To solve in stage B
- **Before undoing or restoring:** sync first and warn. Anything that never left the device is discarded, and only one "before replacing" copy remains, which the next one overwrites.
- **Password:** always store the `keys` returned by `sync`. A password conflict needs its own screen: the value is not readable.
- **Renewing keys** (before selling): changing the password does not lock out someone who knows the old one and has an old backup; the recovery code cannot be changed.
- **Orphan backups:** each restore starts a series of files that nobody deletes.
- **Future migrations** that modify `patient`: set `merging = 1`, or they will create false conflicts. Every new editable field goes in `FIELDS` with its trigger.
- **Truncated backup:** if the app closes or the network drops between uploading and verifying, the damaged file may stay in Drive and retention may prefer it over that day's good one. Current data is not affected. Check what the real Drive leaves behind.
- **Dialogs with typed data:** Escape discards it. Forms that save are pages with their own address, which already ask before leaving; keep doing it that way.
- **Base UI weight:** the app went from 134 to 176 kB gzip of JS with the brand screen (cause not measured). Load screens on demand if startup is slow on a real phone.
- **Brand after a merge:** it is read on opening and after saving; the sync screens must reload it.
- **Checkbox** in `src/common/` has not been rendered yet; test it with its first use.
- **Size:** exporting and merging load the whole database in memory; measure on a real phone.
- **Patients after a merge:** the list is read on opening; the sync screens must reload it. Merging is field by field, so two devices can leave a minor without guardian (one changes the birth date, the other clears the name); the next edit of that patient asks for it. A conflict can offer an empty value. Edit with the patient the form was opened with (`changesOf`).

- **Technical messages:** a damaged file that still decrypts can show an English SQLite detail after the Spanish sentence (`invalid-file` and `migration` in `worker.ts`), and the opening screen in `main.tsx` shows any `DatabaseError` message, also `unexpected`.
- **Leaving while a merge runs:** the patient list can be read just before it is applied and look old until it is read again. Data is safe.

- **Backup traffic:** each automatic backup downloads the newest file of every device, and its own again to verify it. Remember what was already read by file id; measure on a real phone.
- **Undo after a merge cut by closing the app:** if the next merge only changes history marks, the leftover copy could be offered instead of the previous one. The next merge that changes data removes it.
- **Layers (step 2):** `access` imports the password envelope from `backup`, and `exams` reads the `patient` table. `access/domain.ts` imports the database errors (excluded in `fallow-layers.json`).

## To verify
- iPhone, Safari and a real Android. Nothing from the technical proof has run there.
- The browser did not promise to keep the data if space runs low (`persist()` answered no). See whether it changes with the installed app.
- If the system restores the browser profile from a copy, the device identity would be repeated and a change could be ignored. No protection.
- Patient screens: Android's back button, screen reader, resizing across 980px with a form open, and midnight passing with the app open.
- Registration with real WhatsApp on Android and iPhone: the new tab, copying, and the text WhatsApp gives when a message is copied (only simulated). Patients can open the link only once the site is published.
- On 2026-12-24 all 136 of `npm run test:e2e` passed with `--workers=1`, in groups, and all 180 of `npm run test:browser`. With two workers 12 of the 136 timed out, mostly taking screenshots, on a computer short of memory; the same tests take the same time before and after the offline work. Run them with one worker when memory is short, and never read the result through `tail`: it hides the failure code.
- A real full disk (only simulated on write) and a power cut in the middle of an operation.
- Dark theme: flash on load and browser bar color on real devices.
- Designs: screen reader, 200% zoom, and fonts on Android and iPhone.
- One run of `npm run check` in a clean clone had 2 failures in about 57 minutes; the computer may have been suspended. It has not been repeated.
- Connecting Google from the installed app on iPhone may fail; test on a real device before promising it.
- How long the Google permission lasts and whether it renews without a tap. The documentation says it is requested from a button.
- Whether creating Calendar events requires verifying the app in order to sell it.
- The hooks of `fallow` inside a real session, and `fallow` on GitHub (Linux). It works on Windows.

## Learned
- Playwright uses Edge, already installed (`channel: "msedge"`), to avoid downloading browsers.
- `npm run test:e2e` builds the app and serves it with wrangler, so the production headers are tested too.
- An open form must not send fields that did not change: that is how newly registered data was being erased.
- Reference Excel: `Control_Integral_Optica_AGS.xlsx`, in the owner's Drive. Read only. It has customer names: do not copy them to the repository.
