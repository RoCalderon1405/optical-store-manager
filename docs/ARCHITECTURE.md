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
- Known exception: `exams` reads the birth date from the `patient` table.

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
| Whole | `exam` | the whole `data` value | with `wholeTable`, against the value that was opened |
| Append-only | `payment` | rows are added; the same id with other data stops the merge | never; corrected with another row |

Triggers number every write per device, and merging compares those numbers, never clocks. If what a form opened is no longer what is stored, `StaleError` stops the save and the screen shows the notice.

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
