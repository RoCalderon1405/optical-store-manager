# Architecture

How the pieces fit and how to add one. Which file does what is in `MAP.md`; why, in `DECISIONS.md`; the design of each feature, in `DESIGN-B-E.md`.

## Pieces
```
src/app/       entry pages, Shell (header, navigation, unsaved changes), addresses, service worker
src/modules/   one folder per function: domain.ts, use-cases.ts, repository.ts, screens/
src/common/    components, theme and dates for screens
src/core/      database, encryption, Google
src/shared/    pure rules and errors used by several of the above
```
There are three pages: the app, `/registro` for patients (never opens the database) and `/google`, which only hands over Google's reply.

## Who may import whom
| From | May import |
|---|---|
| `shared` | nothing of ours |
| `core`, `common` | `shared` |
| `modules/<m>` | `core`, `common`, `shared`, itself, and only `use-cases.ts` or `domain.ts` of another module |
| `app` | everything |

- Inside a module: screens → use cases → repository → database; all may use `domain.ts`, which has no React and no database.
- When a screen needs something from another module's screens, `Shell` hands it over as a prop. That is how the patient record shows the exams.
- Known exceptions: `exams` reads the birth date from the `patient` table, and `inventory` reads `sale`, `sale_progress` and `sale_return` and `return_review` (`readSold`) to compute the stock. It parses them with `sales/domain.ts`; `sales/use-cases.ts` uses `inventory/use-cases.ts`, so asking the sales use cases would be a circle.
- `closings` computes the expected cash and the closings inside its own transaction with `readExpenses`, `readFixedExpenses`, `readPayments` and `readSales`, exported by the use cases of `expenses` and `sales`.
- `sales` also reads and writes one row of `setting`, `payment-fees`.

## From opening to saving
1. `main.tsx` calls `openDatabase`: one connection, with SQLite in a Worker, one tab at a time. Pending migrations run after a local copy.
2. `AccessGate` asks for the password. The keys live only in memory; locking unmounts `Shell` and forgets them.
3. A screen calls a use case with `database` and the typed data. The use case validates, opens one transaction and calls its repository.
4. Inside a transaction only `tx` is used: calling `db` there waits forever.
5. Failed writes of whole and append-only rows go through `quietWrite`. For the rest, the screen shows a fixed message (`messageOf`), never the text of the database error.
6. After a write the backup session is told, and uploads by itself while Google's permission lasts.

## Three shapes of data
| Shape | Tables | Merged | Edited |
|---|---|---|---|
| By field | `patient`, `setting` | each field apart | only the fields that changed |
| Whole | `exam`, `product`, `sale_progress`, `return_review`, `expense`, `fixed_expense`, `appointment` | the whole `data` value | with `wholeTable`, against the value that was opened |
| Append-only | `payment`, `stock_movement`, `sale`, `sale_return`, `cash_movement`, `cash_count` | rows are added; the same id with other data stops the merge | never; corrected with another row |

`invitation` is of this device only: no triggers, not in `TABLES`, so it is not merged and is no change to back up. It does travel inside the backup file. Replacing the database with a file (opening from a backup, undoing a merge) marks its rows `unknown`, inside `replace` in `worker.ts`.

Triggers number every write per device, and merging compares those numbers, never clocks. If what a form opened is no longer what is stored, `StaleError` stops the save and the screen shows the notice.

## Sales
- `sale`: `patient_id` (or null), `date`, and `data` = `{lines: [{productId, description, quantity, unitPrice, unitCost}], discount, note, warrantyOf}`.
- `sale_progress`: the id is the sale's. `data` = `{status, laboratory, laboratoryCost, lens, treatments, promisedDate, dueDates: [{date, cents}], duePaid, note, cancelled: null | {date, restock: [productId]}}`. "Cancelado" is `cancelled`, not a status.
- `sale_return`: `sale_id`, `date`, `credited`, `products` = `[{productId, quantity}]`, `reason`.
- `return_review`: `id` is the return's, `data` = `{voided}`: what was said of a return that looked repeated.
- `payment`: `sale_id`, `method` and `fee` besides what it had; `patient_id` may be null if there is a sale. A refund has negative `cents`. The first payment of `createSale` has the id of the sale.
- `setting` `payment-fees`: `{"Efectivo": basis points, ...}`.
- Stock and balances are computed (`soldStock`, `balanceOf`, `overdueOf`); what is put back and what is credited never exceed what was sold, whatever two devices did.
- Saving twice: whatever adds a row takes the id the form created. Same data: success without writing. Other data: error.

## Appointments
- `appointment` `data` = `{patientId, date, start, minutes, reason, status, invite}`; it ends on its own day. There is no reference to the patient: the use case checks it.
- Only Programada and Atendida take up time (`takesTime`). Saving refuses an overlap when the time changes or is taken again; the ones a merge brings stay and are found with `overlapping`.

- Invitations: the event id is the appointment's without dashes. `invitation` = `appointment_id`, `sent`, `trying`, `different`: SHA-256 of date, start, minutes, time zone and email (`cancelled` for a cancelled event, '' for none). `trying` is written before asking Google. It only writes over an event that matches `sent` or `trying` of this device; anything else is "different" and needs `force`. The time zone is the store's saved one, read by the use cases: without it nothing is sent or written to Google and the appointment stays pending. `sent` = `unknown` (data replaced by a file) is pending: a matching event is noted without emailing, another one is "different", and with no event it is written. The store's name and address are not in the fingerprint. Screens send after saving only with permission already given, without waiting; Google's window opens only from a click on a button that says so.
- Google permissions (`core/google/auth.ts`): one token per sign-in, only in memory. A new one replaces those whose scopes it covers; a 401 forgets the ones of the scope that failed; locking forgets all.

## Cash
- `expense` `data` = `{date, category, description, supplier, amount, method, paidDate, affectsResult, fixedId, voided}`; `fixed_expense` `data` = `{category, description, amount, firstDay, lastDay}`. '' is absent.
- Expected cash (`expectedCash`): the last count of a day stands for the whole of that day, so the next one starts from it and adds only dates strictly after it. What is dated that day and recorded after the count is not added again.
- Closings (`closingOf`): computed on each read, never stored; a running period goes up to today. Cash is by payment date and method, without `cash_movement`. Result: a sale stays by its date even if cancelled later; the cancellation takes away what was left, on its own date. The laboratory cost goes by the sale date and stays when cancelled, because the laboratory charges anyway. Returns and cancellation of one sale are applied over its whole life before cutting to the period, so periods add up.

## Adding a table
1. A new migration at the end of `migrations.ts`, with its triggers, and its mirror in `schema.ts`. Never edit a published one.
2. Its entry in `TABLES`, in `src/modules/backup/repository.ts`, after the tables it refers to.
3. Its label in `src/modules/backup/screens/describe.ts` and, if whole, how a conflict shows it (`views` in `Shell`).
4. Tests: updating from the previous version, two devices, a failure halfway, and merging the same file twice.

## Adding a module
1. The folder with its four parts. Whole tables use `wholeTable`; totals are pure functions in `domain.ts`, never stored.
2. Its address in `src/app/routes.ts` and its page in `Shell`.
3. Screens read again when `version` changes: a merge brought data.
4. Its line in `MAP.md`.
