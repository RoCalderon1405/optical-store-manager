# Decisions

One row per decision in force. If something changes, add a new row and mark the previous one as replaced; do not delete it.

| Date | Decision | Reason | Discarded |
|---|---|---|---|
| 2026-12-22 | Data lives in the application, on the device | One-time payment, no monthly fee, works offline | Cloudflare server (phase 1, tag `version-nube`) and AWS (more expensive and complex) |
| 2026-12-22 | Used by a single person per store | That is the case for pluslens and small shops | Roles, permissions and staff |
| 2026-12-22 | Encrypted backup in the person's Google Drive, with a notice of newer data on opening | Move data between phone and computer as in WhatsApp | Sync through our own server |
| 2026-12-22 | If two devices changed, merge; payments and stock are append-only | Never lose or duplicate money | Replace without asking |
| 2026-12-22 | Manual export and import always available | Not depending on Google | |
| 2026-12-22 | Installable web app (PWA), one codebase | Phone and computer without paying app stores | Native app in stores |
| 2026-12-22 | Local email and password, with a recovery code | Without a server there is no reset by email | Access code by email (kept in `version-nube`) |
| 2026-12-22 | Appointments in the person's Google Calendar, which invites the patient by email | Invitations without a server or cost | Resend |
| 2026-12-22 | Patient registration through a web page and WhatsApp, pasted into the app | Keeps remote registration without a server | Token links on a server |
| 2026-12-22 | Only contact and exam data | It is what is needed | Medical history |
| 2026-12-22 | Privacy notice postponed | Owner's decision. **Required before using real patients** | |
| 2026-12-22 | No profit split between partners | Not viable yet | The Excel's 50/50 module |
| 2026-12-22 | Brand per store: name, logo and colors from the logo | To be able to distribute it | |
| 2026-12-22 | First a month of use at pluslens, then one trusted store | Validate before selling | Distributing from the start |
| 2026-12-22 | Modular architecture (domain, use cases, repository, screens) | Clean and SOLID without extra layers | |
| 2026-12-22 | `fallow` and hooks for repeated code; Claude fixes it | Detect it as soon as it appears | Scripts that rewrite code on their own |
| 2026-12-22 | No harness for now; OpenSpec is tried in stage B with the backup | There are no new modules to specify yet | Superpowers and RSC (they repeat planning and agents) |
| 2026-12-22 | Do not install `find-skills` | Snyk rates it critical: it can silently update skills and replace local changes | `--bypass-audit` |
| 2026-12-22 | Agents: `orchestrator` Opus, `developer` Sonnet, `reviewer` Sonnet | Replaced on 2026-12-27. `reviewer` replaced on 2026-12-25. Owner's request; almost everything touches data or money | `developer` on Haiku by default |
| 2026-12-22 | Works on Android and iPhone | Owner's request. They have no iPhone: it is simulated, and tested on a borrowed one before offering it for iPhone | Accepting iPhone based on simulation alone |
| 2026-12-22 | `ponytail` skill for all code, copied from `../marketing` | Owner's request; avoids unnecessary code | |
| 2026-12-23 | Official SQLite (WASM) in a Worker, one tab at a time | The only proven way to keep a full database on the device without a server | Several tabs at once |
| 2026-12-23 | Each device writes only its own files in Drive | Two simultaneous uploads do not overwrite each other | One shared file |
| 2026-12-23 | Merge field by field, with a write number per device | A wrong clock decides nothing | Comparing by time |
| 2026-12-23 | Restoring or undoing gives the device a new identity | Repeating numbers would make the others ignore changes | Keeping the identity |
| 2026-12-23 | Patients are not deleted for now | They would reappear when merging; deleting requires recording the removal | |
| 2026-12-23 | Skills `frontend-design` (Anthropic) and `web-design-guidelines` (Vercel), copied and read | Already approved in the plan; they are only text | An installer that updates itself |
| 2026-12-23 | Design: Mostrador, with the list always visible on desktop and more careful typography | The owner delegated the choice and asked for something very professional; it is the fastest with a customer in front and works equally on phone and computer | Editorial, Agenda primero, Lista y ficha, Tablero and Cinematográfica as the base |
| 2026-12-23 | Everything internal in English; text seen by the store and its patients in Mexican Spanish | Owner's request; the customers are stores in Mexico | Everything in Spanish; app in English |
| 2026-12-23 | Code to be retired (phase 1) and the design proposals are not translated | They are removed in stage B | Translating everything |
| 2026-12-23 | Two hooks keep the focus: show the next step on session start, and block edits to retired code or app code from the main session | Written rules alone were neither recalled nor enforced | A hook demanding a `STATUS.md` update on every reply (too many interruptions) |
| 2026-12-23 | `../AGENTS.md` holds only rules common to all projects; marketing rules live in `../marketing/AGENTS.md` | Claude also loads parent folders, so this project was receiving the marketing director role | Overriding it with a rule here |
| 2026-12-23 | Final design uses each device's system font, none bundled | It looks finished without extra weight; still to be seen on a real Android and iPhone | Bundling Barlow (open licence); Bahnschrift, which only Windows has |
| 2026-12-23 | The Mostrador tab clears search and filter; Pacientes and Volver keep them | The next customer starts clean without losing the place when going back | Always keeping them |
| 2026-12-23 | Dark theme: follows the device, with a manual choice of light or dark | Owner's request | Dark only by hand |
| 2026-12-23 | In dark, brand colors are lightened from the logo keeping their hue: text to 4.5 contrast, solid areas only to 2.1 against the lightest dark surface | Readable, and the store's color stays recognizable with white text on it | One color for both uses |
| 2026-12-23 | Component library: Base UI (`@base-ui/react`, MIT), styled with our own CSS | Owner's request. It solves keyboard, focus and screen reader behavior without imposing a look, so the approved design stays | shadcn/ui (brings its own look and copies code into the repo), Material UI or Mantine (own look), Radix and React Aria (also valid; one is enough) |
| 2026-12-23 | Password of at least 10 characters, without composition rules, asked on every load; keys only in memory | It also protects a backup file that someone could copy and attack offline | Keeping the keys on the device (fewer prompts, less protection) |
| 2026-12-23 | The access is saved only after typing the last 4 characters of the recovery code | A code nobody saved cannot be recovered | A checkbox; saving first and showing the code afterwards |
| 2026-12-23 | Access screens: blurred display wall of glasses with the form inside a sharp lens | Chosen by the owner by combining sketches 3 and 4; it takes the store colours | Eye chart, large frame, light beams, glasses case, and the lens beside the form |
| 2026-12-23 | Brand stored in `setting`: name apart, logo and colours as one value; only the re-encoded PNG is kept | It already merges and is backed up; two devices never mix one logo with other colours; an uploaded SVG is never stored | Own table; one key per colour |
| 2026-12-23 | A minor needs the name of a guardian; a repeated phone only warns | Families share a phone, but patients cannot be deleted, so duplicates are worth a notice | Refusing repeated phones |
| 2026-12-23 | Registering and editing a patient is a page with its own address, not a dialog as in the mockup | Escape and Android back no longer discard what was typed; it reuses the unsaved changes warning | Dialog with its own guards |
| 2026-12-23 | The patient list draws 100 rows at a time, with "Mostrar más"; search covers everyone | Drawing 5,000 took over a second on a slowed processor | Drawing all; a virtual list library |
| 2026-12-23 | Addresses carry only a random id, and each history entry is numbered by the app | Nobody's name or phone stays in the browser history, and the unsaved changes warning can undo any jump | A router library |
| 2026-12-23 | Each exam is stored and merged whole, as one JSON value | Field by field could join the sphere of one device with the axis of another: a prescription nobody measured | Field by field, as patients |
| 2026-12-23 | Sphere and cylinder require a typed sign; an axis without cylinder is refused | Guessing the sign can give the opposite lens | Assuming plus or minus |
| 2026-12-23 | The registration link carries the store's name, WhatsApp and colours in the fragment; the page is a separate entry that keeps nothing | The fragment never reaches a server, and a patient's phone never loads the store's app | Query parameters; a route inside the app |
| 2026-12-23 | A pasted registration replaces the whole form and is reviewed before saving; two in one text are refused | Two people never mix, and pasted text is not trusted | Filling only the empty fields; saving directly |
| 2026-12-23 | Google sign-in by popup to our own page, token only in memory | No third-party script inside an app with health data | Google's sign-in script |
| 2026-12-23 | Stock is computed: selling writes no movement | Two devices cancelling the same sale cannot put the item back twice | A stock movement per sale |
| 2026-12-23 | What was agreed in a sale is append-only; its progress is edited apart | Merging can never alter money | Editable sales |
| 2026-12-23 | Folio derived from the sale id, not consecutive | Two offline devices would repeat a consecutive one | 1, 2, 3… |
| 2026-12-23 | From the Excel only the inventory is imported | It is what the plan asks; its sales have doubtful rows and no phones | Importing sales and expenses |
| 2026-12-23 | Google event id derived from the appointment | Retrying or using two devices never repeats an invitation | Storing the id Google gives |
| 2026-12-24 | The automatic backup never merges: with changes on both sides it uploads this device's own copy and shows a notice | Nothing changes on screen without asking, and the work done here is not left without a backup | Merging alone; not uploading until the person answers |
| 2026-12-24 | The last backup and the 3 day count live in the browser's storage, not in the database | They belong to the device: they must not merge or travel in a backup. If lost, it only warns sooner | A table in the database |
| 2026-12-24 | A downloaded file counts as a backup only when the person confirms it is saved | The browser does not say whether the download finished | Counting it on download |
| 2026-12-24 | Real Google goes last; stages B to E are built against a simulated one | Owner's request: see the whole prototype first. Accepted risk: differences with the real Google appear at the end | Connecting it to close stage B |
| 2026-12-24 | "Scalable" means adding modules without touching the others, and thousands of records | It keeps the one person per store and no server decisions | Server, staff, several people at once |
| 2026-12-24 | One pull request per stage | Twelve chained ones added work and never ran in CI | One per branch |
| 2026-12-24 | An exam recorded by mistake is voided and stays visible as such | Deleting it would make it reappear when merging | Deleting |
| 2026-12-24 | A new version waits until the person taps Actualizar or closes the app; every file is checked by its hash before installing | Nothing reloads while someone types or backs up, and a deploy cut halfway leaves the previous version working | Updating alone |
| 2026-12-24 | On iPhone and iPad the first run only explains how to install | The browser and the installed app keep data apart: what is captured before would be left behind | Only warning |
| 2026-12-25 | `reviewer` on Haiku | Replaced on 2026-12-27. Owner's choice, to spend less. The orchestrator checks each finding and reads the delicate parts itself | Sonnet |
| 2026-12-25 | A product may have no price (`null`, "Sin precio") | In the reference Excel most products have none; a zero would look like a real price. A sale will have to ask for it. Not yet confirmed by the owner | Requiring the price; importing as zero |
| 2026-12-25 | The payment schedule remembers what had been paid when it was set (`duePaid`) | Otherwise a down payment would hide a missed installment | Counting every payment against the schedule |
| 2026-12-25 | The form creates the id of a sale, payment or return | A double tap or a retry cannot charge twice | Only disabling the button |
| 2026-12-25 | If both devices changed the progress of a sale, the person chooses, even if one cancelled it | Same rule as every other conflict, and the view shows the status; the stock follows the choice | Cancellation always wins |
| 2026-12-26 | The PDFs are written by our own small writer (`sales/pdf.ts`): Helvetica, WinAnsi, one JPEG logo | It adds about 5 kB gzip with its screen, against well over 100 kB of a library, with no eval, fonts or network. Other alphabets and emoji print as `?` | `pdf-lib`; printing from the browser |
| 2026-12-26 | The store has its own time zone in Configuración; without one, the device's is used | A phone set to another zone would move sales and closings to another day. Not yet confirmed by the owner | Always the device's zone |
| 2026-12-26 | A cancellation is subtracted on its own day, and the laboratory cost stays | A closing already seen does not change afterwards, and the laboratory is usually paid anyway. Not yet confirmed by the owner | Rewriting the day of the sale |
| 2026-12-26 | A product without cost counts as zero in the result, and the closing says how many | Hiding the result would be worse; the count tells how much to trust it | Leaving those sales out |
| 2026-12-26 | Run only the affected tests per task and the whole suite once per stage, on GitHub; data tests in one size | The owner asked for no unnecessary tests. The data tests hardly use screens, so the phone size repeated them. Cost: a failure in a part that seemed unaffected may show up only at the close | Everything on every task, here and on GitHub |
| 2026-12-26 | The row that a new amount of a fixed expense opens has an id derived from the old row and its last day | Two devices changing the same one meet in one row, and differences become a conflict instead of counting twice | A random id: both rows stay and the expense doubles without warning |
| 2026-12-26 | Cash has no fee, and a fee returned on a cash refund belongs to the card method that charged it | The bank charges and returns fees; what is handed over from the drawer is the whole refund | A fee on any method: the expected cash did not match what was in the drawer |
| 2026-12-26 | An invitation is written over only if Google still has what this device sent; otherwise the person decides. This also applies to cancelling | A device with old data would undo a newer change and email the patient wrong. Cost: a change made on a second device asks first | The last one to send wins |
| 2026-12-26 | Invitations are sent only with a time zone chosen in Configuración | With the device's zone, a phone set to another one would email patients a wrong hour. Cost: one more step before the first invitation | The device's zone, as in the rest of the app |
| 2026-12-26 | Replacing the database with a file marks the invitation notes as unknown instead of deleting them | They may be older than what Google has; deleted, a pending cancellation would never go out | Trusting the notes of the file; deleting them |
| 2026-12-27 | Agents: `orchestrator` on Sonnet plans, codes and tests; `planner` and `reviewer` on Opus; `developer` only for independent worktrees | Owner's choice, to spend less: Opus coordinated every task and repeated the checks. The reviewer rises from Haiku because it covers data and money | Opus coordinating a Sonnet developer; `reviewer` on Haiku |
| 2026-12-27 | Backups are compressed with the browser's `deflate-raw` before encrypting; format version 2 | 3.4 times smaller, with no dependency, while there are no real backups to keep opening | A reader for version 1; a size limit when decompressing (only a holder of the keys gets that far); remembering files already read (uploads would stay the same size) |
| 2026-12-28 | A return that looks repeated (same sale, products and credit) is shown and the person answers: void it or both are distinct. The answer is its own mergeable table (`return_review`); the return is never edited. A voided one leaves the balance, the stock and the closing of its day | Two devices can record the same return, and both real and repeated ones are possible, so the app cannot decide. It never happened, as with a voided expense | A return id derived from its content (drops a real second one); removing it automatically |

## To be decided
- Whether the price includes updates, or they are charged separately.
- Neutral name and domain to sell the app.
- **2026-12-28, voiding a charge** (approved by the owner): an opposite payment with the id `void-<original>` and the same date; no new table. Two devices write the same row, so it counts once. Reads hide both. It counts on the original day, also in closings already seen. Refused if refunds used that money. Charges only; no undo.
