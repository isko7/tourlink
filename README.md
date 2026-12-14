# TourLink

Shared platform for several travel agencies: each agency uploads **its own** rooming list, APIS list and excursion sign-ups, in **its own** format (Word, Excel, CSV, PDF, scan). TourLink reads the files, matches travelers and produces documents **merged into a single format**, per trip. No more double entry.

The user interface is in French (it is used by French agencies); the code and documentation are in English.

## Features

| | |
|---|---|
| **Trips** | Created by *master* agencies: destination, reference, dates, number of seats (unlimited when empty: "X / ∞"), participating agencies, status. |
| **Rooming list** | Per-agency import by drag & drop or file picker (the uploaded file replaces that agency's rooms; travelers missing from the file are never deleted, they stay in the trip without a room, and a tour leader keeps their room); departure city chosen in the import dialog; manual room entry; sale status (confirmed / request / option); tour leader. |
| **APIS** | Per-agency import, automatic matching with existing travelers (tolerant to case, accents, hyphens and word order), completeness and document validity checks (6 months after return). |
| **Excursions** | Created by masters; each agency signs up its clients manually or by importing its list. |
| **Merged exports** | Rooming list as **Word / PDF / Excel** (per-agency colors, legend, automatic departure column); APIS as **Excel / CSV / PDF**; excursions **one at a time or all at once** (one sheet or page per excursion). |
| **Permissions** | Super admin, master agencies (managers of the trips they create), participating agencies; admins and users per agency. A non-managing agency only sees its own clients and the trip's overall fill rate (X / max). |
| **History** | Every import is logged (file, agency, user, created / updated / deleted, warnings). |
| **UI** | Next.js + Tailwind, light / dark theme (follows the system by default, toggle in the menu bar). |

### Roles

Only the super admin creates or deletes agencies and grants an agency the right to create trips ("master"). The master status is visible to the super admin only. Agency admins edit their own agency (name, label, color, usual departure city); the trip-creation right is shown to them read-only and is never taken from their form.

A master agency manages **only the trips it created**: there it sees every client and edits the trip, its agencies and its excursions. On any other trip it is a regular participant. Every trip shows which agency created it, and master agencies can narrow the trip list to the ones they created.

On a trip it does not manage, an agency sees every traveler's name, room, departure and excursions, but other agencies' identity details (birth date and place, nationality, maiden name, identity document, notes) are masked on the server: filled values show as "•••", empty ones stay empty.

| Action | Super admin | Creating agency (on its trip) | Any other participating agency |
|---|:-:|:-:|:-:|
| Create / delete agencies, grant the trip-creation right | ✓ | | |
| Edit its own agency | | admin | admin |
| Manage users | all | admin: own agency | admin: own agency |
| Create a trip | ✓ (picks the creating agency) | if allowed to create trips | |
| Edit the trip, its agencies and excursions | ✓ | ✓ | |
| See the trip | all | ✓ | when linked to it |
| See travelers, rooms, departures, excursions | all | all | all |
| See identity details | all | all | its own clients only |
| Import a file | on behalf of the chosen agency | on its own behalf | on its own behalf |
| Manual entry (traveler, room) | for the chosen agency | attached to its agency | attached to its agency |
| Edit / delete rows, excursion sign-ups | all | all | its own |
| Rooming list and excursion exports | whole trip | whole trip | whole trip |
| APIS export | whole trip | whole trip | its own clients |

When a trip is created, every active agency is checked as a participant by default. The departure column of the rooming list appears automatically as soon as travelers leave from at least two different cities.

## Architecture

- **Next.js 16 (App Router) + Tailwind CSS 4**, TypeScript; server actions and API routes in the same app.
- **PostgreSQL** via **Drizzle ORM** (`postgres.js`). Local or external database (Neon, Supabase, RDS…), compatible with transaction-mode poolers. Indexes on `(trip_id, agency_id)` and on the matching key; paginated lists.
- **Document reading** (`src/lib/parsing`):
  1. *Extraction*: Word (.docx XML, tables and paragraphs in order), Excel (`exceljs`), CSV (UTF-8 or Windows-1252, delimiter detection), PDF (`pdf.js` with positions: lines and columns rebuilt, multi-line cells).
  2. *Heuristics*: Single / Double / Twin sections, one line = one room, titles, separators (",", "et", "avec", "+", "|"), birth dates on the next line, stated totals used as a check, column header recognition (about a hundred French synonyms: "DT NAISS", "N° CNI OU PPT", "Nom JF"…).
  3. *Free OCR* for scanned PDFs and photos: Tesseract (WebAssembly, bundled French model, no external service). Pages rendered at 180 dpi, photos denoised; recognized words go through the same readers as native PDF text. Tolerant to reading errors: misspelled headers, columns whose header vanished (inferred from content: dates, document numbers, gender), common confusions in French passport numbers (Z/2, O/0…). Roughly 1–2 s per page.
  4. *AI reading* (optional, Claude): last resort when an API key is configured and the previous steps did not find everyone, or on demand.
  5. *Editable preview* before writing: new, updated, deleted rows and warnings (e.g. gender inconsistent with the title).
- **Matching** (`src/lib/import/plan.ts`): normalized last + first name (accents, hyphens, word order), then partial name with a single candidate, then last name + birth date. Single transaction and per-trip lock on write.
- **Exports** (`src/lib/export`): one shared model, then `docx` (Word), `pdfmake` (PDF, standard fonts: a few milliseconds), `exceljs` (Excel).
- **Authentication**: database sessions (random token, only its SHA-256 is stored), `httpOnly` cookie, `bcrypt` passwords. Permissions checked on every page, action and route.

On the provided sample files (4 rooming lists, 4 APIS lists, 1 excursion, 4 different formats), all 9 files are read without AI in 15–350 ms each, and the merged documents match the expected references (merged APIS identical cell by cell). The same documents converted to image-only scans are read back by OCR in 1–2 s per page with the same result.

## Getting started

Requirements: Node.js 20+, PostgreSQL 14+ (or Docker).

```bash
cp .env.example .env.local          # then fill in the variables
docker compose up -d db             # or use your own PostgreSQL (DATABASE_URL)
npm install
npm run db:migrate                  # creates the tables
npm run db:seed                     # creates the super admin (SEED_SUPERADMIN_*)
npm run dev                         # http://localhost:3000
```

`npm run db:seed -- --demo` also adds 4 demo agencies (2 masters, 2 partners) with the accounts `admin@<agency>.demo` and `agent@<agency>.demo` (password: `SEED_DEMO_PASSWORD`, default `Demo-TourLink-2026`). Do not use in production.

### Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. |
| `DATABASE_POOL_SIZE` | Pool size (default 10). |
| `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD` | Super admin account created by `db:seed`. |
| `ANTHROPIC_API_KEY` | Enables AI reading as a last resort. Optional: scans and photos are already read by the free OCR. |
| `ANTHROPIC_MODEL` | Model used for AI reading (default `claude-opus-5-5`). |
| `MAX_UPLOAD_MB` | Max size of an imported file (default 4, imposed by Vercel). |
| `DATA_RETENTION_MONTHS` | Months after a trip's return date before travelers' identity details are wiped (default 3). |
| `CRON_SECRET` | Secret Vercel Cron sends to the daily retention job (`/api/cron/purge`). Required on Vercel. |

### Scripts

| Command | |
|---|---|
| `npm run dev` / `build` / `start` | Development, build and production server. |
| `npm test` | Tests (normalization, reading, matching, exports). |
| `npm run typecheck` / `lint` | TypeScript and ESLint checks. |
| `npm run db:generate` | Generates a migration after editing `src/db/schema.ts`. |
| `npm run db:migrate` / `db:seed` / `db:studio` | Migrations, initial data, database browser. |
| `npm run db:purge` | Runs the GDPR retention job by hand. |

## Deployment (Vercel) and dev / prod environments

Two environments, each with **its own database**:

| | Git branch | Vercel | Database |
|---|---|---|---|
| **Production** | `main` | *Production* environment (your domain) | production database |
| **Development / staging** | `dev` | *Preview* environment of the `dev` branch (fixed URL, e.g. `dev.your-domain.com`) | development database (Neon branch) |

Other branches and pull requests also get a preview URL on the development database.

One-time setup:
1. Import the repository into Vercel (Next.js is detected; `vercel.json` is provided).
2. **Storage → Neon** (Vercel Marketplace): create the production database **in the Frankfurt region (`aws-eu-central-1`)**, then a Neon branch for development. Vercel functions also run in Frankfurt (`regions: ["fra1"]` in `vercel.json`): minimal latency and data (passports) hosted in the EU.
3. **Settings → Environment Variables**:
   - `DATABASE_URL`: *pooled* URL of the production database, checked for **Production** only; URL of the dev branch, checked for **Preview**;
   - `ANTHROPIC_API_KEY` (and `ANTHROPIC_MODEL` if needed): Production and Preview;
   - `MAX_UPLOAD_MB=4`;
   - `CRON_SECRET`: a long random string (Production and Preview), required by the daily retention job.
4. **Settings → Domains**: your domain on `main`, a subdomain (e.g. `dev.`) attached to the `dev` branch.
5. Create the super admin of each database from your machine:
   `DATABASE_URL=<url> SEED_SUPERADMIN_EMAIL=... SEED_SUPERADMIN_PASSWORD=... npm run db:seed`

After that, every `git push` deploys automatically, and **migrations are applied to the matching environment's database before the build** (`vercel.json`: `npm run db:migrate && npm run build`). Suggested flow: work on `dev` (or feature branches merged into `dev`), validate on the dev URL, then merge `dev` into `main` to release.

Vercel constraints handled:
- requests capped at 4.5 MB: imports limited to 4 MB per file (explicit message above that);
- the analysis route gets 300 s (AI reading of large documents);
- `secure` session cookies in production (HTTPS provided by Vercel).

## Personal data (GDPR)

- Hosting in the EU (Neon in Frankfurt, Vercel functions in `fra1`); original files are never stored; OCR runs inside the app.
- Other agencies' identity details are masked on the server (see Roles).
- **Retention**: a daily Vercel Cron job (`vercel.json` → `/api/cron/purge`, protected by `CRON_SECRET`) wipes travelers' identity details (birth date and place, nationality, maiden name, identity document, notes) `DATA_RETENTION_MONTHS` months after the trip's return date. Names, rooms and excursion sign-ups are kept. The trip screen shows the planned or completed purge date.
- **Sign-in throttling**: 5 failed attempts for one email, or 20 from one IP, within 15 minutes block further attempts for 15 minutes.
- Passwords are hashed with bcrypt; sessions are random tokens stored as SHA-256 hashes.
- AI reading (optional) sends the document to Anthropic: disclose it to agencies or leave it disabled.

## Project structure

```
src/
  app/                     pages (login, trips, administration) and API routes (import, export)
  components/              UI (trip workspace, import dialogs, administration, theme)
  db/                      Drizzle schema and connection
  lib/
    auth/                  sessions, passwords, permissions
    actions/               server actions (trips, travelers, rooms, excursions, administration)
    parsing/               extraction and reading of agency files (+ OCR, AI reading)
    import/                matching and writing imports
    export/                models and Word / PDF / Excel / CSV generators
drizzle/                   SQL migrations
scripts/                   migration and initial data
tests/                     automated tests (synthetic data)
```

## Supporting a new agency format

Usually nothing to do: column headers and "one line per room" layouts are recognized automatically. If an agency uses an unknown header label, add it to the `HEADER_RULES` synonyms (`src/lib/parsing/tabular.ts`) together with a test in `tests/heuristics.test.ts`. For truly unusual layouts, AI reading takes over.

## Known limitations

- Legacy binary `.doc` and `.xls` files are not read: save them as `.docx` / `.xlsx` (or PDF).
- OCR: handwriting is not read; photos must be sharp and roughly straight (a 300 dpi scan gives the best results). Values read by OCR should be checked in the preview.
- Original files are not stored: only the extracted data and the import history are kept.
- Files are limited to 4 MB per import (Vercel limit).
