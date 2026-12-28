# Plan: manager for small optical stores

Approved on 2026-12-22. "You" is the owner of the project. Progress is in `STATUS.md`.

## Context
Your decisions: it is used by **a single person**, data lives **in the application**, the backup goes to **their Google Drive** as in WhatsApp, and it is sold for **a one-time payment** to small shops. It must handle inventory, sales, installments, a dashboard and a calendar that invites the patient by email.

It replaces the previous plans. Roles, staff and the phase 1 server are removed.

## How it works
**App.** An installable web app for Android, iPhone and computer, with a single codebase. It works offline; it only needs internet to install, update, back up and invite. It is published as static files on Cloudflare, for free.

**Data.** SQLite database on the device, with persistent storage. On iPhone it requires installation before capturing data, because there the browser and the installed app store data separately.

**Access.** An email and a password, stored on the device. A recovery code is given at the start, because without a server there is no way to reset by email. The access code by email remains only in the archived version.

### Backup to Google Drive
1. You connect your Google account once. The app can only see the files it creates itself.
2. After each change it uploads an **encrypted** file to a visible folder, "Gestor óptica". It keeps the last 7 days.
3. When opening on the other device, it compares versions: *"Hay datos más nuevos del celular, de hoy a las 6:40 p. m. ¿Actualizar?"*

| Situation | What it does |
|---|---|
| Drive is newer and there were no changes here | Offers to update |
| This device is newer | Uploads the backup |
| Both changed | Warns and **merges**; if the same value changed in both, shows both to choose from |

- Before updating it saves a local copy to undo.
- The comparison uses the version history, not only the time, because clocks can be wrong.
- Payments and stock movements are only added, never edited; merging does not alter money.
- The file can also be exported and imported by hand, without Google.
- The file opens with your password or with the recovery code. **If you lose both, the backup cannot be opened.**

**Google's limit:** without a server, the permission is short-lived and renewing it needs a tap from you. So on opening, a **"Buscar cambios"** button may appear instead of it happening on its own. If 3 days have passed without a backup, the app shows a large warning.

### Calendar and invitations
- Agenda by day and week, without overlaps, inside the app and offline.
- When saving an appointment with an email, the event is created in **your Google Calendar** and Google sends the invitation to the patient. Moving or cancelling the appointment notifies them.
- Without an email, it is shared by WhatsApp. Offline, the invitation waits and is sent later.
- The invitation only states store, date, time and address; nothing about health.
- **To sell the app:** creating events may require Google to verify the application. Unverified, it shows a warning and allows up to 100 users. For pluslens it is not a problem; the process is done before distributing. Meanwhile there is an alternative without permissions: opening Google Calendar with the appointment already filled in.

## Features
**Patients:** name, phone, email, date of birth, and guardian if underage. Remote registration: you share a link, the patient fills in a page, sends it to you by WhatsApp and you paste it into the app.

**Exam** (several per patient): date, visual acuity, sphere, cylinder, axis and addition per eye, pupillary distance and notes.

**Inventory:** new items, restocking, losses, adjustments and a minimum alert. Your Excel is imported with a prior report of doubtful rows; the original is not touched.

**Sales and orders:** frame from inventory, the customer's own, or lenses only; lens, treatments, laboratory, cost and notes. Statuses: Solicitado, En proceso, Listo, Entregado, Cancelado. Sales note and laboratory order in PDF. Returns and warranties.

**Installments:** any number of payments, balance, due dates and a list of overdue ones. Fee per payment method.

**Expenses and closings:** variable, and fixed ones spread by day; weekly (Monday to Sunday) and monthly closing, with **cash** and **result** kept separate, and a cash count.

**Dashboard** (home screen): today's appointments, jobs to deliver, collected today and this week, outstanding and overdue balances, month's result, low stock and backup status.

**Brand:** name, logo and colors from the logo. The installed icon will be the same for all stores.

**Postponed:** the privacy notice, pending before using real patients because a prescription is health data.

