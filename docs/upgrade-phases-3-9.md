# Portal upgrade, Phases 3–10: customers without login, packages, salesperson workflow, approvals, payments

Status (12 Dec 2026): **built, migrated on the live project `drgmqxrniqrusvagktpw`, tested.
Not deployed, not committed, not pushed.** Phase 2 (roles, staff, audit) is in
`docs/phase-2-staff-roles-security.md`.

One application, three experiences, one database:

| Experience | Entry | Login |
| --- | --- | --- |
| Public website | `/`, `/menu`, `/packages`, `/enquire` | none |
| Sales portal | `/sales/login` (linked as **Staff login** in the header and footer) | salesperson |
| Owner portal | `/admin/login` (footer) | admin |

The old customer-account portal (`/login`, `/account`) is kept for historical accounts.

## 1. Database (24 migrations, all recorded in `supabase_migrations.schema_migrations`)

Applied by Claude through the Supabase Management API (CLI login token), one transaction each,
after a full JSON backup (`Desktop\surinder-catering-backups\2026-12-11-before-phase3\`,
outside the repo) and a dry run on a copy of the live data that showed **no existing value
changed**. Rollback scripts: `supabase/rollbacks/`, rehearsed locally.

| Migration | What |
| --- | --- |
| `20261212090000_packages_addons_pricing` | `packages` (Basic/Medium/High/Custom), `package_rates` (veg / non_veg / **both**, segment standard/corporate/small_event; NULL = pending pricing; GST included), `package_courses` (menu = "choose N from these categories"), `addon_categories`, `addons` (31 seeded, 6 theme counters linked to existing dish categories), `app_settings` (min guests 50). `get_public_catalogue()` is the only anonymous read. Every price change audited. |
| `20261212090100_customers_events_functions` | `customers` (no login; 6 existing accounts linked), `enquiries` gets `customer_ref`, `source`, `created_by`, `idempotency_key`; `customer_id` and `contact_email` optional; `event_functions`, `function_dishes`, `function_addons`; 22 existing enquiries backfilled to one function each (97 dishes copied, originals untouched); `staff_save_event()` |
| `20261212090200_public_enquiry` | `submit_public_enquiry()` + `claim_public_enquiry_slot()` (service role only), `public_enquiry_attempts` (hashed IP, no grants) |
| `20261212090300_quotation_approval_engine` | `package` pricing mode: `quotation_functions`, `quotation_addon_lines`, function dishes as items; approval on `quotations` (`approval_status` …), `quotation_reviews`; `create_quotation`, `create_quotation_revision`, `discard_quotation_draft` open to the assigned salesperson; `save_package_quotation` (salesperson: notes only), `submit_quotation_for_approval`, `review_quotation` (admin), `send_quotation` = approve & send, `mark_event_final`, `begin_quotation_email(q, resend)` |
| `20261212090400_advance_payments` | `advance_payments` (no edits, void instead), `record_advance_payment` / `void_advance_payment` (admin), `event_payment_summary` view (security invoker) |
| `20261212090500_advance_payments_server_cleanup` | server-side (service key / SQL editor) may delete test payments; app users never |
| `20261212090600_quotation_email_skipped_status` | **fix of a pre-existing production drift**: live had an early copy of the 8 Dec email migration without the `skipped` status, so emails to test addresses could never be recorded. Re-created the repository version. |

Read-only checks: `supabase/checks/phase2_verify.sql` (10/10 live) and
`supabase/checks/upgrade_verify.sql` (11/11 live).

### Data migration summary

| | Before | After |
| --- | --- | --- |
| profiles / auth users | 7 / 7 | 7 / 7 (unchanged) |
| enquiries / event_details / menu_selections | 22 / 22 / 97 | unchanged; + 22 `event_functions`, 97 `function_dishes` |
| customers | – | 6 (one per existing customer account) |
| quotations / versions / items | 15 / 19 / 72 | unchanged; total ₹22,19,957.66 identical; `approval_status = approved` for the 15 already sent |
| notifications, audit | 104, 0 | 104 (+0), 0 from the migration itself |
| `updated_at` of existing rows | | preserved (backfill paused the timestamp trigger) |

## 2. Workflow as built

* **Public enquiry**: builder (functions → Veg/Non-Veg/Both → package with live rate → dishes
  within the package's course allowance, any dish for Custom → add-ons → guests/date/notes),
  event details, contact, Cloudflare Turnstile. `/api/public-enquiry` verifies the CAPTCHA,
  HMACs the IP, claims a rate-limit slot (3/10 min, 10/day; failed attempts count), and calls
  the service-role function, which re-validates everything. Repeated submissions with the same
  key return the original. Admins are notified; the event shows as **New enquiry**.
* **Estimates** (browser, `src/utils/pricing.js`) mirror the database: billable = max(guests,
  minimum), package = rate × billable, add-ons by method, GST never added. Unset rate (incl.
  Both), Custom package or unpriced add-on ⇒ **Pending admin pricing**.
* **Salesperson**: dashboard by stage; **New event** for walk-in/phone (same builder; existing
  or new customer); edit event; **Prepare tentative quotation** (priced from the catalogue);
  notes; **Submit for approval**; sees changes requested / rejection with the message; tentative
  and approved PDFs; **Mark event Final** after the customer confirms; read-only payments.
* **Admin**: Approvals & pipeline (New, Pending approval, Pending admin pricing, Changes
  requested, Rejected, Drafts, Approved & sent, Final); package quotation editor (per-function
  rate override, ± adjustment with reason, add-on prices, discount, advance, validity, terms,
  note) → **Approve & send** (emails the PDF), **Request changes**, **Reject**, rebuild, discard;
  delivery status with **Resend**; payments (record / void, balance); Packages & prices (rates
  for every preference and segment, minimum guests, course allowances); Add-ons; All events &
  reports (filters: event date, status, salesperson, package, source, search; Excel with Events
  and Functions sheets); Staff; Audit log; dashboard counters and outstanding balance.
* **PDF**: every draft prints a red diagonal **TENTATIVE QUOTATION – SUBJECT TO ADMIN
  APPROVAL** watermark, stamp and banner and is named `…-tentative.pdf`; package quotations
  show one row per function with its date, add-on rows, adjustments, minimum-guest note, a
  GST-inclusive line and a menu per function. Generated on demand, never stored. Classic
  (itemised / per-person) PDFs are unchanged except that drafts now say TENTATIVE.
* **Email**: same Resend integration and sender. Only approved & sent versions can be emailed
  (database-enforced); recipient = account email or the customer record's email; one email per
  version unless the admin deliberately resends (new idempotency key, audited); delivery status
  separate from quotation status. Test addresses (@example.com) are never emailed.

## 3. Role and permission matrix (additions to Phase 2)

| Action | Anonymous | Salesperson (assigned) | Admin |
| --- | --- | --- | --- |
| Read public catalogue | `get_public_catalogue()` only | yes | yes |
| Submit enquiry | via `/api/public-enquiry` only | create walk-in/phone events | yes |
| Read customers / events / functions | no | own and assigned only | all |
| Prepare / refresh / revise quotation | no | yes | yes |
| Change rates, add-on prices, discounts, terms | no | **no** | yes |
| Submit for approval | – | yes | – |
| Approve & send, request changes, reject | no | **no** | yes |
| Mark Final | no | yes (approved & sent only) | yes |
| Record / void payments | no | read only | yes |
| Packages, add-ons, settings | no | read | manage |
| Audit log, email log, reports export | no | no | yes |

## 4. Tests (all executed 12 Dec 2026)

| Suite | Where | Result |
| --- | --- | --- |
| `npm run test:db` – Phase 2 (30) + upgrade workflow (23), all 24 migrations, Supabase roles imitated | local PGlite | **53/53** |
| `npm run test:unit` – existing + staff API, public-enquiry API, pricing estimates, staging guard | local | **108/108** |
| Dry run of the new migrations on a copy of the real data | local | 0 existing values changed |
| Rollback rehearsal of all new migrations | local | back to the original 17 tables |
| `LIVE_TESTS=1 npm run test:live` – real API handlers + real database: catalogue & anon lockdown, staff API, public enquiry (CAPTCHA, idempotency), assignment & isolation, salesperson quotation (pending pricing, refused pricing/approval), tentative PDF, approval loop, approved PDF, email (skipped, no email sent), Final, payment & balance, deactivation | **live** | **11/11** |
| `npx playwright test e2e/upgrade.spec.js` – browser: Staff login desktop+phone, packages/menu, real enquiry through the form with Turnstile, admin pages with real data + Excel, assignment, salesperson tentative quotation, salesperson refused owner pages | **live**, production build, production CSP | **5/5** |
| Full existing Playwright suite | live | see the final report |
| Live verification SQL | live | 11/11 and 10/10 |

Scenario coverage (prompt §15): 1–14, 17–24 executed against live; 15–16 executed with a test
address (email recorded as skipped, duplicate guard verified); a real delivered email was
deliberately not sent.

Live test runs leave audit entries by design (append-only): 60 from the API runs plus those of
the browser runs. All other test data was deleted; the live row counts are back to baseline.

## 5. Configuration

New server-only variables (never `VITE_`): `TURNSTILE_SECRET_KEY`, `RATE_LIMIT_SALT` (any
long random string). New public variable: `VITE_TURNSTILE_SITE_KEY`. On any Vercel deployment
`/api/public-enquiry` refuses all submissions until both server variables are set. Existing:
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (now also needed by
`/api/staff` and `/api/public-enquiry`), `RESEND_API_KEY`, `PUBLIC_SITE_URL`, `GEMINI_API_KEY`.
`vercel.json` CSP now allows `https://challenges.cloudflare.com` (script, frame, connect).

## 6. Known limitations / next steps

* Package menus (course allowances), add-on prices and the Both rates are **placeholders to set
  in Packages & prices / Add-ons**. Until then those selections show Pending admin pricing.
* Theme-counter add-ons link to dish categories but the builder doesn't yet let customers pick
  counter dishes individually.
* Staff invitation / password-setup emails need custom SMTP; until then set a staff password in
  Supabase → Authentication → Users.
* Customer accounts are kept; `/register` still exists. Retiring them is a later decision.
* Old customer-account enquiries keep the classic quotation editor (no package mode).
