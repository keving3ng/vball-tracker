# Feature map

Every page, what it is for, and the API routes it calls. `npm run proof` screenshots each
one (file names in brackets) against fake Partiful data; see `scripts/proof/`.

| Page | What it does | API |
| --- | --- | --- |
| `/` Dashboard [01] | Upcoming and past runs (vball-titled Partiful events Kevin owns, plus manual runs), paid counts, outstanding total, "New Run", per-run "Sync". Cancelled / not-hosting runs hidden behind a toggle. | `GET /api/runs`, `GET /api/players`, `POST /api/runs/[id]/sync`, `POST /api/runs` |
| `/runs/[id]` Run detail, Guest List tab [02, 04, 05] | Guest list from Partiful (GOING / MAYBE / DECLINED, +1s), mark paid, add guest or +1, hosting toggle, copy reminder, notes, payment history, prev/next run. | `GET/PATCH /api/runs/[id]`, `POST /api/runs/[id]/sync`, `/api/runs/[id]/guests`, `/api/runs/[id]/plus-one`, `/api/runs/[id]/audit-log` |
| `/runs/[id]` Payments tab [03] | Run cost ÷ split (split = GOING headcount from sync), cost presets, host, per-guest owed and paid. Hidden for not-hosting runs. | `PATCH /api/runs/[id]`, `POST /api/runs/[id]/payments`, `/api/settings?key=costPresets` |
| `/reconcile` Payments reconciliation [06] | Paste a bank log or import Gmail Interac receipts; matches senders to players and proposes which runs each payment covers. Nothing is marked paid until approved. | `/api/reconcile`, `/api/gmail/*` |
| `/players` Players [07] | Every player: runs attended, last attended, balance owed or credit, copy reminder. | `GET /api/players` |
| `/players/[id]` Player detail [08] | Rename, notes, streaks, total paid, per-run owed/paid with mark paid, merge duplicate players. | `/api/players/[id]`, `/api/players/[id]/merge` |
| `/calendar` Calendar [09] | Runs laid out by month. | `GET /api/runs` |
| `/audit-log` Audit log [10] | Every payment marked paid or unpaid, newest first. | `GET /api/audit-log` |
| `/readyz` Readiness | JSON health check (SQLite integrity + foreign keys + tables exist, Gmail key length). Keg's health path. | — |
