# Progress & change log

What has changed, what was verified, what is pending. The module checklist is in [PLAN.md](./PLAN.md).

## Status at a glance

| # | Module | Status |
|---|---|---|
| 0 | Plan, scaffold, tooling | 🟢 Done |
| 1 | Core platform (tenancy & RLS, auth, access, approvals, audit, i18n, design system, shells) | 🟢 Done & verified |
| 2 | Platform console | 🟢 Done & verified |
| 3 | Organisation setup (checklist, profile, sections, posts, users & roles, settings, audit) + setup guide | 🟢 Done & verified |
| 4 | Employee master | 🟢 Done & verified (overview, leave and payslip tabs come with their modules) |
| 5 | Attendance & holidays | 🟢 Done & verified |
| 6 | Leave | 🟢 Done & verified |
| 7 | Payroll (rates & rules, monthly run, bank file, payslips) | 🟢 Done & verified |
| 8 | Pay changes, arrears, loans; suspensions, leaving service & settlement | 🟢 Done & verified |
| 9 | Statutory & tax (TDS, declarations, 24Q, Form 16, GPF, NPS, EPF, ESIC, calendar) | 🟢 Done & verified |
| 10 | Pension (pensioners, bills, life certificates, cases & PPO) | 🟢 Done & verified |
| 11 | Recruitment & onboarding | 🟢 Done & verified |
| 12 | Reports & dashboards (+ employee overview) | 🟢 Done & verified |
| 13 | Ask AI | 🟢 Done & verified |

🟢 Done & verified · 🟡 In progress · ⚪ Pending

---

## Decisions

| Decision | Why |
|---|---|
| **Pooled tenancy** (shared schema, `tenantId` everywhere), client resolved per tenant | Cheapest to run and upgrade; one function to route a large tenant to its own database later |
| **Row-level security + scoped client** (two walls) | RLS holds even if a query forgets its filter; the client's own filter holds even on a misconfigured role. Both are tested separately |
| `tenantId` defaults from `current_setting('app.tenant_id')` | Nested and bulk writes can never forget it; `WITH CHECK` refuses another tenant's id |
| Sessions bound to a tenant; separate platform sessions | Nothing a browser sends can change the organisation |
| HKDF per-tenant keys for Aadhaar / PAN / bank and duplicate hashes | A copied value is unreadable in another organisation; hashes reveal nothing across organisations |
| Modules per tenant narrow the access matrix | One place decides; menus, pages and APIs all follow |
| Starter packs as code (`src/platform/packs`), run in the provisioning transaction | A new organisation works from its first minute; all values stay editable |
| Setup checklist worked out from data | It can never claim a step is done when it is not |
| Same dependency versions as the original | Known to work together (Next 16.4.2, Prisma 7.10.1, React 19.2) |
| Payroll, statutory and pension ported **together** (Modules 7–10) | The pay engine, TDS projection, GPF posting, settlements and the pension bill call each other; porting them one by one would have meant stubs in the engine |
| Signing codes tied to the item (`core/auth/sign.ts`) | A code sent for one pay bill cannot approve another; OTP limits count per purpose, so signing never blocks sign-in |
| Generated files are StoredFiles + a FileRecord register (`core/files`) | Same organisation wall as every upload; maker-checker release before download |
| Fewer round trips, not a weaker wall (`core/tenancy/pool.ts`) | The tenant setting stays transaction-local (safe behind a pooler); the pool fuses BEGIN with it. Pipelining and unawaited read-only COMMITs are opt-in (`DB_PIPELINE=1`) after they drained the pool on Vercel + Neon |
| Cache only Home's figures and the inbox badge, per person, cleared by any change (`core/cache.ts`) | The slow, repeated reads; every list and form still reads live, so nothing a person just did can look undone |

## Change log (newest first)

### 2026-12-11 — Fix: making a bill's files on Vercel ("ENOENT: mkdir '/var/task/storage'")
- Working out and paying a bill on Vercel failed when its file was saved: `STORAGE_DRIVER=disk` was set there (it is
  the value in `.env.example`) and Vercel's disk is read-only. On Vercel files now always go to the database,
  whatever `STORAGE_DRIVER` says, with a warning in the log (`storageDriver` in `core/storage.ts`, unit-tested).
  `.env.example` and the setup guide say to leave it out on Vercel.
