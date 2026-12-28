# Manager for small optical stores

Installable web app used by a single person per store. Data lives on the device and is backed up, encrypted, to their Google Drive. Rules common to all projects are in `../AGENTS.md`.

Phase 1, a cloud version, was removed; it stays in git under the tag `version-nube`. Do not bring its server back.

## Language
- Everything internal in English: code, folders, comments, tests, docs, agents and commits.
- Text seen by the store or its patients in Mexican Spanish.
- Reply to the owner in Spanish.

## Before working
1. `docs/STATUS.md`: where we are and the next step.
2. `docs/PLAN.md`: only the section about what is going to be done.
3. `docs/DECISIONS.md`: before proposing a change of direction. Do not reopen decisions without a new reason.
4. `docs/MAP.md`: which files correspond to each function.

When finished, update `STATUS.md` and, if applicable, `DECISIONS.md` and `MAP.md`.

## Focus
- Work only on "Next step" in `STATUS.md`. If the owner asks for something else, say in one line how it affects the plan and confirm before changing direction.
- Write new ideas and improvements under "Later ideas" in `STATUS.md`; do not build them at that moment.
- Hooks in `.claude/hooks/focus.mjs` show the next step and block edits that drift. If one blocks you, follow its message; do not work around it from the terminal.

## Architecture
- `src/modules/<module>/`: `domain.ts` (pure rules), `use-cases.ts` (actions; receive what they need as parameters), `repository.ts` (the only one that queries the database) and `screens/`.
- `src/core/`: the only database connection, migrations, encryption, session and Google. `src/common/`: components and utilities.
- Dependencies point inwards. A module does not use another module's internal files.
- Reuse before creating. No interfaces, layers or dependencies "just in case".

## Rules that are never broken
- **Never lose data:** local copy before importing, updating or migrating. An operation finishes completely or changes nothing.
- **Money and stock:** whole cents. Payments and movements are append-only; they are corrected with another movement. Business dates in the store's time zone.
- **Backup:** always encrypted. Compare by version history, not only by time.
- **Privacy:** no health data in emails, invitations, URLs or logs. Tests only with fictional people. Real data, backups and keys stay out of git.
- **Updates:** a published migration is never edited; it is tested from the previous version.

## Requires the owner's authorization
Publishing, changing DNS, spending, connecting their Google account, using real data or widening the scope. The private repository `optical-store-manager` is already authorized.

## Checks
- `npm run check`: lint, types, tests and hooks.
- `npm run test:e2e`: full flow in Edge, desktop and phone. Screenshots in `test-results/capturas/`.
- `npm run test:browser`: data, encryption and merging in Edge.
- How much to run (approved by the owner, 2026-12-26):
  - While working: only the test of what is being changed.
  - When finishing a task: `npm run check`, the build, and the e2e and browser files of the parts it touches. Money, backup and merging are always tested when touched. Do not repeat what passed unless its code changed.
  - When closing a stage: everything, once, on GitHub. Open the pull request then, not before.
- Quiet output: send every run to a log outside the repository and look only at the exit code (`npm run test:e2e -- --reporter=dot > <log> 2>&1`). 0: do not open the log. Otherwise read only the failures in it. Never pipe to `tail`: it hides the exit code.

## Ponytail
Load the `ponytail` skill (full level) before writing or reviewing code: the smallest change that solves the whole task. It does not cut tests, validation, security, accessibility or data protection.

## Agents
`orchestrator` (Sonnet) plans, codes and tests. `planner` (Opus) plans only hard tasks and `reviewer` (Opus) reviews at the close of each stage; both are read-only. `developer` (Sonnet) is only for independent work in another worktree.
