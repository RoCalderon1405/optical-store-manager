# Design of the rest of stage B, and of C, D and E

How the approved features of `PLAN.md` are built. If the code needs something different, say so and update this file.

## Shared rules for data
- Money in whole cents; quantities are whole numbers. Business dates are `YYYY-MM-DD` in the store's time zone; the clock is passed as a parameter.
- Two shapes of table, both `STRICT`, both numbered by triggers that respect `local.merging`:
  - **Whole:** `(id, data)` with `json_valid(data)`, edited and merged whole like `exam`. Key `<table>/<id>`, or `<table>/<parent>/<id>` when it belongs to something, as `exam/<patient_id>/<id>`. Never deleted; no id change. An edit compares with the value the form was opened with, as `updateExam` does.
  - **Append-only:** `UPDATE` and `DELETE` are refused by triggers, as in `payment`. The same id with different data stops the merge. They carry no mark, only advance the version.
- `src/modules/backup/` handles each shape once, from a list of tables; adding a table is adding it to the list plus its migration, its label in `describe.ts` and its conflict view.
- Data that comes from a file or another device may be invalid: parse it, never crash a list because of one row.
- Every total is computed from the rows by a pure function in `domain.ts`. No stored balances or stock.
- Each new table is tested with: update from the previous version, two devices, a failure halfway, and merging the same file twice.

## B. Google Drive (`src/core/google/`, `src/modules/backup/`)
- Sign-in by OAuth popup to our own page `/google.html` (token in the fragment, `state` verified). No Google script is loaded; the policy only opens `connect-src` to `https://www.googleapis.com`. The token lives only in memory. Client id from `VITE_GOOGLE_CLIENT_ID`; without it the screen says that Drive is not available yet.
- Scope `drive.file`. Files go in a visible folder "Gestor óptica". It implements the `Drive` type that `sync` already uses.
- Respaldo: "Conectar con Google", "Buscar cambios", comparison and question before updating, conflicts with the existing screen, date of the last backup. After a change it uploads by itself while the permission lasts.
- Three days with changes and without a backup: large warning. A manual file counts only when the person confirms that it was saved.

## C. Inventory and sales
- `product` (whole): sku, category, description, model, cost, price, minimum, active.
- `stock_movement` (append-only): product, quantity with sign, kind (Inicial, Entrada, Salida, Ajuste), date, unit cost, reason.
- `sale` (append-only: what was agreed): patient or none, date, lines (product or none, description, quantity, unit price, unit cost), discount, note, `warrantyOf` or none. A mistake is cancelled and recorded again.
- `sale_progress` (whole: what changes): status, laboratory, laboratory cost, lens, treatments, promised date, due dates with amounts, note, cancellation (date, whether each product goes back to stock).
- `sale_return` (append-only): sale, date, credited amount, products that go back to stock, reason.
- `return_review` (whole, id of the return, added 2026-12-28): whether a return that looked repeated is voided or distinct.
- `payment` gains sale, method and fee, and the patient becomes optional. A refund is a negative payment. The fee is computed and stored when charging, from the percentage of each method in Configuración.
- **Stock** = movements − lines of sales + what cancellations and returns put back. Selling writes no movement, so two devices that cancel the same sale cannot put the item back twice. Stock can become negative after a merge: it is shown as a warning, never blocked or hidden.
- **Balance** = total − returns − payments; a cancelled sale owes nothing, and what was paid is to be refunded. Overdue: what the schedule asked for by yesterday and has not been paid since it was set. Due dates schedule what is still owed, so what was paid before (kept as `duePaid`) does not count for them.
- **Folio**: `AAMMDD-XXXX` from the sale date and 20 bits of its id, so two offline devices practically never repeat it. It is for reading, never a key.
- A warranty is another sale at zero price, with its costs, linked to the original.
- PDF of the sales note and the laboratory order generated on the device. The laboratory order carries no phone; the note carries no prescription.
- Excel: the "Inventario" sheet is read on the device and shown as a report before saving: ready, doubtful (without SKU, repeated, without cost or price, stock that does not add up, already existing) and ignored rows. A price that is text is not guessed: it stays without price. Nothing is imported without confirming; importing twice does not duplicate. Its sales and expenses are not imported.

## D. Money and dashboard
- `expense` (whole): date, category, description, supplier, amount, method, paid date or none, whether it affects the result, `fixedId` or none, voided.
- `fixed_expense` (whole): category, description, monthly amount, first day, last day or none. A new amount closes one and opens another.
- Each day of a month takes `floor(m·d/n) − floor(m·(d−1)/n)`, so a month always adds up exactly.
- Paying a fixed expense is an expense with `fixedId`: it counts as cash and never again in the result.
- `cash_movement` (append-only): money put in or taken out of the drawer that is neither a sale nor an expense.
- `cash_count` (append-only): date, moment, counted, expected, note. Expected = last count of an earlier day + cash in − cash out since then. The last one of the day counts.
- **Cash** of a period: payments received minus fees, minus paid expenses, by payment date and method. **Result**: sales by their date − returns and cancellations by theirs − cost of products and laboratory − fees − expenses that affect it − share of fixed ones. Always shown apart, with their lines.
- Weekly closing from Monday to Sunday, and monthly. They are computed, not stored.
- Dashboard: as listed in the plan, each figure from the same function as its list or closing.

## E. Calendar
- `appointment` (whole): patient, date, start, minutes, reason, status (Programada, Atendida, No asistió, Cancelada), whether to invite.
- Day and week views. Overlaps are refused when saving; those that appear after a merge are shown as a warning.
- Google event with an id derived from the appointment id, and compared before writing: retries and two devices do not repeat invitations. What was sent is noted in a local table that is not merged. Offline or without permission it stays pending and visible.
- The event says only store, date, time and address: neither the reason nor the patient's name. The store address is added to Configuración.
- Without email: WhatsApp message. Without permission: link to Google Calendar already filled in.