- Checked by running the app as on Vercel with `STORAGE_DRIVER=disk`: a pension bill went to PAID and its bank file
  was saved in the database.

### 2026-12-01 — Fix: dead connections on Vercel (pages hanging 300 s, "not queryable", pool timeouts, P2028)
- The logs showed one chain: a connection broke ("Client has encountered a connection error and is not
  queryable"), requests then waited on connections that never answered (Vercel's 300-second timeout), the pool ran
  dry ("timeout exceeded when trying to connect") and the background pension jobs could not start (P2028). A Vercel
  instance is frozen between requests and its open connections can die silently meanwhile.
- `@vercel/functions` `attachDatabasePool` (Vercel's fix for pools in Fluid compute) keeps the instance awake until
  idle connections are closed; on Vercel idle connections go after 5 s and each is replaced after 5 minutes.
- Every statement has a deadline (`DB_QUERY_TIMEOUT_MS`, 60 s): past it the connection is closed, the request fails
  and the pool drops it (`withDeadline` in `core/tenancy/pool.ts`, unit-tested).
- Checked through a proxy that silently swallows traffic: with the deadline, pages failed after it and every page
  worked again the moment the link came back; without it, a page hung until the client gave up.

### 2026-11-29 — Clear message when saved bank / PAN / Aadhaar numbers cannot be decrypted
- On Vercel, approving a payment and making the bank file failed with a bare 500 for every pay group and pension.
  Reproduced locally by running the app with a different `DATA_ENCRYPTION_KEY` from the one the data was saved
  with: exactly that 500, the log saying *"Unsupported state or unable to authenticate data"* — the bank file is the
  first step that decrypts account numbers. The likely cause on the deployment is a seed run with one key and the app
  running with another.
- `decryptWith` now throws a `DecryptError`; the bank file names the person (*"The bank account of {code} cannot be
  read …"*, `payroll.errors.bankUnreadable`) and every other API answers `key_mismatch` with `errors.keyMismatch`
  instead of "Something went wrong". Setup guide A3: use the same three keys wherever the database is used.

### 2026-11-28 — Fix: "timeout exceeded when trying to connect" on Vercel + Neon after the speed work
- On the deployment the pool ran out of connections: some were left waiting and never came back. The two new
  protocol tricks of the speed work — pg's pipeline mode and not waiting for a read-only COMMIT — are the only part
  that changes how connections are used, so both are now off by default (`DB_PIPELINE=1` turns them on, documented
  as only for a long-running server). They could not be reproduced locally (600 page loads, 30 at a time, both
  straight to PostgreSQL over SSL and through PgBouncer with SSL in transaction mode, all fine), so the safe side
  was chosen.
- Pool connections use TCP keep-alive, so one that died while a serverless instance was frozen is noticed instead of
  waited on.
- Kept: BEGIN sent with the organisation setting (an ordinary single message), `relationJoins`, the one-query
  sign-in check, settings once per page, Home cached and streamed. A read is three round trips instead of four.

### 2026-11-26 — Faster pages: one round trip per read, fewer queries, Home cached and streamed
- Measured first: behind a simulated 50 ms link to the database every page paid about 13 round trips before showing
  anything (each query was BEGIN, set the organisation, the query, COMMIT — four trips), and Home ran about 50 queries.
- The pool (`core/tenancy/pool.ts`) sends BEGIN together with the organisation setting, pipelines the query behind it
  (pg's pipeline mode; `DB_PIPELINE=0` turns it off) and does not wait for the COMMIT of a transaction that only
  read: a read is one round trip instead of four. Writes still wait for their COMMIT. Unit-tested
  (`tests/unit/pool.test.ts`); the whole suite also passes through PgBouncer in transaction mode with 3 server
  connections, and a new isolation test reads two organisations 300 times at once.
- Prisma `relationJoins`: an `include` is one query instead of one per relation. The sign-in check reads the login,
  its employee record and pension in one query beside the organisation and the settings; all settings are read once
  per page (`requestSettings`) instead of once per key.
- Home streams (the greeting and quick actions at once, the figures as they are ready) and its figures, to-do list,
  panel, setup progress and the inbox badge are cached per person for up to a minute (`core/cache.ts`, Next's
  `unstable_cache`), thrown away by `orgChanged()` after every successful change through the API — checked in a
  browser: a new section shows on Home at once. The daily jobs moved out of the to-do list (`startDailyJobs`).
- The statutory calendar reads its rules and bills side by side.
- Result at 50 ms per round trip: Home 1.87 s → 0.14 s (0.47 s on the first visit after a change), simple pages
  0.70 s → 0.12 s, the heaviest (Statutory, Attendance, Payroll, Recruitment) about 1 s → 0.32 s. Setup guide: put
  the app in the database's region (Vercel Function Region), Neon's sleep, `DB_PIPELINE`.

### 2026-11-24 — Fix: "Unable to start a transaction in the given time" (P2028) on Neon
- Every query runs in a short transaction (it sets the organisation for row-level security); those used Prisma's
  2-second wait for a connection, too short for a serverless database waking up or a page that fires many queries at
  once. All transactions now wait up to `DB_TX_MAX_WAIT_MS` (20 s), the pool waits `DB_CONNECT_TIMEOUT_MS` for a
  connection, and idle connections are released (`DB_IDLE_TIMEOUT_MS`) so the database can sleep.
- Home's daily jobs (people leaving the rolls, filing reminders, pension jobs) ran on nearly every visit on a serverless
  host (each cold start is a new process) and all at once; they now run once a day per organisation, recorded in the
  database (`core/daily.ts`), one after another.
- Reproduced with a pool of 2 and two long transactions: before, 20 of 20 waiting reads failed with P2028; after,
  none. Setup guide: a section on hosting on Neon (pooled and direct addresses, region, settings).

### 2026-11-23 — Help Centre (/help) ✅
- An interactive question-and-answer guide for people who have never used an HR and payroll system: about 105
  questions in 14 topics (getting started, organisation, users and permissions, employees, attendance, leave, pay
  rules, payroll, tax, pension, hiring, reports and Ask, self-service, troubleshooting), each with a plain answer,
  numbered steps, a tip, who does it, an "Open this screen" button and related questions.
- The first page holds the index of every question, the 14 topics, and a 13-step first-day path to the first salary
  that a reader ticks off (kept on their device). Live search (press "/"), links to any answer (/help#q-…), open all
  and print, English and Hindi, light and dark, phone layout.
- Public: a new organisation can read it before its first sign-in. Linked from every sign-in page, the top bar and the
  Setup checklist. Content is data (`modules/help/guide.ts` + `help` in the dictionaries); a test checks that every
  question has its words in both languages, the declared number of steps, and links only to screens that exist.
- New with it: Settings → Document types (the original's card), so the guide's answer is a screen that exists.

### 2026-11-23 — Module 13: Ask AI ✅ — every module of the plan is now built
- Ported with its 52 views, the SQL guard (PostgreSQL's own parser), the read-only role, the pass, the documents, the
  three service adapters (Gemini, GPT, Claude on their official SDKs) and the practice stand-in; the Ask screen, the
  documents screen and the Settings card.
- **New in Kosh:** a fourth wall — every statement's transaction sets the organisation for row-level security and the
  pass must belong to that organisation (tested: an Admin with full reach sees nothing of another organisation, even
  with that organisation's live pass token). Ask is a platform add-on module and starts "off" in Settings; API keys
  are encrypted with the organisation's own key; the role is `kosh_ask` (`scripts/ask-role.sql` when the migration
  may not create it). Prompt wording made general.
- Tests: the original's Ask unit tests (46) and integration tests (35) plus the cross-organisation test — 423 tests in
  total, all passing.
- Fixed while checking in a browser: the SQL parser's WebAssembly file must stay outside the bundle (as in the
  original's config).

### 2026-11-23 — Module 12: reports, dashboards and the employee overview ✅
- The 25 standard reports with filters and Excel / PDF export (organisation's name on every sheet, Kosh colours);
  Home rebuilt with each login's figures and "My work" (the simple way adds quick actions per desk); the Admin's
  headcount, retirements and filings panel.
- Employee profile: Overview (month or financial year), Leave and Payslips tabs, and the suspension / leaving banner
  with "Record suspension or leaving".
- **Found while porting the reports test:** the original's database refuses a second *current* employee with the same
  PAN, Aadhaar or bank account; Kosh did not. Added per organisation (`kosh_tuniq_employee_active_*`, partial unique
  indexes, protected from Prisma diffs like the other same-organisation keys).
- Wording: the last "Board" phrases (English and Hindi) made general.
- Tests: the original's reports test (8 cases incl. the ghost check) — 341 tests in total, all passing.
- Verified in a browser: all 25 reports, Home for the Admin, HR and an employee (phone), the profile tabs.

### 2026-11-23 — Module 11: recruitment and onboarding ✅
- Ported with its screens and wording: vacancies only against vacant sanctioned seats, applicants (one by one or
  Excel), selection, bilingual appointment letter, joining checklist, Employee ID and initial pay, probation tracker,
  PRAN and EPF / ESIC registration files, contract and daily-wage joining without a vacancy.
- **New in Kosh:** references are `<organisation code>/REC/<year>/<n>`; the letter carries the organisation's name,
  its service rules and the signing authority from Settings; joining uses the same Employee-login helper as every
  new employee (welcome SMS once the approval is saved). Demo: an advertised LDC vacancy with four applicants.
- Fixed for every screen: card header buttons could push a page wider than a phone; they now wrap.
- Tests: the original's recruitment flow test (vacancy → applicants → selection → letter → joining → ID → login) —
  333 tests in total, all passing. Verified in a browser as HR on a laptop and a phone.

### 2026-11-23 — Modules 7–10: payroll, pay changes and loans, statutory and tax, pension ✅
- Ported from the original and re-verified (≈12,000 lines of services, 170 screens and API routes, 27 tables): pay
  engine, five-stage monthly run and the simple three-step month, pre-checks, pay bill and prints, bank and return
  files, payslips (PDF, SMS, e-mail), increments, fixation, arrears and supplementary bills, loans; suspensions,
  leaving service and the full and final settlement; TDS projection, declarations, challans, Form 24Q, Form 16, GPF,
  NPS / EPF / ESIC / pension-fund files and the statutory calendar; pensioners, the pension bill, life certificates,
  dearness-relief arrears, deaths, retirement cases and the PPO.
- **New in Kosh:** signing codes bound to one pay bill; per-organisation SMS gateway and e-mail settings (keys stay in
  server variables); statutory settings per organisation (deductor, TAN, PAN, DDO, EPF, ESIC, metro HRA, professional
  tax slabs) with the organisation profile as fallback; PPO numbers, letterheads, payslips and statements carry the
  organisation's own code and name; PDFs in Kosh colours; a family pensioner's own login (no employee record) signs in
  to the pension view; `tenantOf()` also works on a transaction client. Starter pack v2: pay rates, pay heads,
  income-tax slabs (this and last year), statutory due dates, commutation table.
- Settings: *Tax and statutory numbers* became *Tax and statutory details*; the salary bank keeps only the last four
  digits of the debit account and offers an Excel or text file; new *SMS gateway* and *E-mail* cards.
- Tests: the original's payroll-engine, pre-check, pay-change, statutory, pension and simple-way unit tests and its
  payroll, pay-change, statutory, pension and simple-way integration tests run on the tenant-aware factory (pack parts
  installed with `installPack`) — 330 tests in total, all passing; the isolation test covers the 27 new tables.
- Seed: the DEMO organisation gets two closed months of payroll for every pay group, loans, GPF history, tax
  declarations, statutory filings, six pensioners (two with logins) with two closed pension bills, and a leaver
  whose settlement is ready to prepare.
- Verified in a browser: 24 payroll, tax and pension screens for the Admin, Accounts, an employee and a pensioner
  (phones for the last two) — no errors, no raw wording keys, nothing scrolls sideways; this month's salaries worked
  out (25 people, net ₹18,01,654), 5 flagged points decided, approved and paid, the Excel bank file downloaded, the
  month finished — payslips went out by SMS and e-mail with the organisation's name; the bulk payslip PDF checked.

### 2026-11-23 — Modules 5 and 6: attendance, holidays and leave ✅
- Ported together (the month lock treats an unexplained day as leave; approved leave marks attendance) with the
  original's rules, punch-file formats, screens and wording.
- **New in Kosh:** an installation-wide **device register** — a biometric device's serial number decides its
  organisation (a push arrives without anyone signed in); a serial belongs to one organisation only; devices of a
  paused organisation are refused. Starter pack: the central leave rules and the three fixed national holidays.
  Setup checklist: holidays and leave opening balances.
- Every ported table has real relations for its employee / section references, so the same-organisation keys cover
  them (porting tools in `scripts/port/`).
- Defaults changed to the central government's: office 09:00, 15 minutes' grace, Saturday and Sunday off.
- Fixed while porting: the approval page posted to a route named differently (`/decision`).
- Tests: the original's attendance-rule, punch-format and leave-rule unit tests and its attendance, leave and
  approvals integration tests now run on a tenant-aware factory — 207 tests in total, all passing.
- Verified in a browser: 22 attendance and leave screens for HR, a section head and an employee (phones for the
  last two) — no errors, nothing scrolls sideways; the section head approved a CL application (balance 8 → 6, both
  days marked as leave) and a missed-punch request (day regularised).

### 2026-11-23 — Module 4: employee master ✅
- Ported from the original and adapted to tenancy: records with encrypted identity numbers (per-organisation keys),
  family and nominees, documents (organisation-owned files), e-service book, change history, employee change
  requests, sanctioned posts, Excel bulk upload, scanned service books, the approval detail page.
- **New in Kosh:** every person gets their own Employee login when their ID is issued; Employee IDs are the
  organisation code + a running number; the platform's employee limit is enforced; office logins (not employees)
  count against the user limit; document types are a setting with defaults.
- **Isolation found and fixed:** a foreign key let organisation A store a family row pointing at B's employee (PostgreSQL
  checks foreign keys without RLS). `kosh_tenant_fks()` now gives every reference between tenant tables a
  same-organisation partner key, in every migration; a test fails if one is missing. Nothing of B was ever readable
  through it.
- Carried-over unit tests now run here too: validators, dates, money, pay matrix, access matrix (§14 cell by cell),
  access-state — 163 tests in total.
- Verified in a browser: list (25 demo staff), profile tabs, add employee in 4 steps (ID + login issued at once in the
  simple way), employee's own record and requests on a phone (nothing scrolls sideways), Excel template, an employee
  cannot open the list, another organisation's HR gets "not found" for a DEMO record id.

### 2026-11-22 — Module 3: organisation setup and the setup guide ✅
- **Administration** page with the Admin's tools; **Setup** checklist (8 steps, each worked out from data, progress ring
  on Home until finished); **Organisation** profile with brand colour (used on the sign-in page); **Sections** and
  **Posts** (add, edit, switch off; weekly off per section); **Users & roles** (role cards in plain words, one-time
  passwords shown once, reset, switch off, the platform's user limit enforced, sessions ended on changes);
  **Settings** (way of working, sign-in, office hours, statutory numbers, salary bank, payslips — each card saves on
  its own); **Audit trail** (search; the IT support login sees system events only, never sensitive rows).
- `docs/SETUP-GUIDE.md` — install, create an organisation, first day, pay rules, people, attendance and leave, the
  first payroll, the monthly calendar, rights, troubleshooting. Chapters for modules still to come say so.
- `docs/ARCHITECTURE.md`, README with demo sign-ins.
- Verified in a browser: add a section, add a user with a role, save settings, the checklist moves 3 → 5 of 8; no page
  scrolls sideways at phone width; dark mode.
- Fixed: the brand mark lost its colours on phones (gradient ids shared with a hidden copy); OTP boxes cut a phone's
  SMS autofill to one digit.

### 2026-11-22 — Module 2: platform console ✅
- Console sign-in (email, password, code), overview, organisations list (search, status tabs), five-step creation
  wizard (details, modules, starter pack, first Admin, review), organisation page (modules, limits, pause / resume,
  new password for a locked-out Admin, activity), platform team, activity log.
- Verified end to end in a browser: create an organisation → its Admin signs in with the one-time password → must
  change it → Home; pausing the organisation signs the Admin out at once.

### 2026-11-22 — Module 1: core platform ✅
- RLS function `kosh_enable_rls()`, tenant-scoped client, platform client, per-tenant keys, sessions, OTP, access
  matrix with module gating, approvals engine (two steps + simple), audit (append-only trigger), outbox, settings
  store, REST wrappers, English + Hindi dictionaries, design system and shells, sign-in screens, Home, Approvals,
  My profile.
- Tests: isolation suite (8), scoped-client unit tests, module rules, dictionary parity — 17 passing.

## Pending / to confirm
- [ ] Next.js 16.4.2 carries a published security advisory (seen in `next dev` and `next build`); upgrade together
      with the original repository.
- [ ] An organisation logo on documents (today: the organisation's name; the platform's logo slot is empty).
- [ ] An e-mail (SMTP) connector for the platform console's sign-in codes in production (today: the message gateway).