## Stack and architecture
React 19, Vite, Tailwind 4, SQLite WASM with Drizzle, native browser encryption, Google Drive and Calendar APIs, Vitest and Playwright.

```
src/modules/<module>/   access, store, patients, exams, inventory, sales,
                        expenses, closings, appointments, dashboard, backup
  domain.ts         pure rules
  use-cases.ts      what the app does; receives what it needs as parameters
  repository.ts     the only place in the module that queries the database
  screens/
src/core/           single connection, migrations, encryption, session, Google
src/common/         components and utilities
src/registration/   patient page, without access to the database
```
Dependencies point inwards; a module does not use another module's internal files; no interfaces "just in case". Money in whole cents and UUID identifiers.

**Reused from phase 1:** `src/shared/palette.ts`, `src/shared/validation.ts`, `src/app/image.ts`, patient and settings screens, and the useful tables. **Removed:** `src/server/`, Better Auth, Hono, D1 and Resend; they stay in git under the tag `version-nube`.

## Quality, memory and agents
- **Repeated code:** `fallow` detects duplicates, dead code and layer violations (if it fails on Windows: `jscpd` and `dependency-cruiser`). It runs when Claude finishes with changes in `src/`, before `git push` and on every pull request. Claude fixes what it detects.
- **Memory:** `docs/MAP.md` (function → files, tables and tests) and `docs/DECISIONS.md`, with an automatic check that fails if the map becomes outdated. OpenSpec is tried in stage B with the Drive backup.
- **Agents:** `orchestrator` plans, codes and tests; `planner` plans hard tasks; `reviewer` reviews at the close of each stage; `developer` only for independent work in another worktree.
- **Private repository** `optical-store-manager`, branches with pull requests and **CI** (lint, types, architecture, tests, build and full flow). **CD** with a manual button, from the first release.

## Stages
Each one ends with something you can try.

| Stage | Content |
|---|---|
| **A. Base** | Save phase 1, repository and CI. **Technical proof** of local database, encryption and sync, with a simulated Drive. **6 design proposals** to choose from |
| **B. Patients and backup** | Architecture, hooks and map; access, brand, patients, exams, registration by WhatsApp; Drive backup and manual file |
| **C. Inventory and sales** | Import Excel, stock, orders, installments, PDF, warranties |
| **D. Money and dashboard** | Expenses, closings, cash count and dashboard |
| **E. Calendar** | Agenda and invitations |
| **F. Real use** | A month at pluslens; then one trusted store |
| **G. Selling** (authorized separately) | Activation code, Google verification, neutral name and domain |

If the stage A technical proof fails in something important, I stop and explain it to you before continuing.

**Design proposals:** Editorial, Mostrador, Agenda primero, Lista y ficha, Tablero and Cinematográfica. Each with dashboard, patients and patient record, on phone and computer, with the pluslens logo and a fictional one. Skills to install: `frontend-design` and `web-design-guidelines`; both pass the audits.

## What I will need from you
- Choose a design at the end of stage A.
- For B: create a free Google Cloud project with your account (I guide you) and authorize the first release. Google needs a real address to test on your devices.
- For C and D: corrected data from the Excel, fixed expenses and the terminal fee.

## Verification
- **Data:** persists after closing, offline and after updating from a previous version.
- **Backup:** two simulated devices in each case of the table; interrupted upload, fast clock, wrong password, damaged file or file from another store. A payment is never lost or duplicated.
- **Money:** weeks spanning two months, installments, fees, refunds, warranties and fixed expenses without duplicates. Compare November with the Excel and explain every difference.
- **Dashboard:** every figure matches its closing or list.
- **Appointments:** create, move and cancel; without email; offline; without duplicate invitations.
- **Hooks:** a duplicate, a second connection and a module missing from the map, planted on purpose, must be detected.
- **Real, with your account:** Drive and Calendar on an Android, an iPhone if you use one, and a computer. On iPhone, connecting Google from an installed app may cause problems; it is tested before promising it.
- **Full flow** on desktop and phone, with AA contrast and keyboard use.
