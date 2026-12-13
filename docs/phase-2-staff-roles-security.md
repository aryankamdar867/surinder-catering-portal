# Phase 2 (upgrade): roles, salesperson management, security and audit

Status: **built and tested locally. Not applied to staging or production. Nothing committed.**

This phase extends the existing portal. No tables were replaced, no rows are deleted, and the
customer portal, enquiries, quotations, PDFs, emails and notifications keep working as before.

## 1. What changed

| Area | Change |
| --- | --- |
| Users | `profiles` stays the only user table. `role` now allows `customer`, `salesperson`, `admin`. New columns `is_active`, `deactivated_at`, `created_by`. |
| Admin check | `is_admin()` keeps its name and signature and now also requires `is_active`. Every existing admin function, policy and storage rule therefore refuses a deactivated admin with no other change. |
| New helpers | `is_salesperson()`, `is_staff()`, `is_not_deactivated()`, `is_assigned_enquiry()`, `is_assigned_quotation()`, `is_assigned_version()`, `is_assigned_customer()`. All `SECURITY DEFINER`, empty `search_path`, so they read `profiles` / `enquiries` without RLS recursion. |
| Ownership | `enquiries.assigned_to` + `assigned_at` (an enquiry with its `event_details` is the "event"). Only `assign_enquiry()` (active admin) can change them; the assignee must be an active salesperson. |
| Salesperson access | New SELECT-only policies on enquiries, event_details, menu_selections, enquiry_status_history, quotations, quotation_versions, quotation_items, quotation_negotiations and profiles (customers of assigned enquiries). Existing policies untouched. |
| Deactivation | A `RESTRICTIVE` policy "deny deactivated users" on every public table. It is AND-ed with all other policies, so a deactivated account sees and changes nothing on its next request, whatever session it holds. It can still read its own profile row so the app can explain. `/api/staff` also bans the login. |
| Staff guard | A trigger refuses enquiries whose `customer_id` isn't a customer, so a salesperson calling `submit_enquiry()` can't create one in their own name. |
| Audit | `audit_log` table, append-only, admin-read-only; written by triggers and functions (see §5). |
| Privileges | `TRUNCATE`, `TRIGGER`, `REFERENCES` revoked from `anon`/`authenticated` on every table (TRUNCATE ignores RLS); every privilege revoked from `anon` on every table (later tables had kept Supabase's default `SELECT`); direct `INSERT`/`DELETE` on enquiries and event_details revoked from `authenticated`. |
| Server | `api/staff.js`: create salesperson, activate / deactivate. |
| App | Admin: **Staff** page, **Audit log** page, salesperson picker on each enquiry, assignee shown in the enquiry list. Salesperson: `/sales/login`, `/sales` (assigned enquiries, read-only), `/sales/enquiries/:id`, notifications. Deactivated users see "This account has been deactivated". |
| Staging | `npm run dev:staging`, `npm run test:staging`, `env/staging/.env.staging.example`, production guard in `config/supabaseProjects.js`. |

### Deliberately NOT built yet (later phases)

* **Walk-in / phone events and tentative quotations by salespersons.** Today every enquiry
  belongs to a customer *auth account* (`enquiries.customer_id → profiles`, NOT NULL). Salesperson-
  entered events for customers without logins need the customer master without accounts, which
  is part of the later customer-workflow migration. Phase 2 provides the role, ownership,
  deactivation and approval guards they will rely on: the future "submit for approval"
  function will check `is_salesperson()` + `is_assigned_enquiry()`, and only `send_quotation()`
  (admin) can release a quotation to a customer. The tentative PDF banner
  `TENTATIVE QUOTATION – SUBJECT TO ADMIN APPROVAL` belongs to that work.
* **Invitations and password set-up emails** (need custom SMTP first).
* **Public enquiries without login** (secure endpoint + CAPTCHA + rate limit; anon still has no table access).
* **Public package prices** (will be a restricted view or API exposing only public columns).
* **Advance payments** (design in §8; no table created).
* **Admin promotion through the app.** Admins are still promoted in the SQL editor, as before.

## 2. Files

Created

* `supabase/migrations/20261211090000_staff_roles_audit.sql`
* `api/staff.js`
* `config/supabaseProjects.js`
* `env/staging/.env.staging.example`
* `src/constants/staff.js`
* `src/layouts/SalesLayout.jsx`
* `src/pages/admin/StaffPage.jsx`, `src/pages/admin/AuditLogPage.jsx`, `src/pages/admin/enquiries/AssignmentCard.jsx`
* `src/pages/sales/SalesDashboardPage.jsx`, `src/pages/sales/SalesEnquiryPage.jsx`
* `src/services/staffService.js`, `src/services/salesService.js`
* `tests/db/harness.js`, `tests/db/phase2.test.js`
* `tests/unit/staffApi.test.js`, `tests/unit/stagingGuard.test.js`
* `tests/staging/phase2.staging.test.js`
* this document

Modified

* `src/auth/guards.jsx` (deactivated screen, `RequireSalesperson`, `CustomerArea`, `SalesGuestOnly`; staff sign-in pages share one guard)
* `src/auth/AuthProvider.jsx`, `src/auth/AuthContext.js` (`isAdmin` now requires active; `isSalesperson`, `isDeactivated`)
* `src/App.jsx` (routes), `src/components/navigation/navigation.js` (Staff, Audit log, `SALES_NAV`)
* `src/layouts/AdminLayout.jsx` (navigation/label are props, so the sales portal reuses it)
* `src/pages/auth/LoginPage.jsx` (`variant="sales"`)
* `src/pages/admin/enquiries/AdminEnquiryDetailPage.jsx`, `AdminEnquiriesPage.jsx` (assignment)
* `src/services/profileService.js` (`is_active`), `src/services/adminEnquiryService.js` (assignee)
* `vite.config.js` (`--mode staging` reads only `env/staging/` and refuses production)
* `package.json` / `package-lock.json` (scripts; dev dependency `@electric-sql/pglite`)
* `.gitignore` (keep the staging example), `README.md`

Reused unchanged: Supabase client, `useAsync`, UI components, notification system (assignments
notify the salesperson), quotation functions, PDF and email endpoints, the E2E magic-link session
approach (staging tests).

## 3. Schema reference (additions)

```text
profiles
  role            text  check in ('customer','salesperson','admin')   (was customer/admin)
  is_active       boolean not null default true   (customers must stay true)
  deactivated_at  timestamptz
  created_by      uuid → profiles(id) on delete set null

enquiries
  assigned_to     uuid → profiles(id) on delete set null   (active salesperson when set)
  assigned_at     timestamptz

audit_log                                  append-only; select = active admins only
  id            bigint identity (order of events)
  occurred_at   timestamptz
  actor_id      uuid (no FK, survives account deletion)
  actor_email   text
  actor_role    admin | salesperson | customer | service | system
  action        e.g. staff.created, enquiry.reassigned, quotation.version_sent
  entity_table  text,  entity_id text
  before_data, after_data, metadata  jsonb (credential-like keys stripped at any depth)
```

Functions callable by signed-in users (each checks the caller itself):
`assign_enquiry(enquiry, salesperson|null)`, `admin_register_staff(user, full_name)`,
`admin_set_staff_active(user, active, reason)`, plus the boolean helpers above.
Internal only (no API execute): `write_audit`, `audit_redact`, all trigger functions, `notify_admins`.

## 4. Role and permission matrix

| Capability | Anonymous | Customer | Salesperson (active) | Admin (active) | Deactivated staff |
| --- | --- | --- | --- | --- | --- |
| Any table read | none | own rows | assigned enquiries and everything under them; assigned customers' profiles; own profile & notifications | all | own profile row only |
| Dishes / categories / cuisines | none | read | read | manage | none |
| Submit / cancel enquiry | no | own | no | – | no |
| Accept / decline / negotiate quotation | no | own | no | – | no |
| Create / edit / send (approve) / withdraw quotation | no | no | no | yes | no |
| Change enquiry status | no | cancel own | no | yes | no |
| Assign / reassign enquiries | no | no | no | yes | no |
| Admin notes, email log | no | no | no | yes | no |
| Audit log | no | no | no | read | no |
| Create salesperson / (de)activate | no | no | no | yes (not self, not admins) | no |
| Change any role | no | no | no | no (SQL editor only) | no |
| Change prices | no | no | no | yes (audited) | no |

## 5. What is audited

| Action | When | Before / after |
| --- | --- | --- |
| `staff.created` | customer profile becomes staff | role, status, email, name |
| `staff.role_changed` | any other role change (incl. SQL editor, actor `system`) | same |
| `staff.activated` / `staff.deactivated` | is_active changes; reason in metadata | same |
| `enquiry.assigned` / `reassigned` / `unassigned` | assigned_to changes | assignee id + name |
| `enquiry.status_changed` / `booking.status_changed` | any status change; confirmed/completed/cancelled/declined use `booking.*` | status |
| `quotation.sent` / `accepted` / `rejected` / `withdrawn` / `expired` | quotation status changes | status, version, customer note |
| `quotation.version_sent` | each version released to the customer | previous version totals → new totals; `price_overrides` lists items priced differently from the catalogue |
| `pricing.dish_price_changed` | dish price or unit changes | price, unit |

Advance payments will add `payment.recorded` etc. in their phase. Passwords, tokens and keys are
never written: the writer strips any key that looks like a credential.

## 6. Security decisions

* **One user table.** A separate staff table would duplicate identity and role; `profiles` already
  had id, email, name, role and timestamps.
* **Deactivation is enforced by the database, not the session.** The restrictive policy plus
  `is_admin()`/`is_salesperson()` requiring `is_active` means an old JWT is useless immediately.
  The auth ban only stops new sign-ins and refreshes.
* **The service-role key does the minimum.** `/api/staff` verifies the session and calls
  `is_admin()` with the caller's token before creating the secret-key client, and uses it only to
  create/delete/ban auth users. Role and status changes run as the admin, so the database checks
  them again and the audit log names the admin.
* **No role changes through the API**, not even by admins (unchanged rule). Admins can't deactivate
  themselves or other admins in the app, so the business can't be locked out by mistake.
* **Customers with enquiries can never become staff**, so customer and staff records never mix.
* **Audit log is append-only for everyone**: no grants for writes (service role included) and
  triggers that refuse UPDATE, DELETE and TRUNCATE even for the database owner (short of
  disabling triggers deliberately). No foreign keys, so deleting a user never rewrites history.
* **Grants, not just RLS.** Every new table and function has explicit revokes/grants; anon has no
  privilege on any table; TRUNCATE is gone for API roles.
* **Future public pricing** must be a view or endpoint exposing only public columns. Never grant
  `anon` on `dishes` directly, and keep any future cost/margin columns in a separate admin-only
  table.

## 7. Applying the migration (staging first)

Order: `BUILD → TEST LOCALLY → (approval) → you apply SQL to STAGING → verify on staging → report`.

1. In the **staging** project's SQL editor, run every file in `supabase/migrations/` in filename
   order (a fresh staging project needs all of them), then optionally
   `supabase/imports/menu_portal_classification.apply.sql` for the real menu.
2. Run `20261211090000_staff_roles_audit.sql` last. It is safe to re-run.
3. Create one admin on staging: sign up (or Authentication → Add user), then in the SQL editor
   `update public.profiles set role = 'admin' where email = '<your staging admin email>';`
4. Verify (§9).
5. Production is a separate decision after you review staging. **Apply the migration before
   deploying this app version**: the app reads `profiles.is_active` and `enquiries.assigned_to`,
   so the new frontend can't load profiles on a database without them. The migration itself is
   compatible with the currently deployed app.

Rollback note: the migration only adds. To back out the app, redeploy the previous version;
the database changes can stay (existing behaviour is unchanged by them).

## 8. Staging setup

1. Create a new Supabase project (e.g. `surinder-staging`). Do not copy production data or keys.
2. Authentication → URL configuration: Site URL `http://localhost:5173`, redirect `http://localhost:5173/**`.
3. Copy `env/staging/.env.staging.example` to `env/staging/.env.staging.local` and fill in the
   staging URL, publishable key and secret key. Keep `SUPABASE_ENVIRONMENT=staging`.
4. `npm run dev:staging` runs the app and `/api` against staging only. It reads nothing from
   `.env.local` and stops if the URL is the production project or the secret key equals
   production's.
5. `npm run test:staging` runs the Phase 2 API checks against staging (same guard). It creates
   `p2-staging-*@example.com` accounts and one `[P2]` dish and removes them afterwards (audit
   entries stay; they are append-only by design).
6. Signing in as a salesperson on staging before SMTP exists: give the test account a password in
   Authentication → Users (staging only), or rely on `npm run test:staging`, which signs in with
   server-minted magic-link sessions and sends no email.

Note: the existing Playwright suite (`npm run test:e2e`) still targets the project in `.env.local`
(production). Don't run it until the production migration is applied.

### Environment variables (names only)

| Name | Where | Used by |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | browser + server | app, `/api/*` |
| `SUPABASE_SECRET_KEY` | server only | `/api/staff` (new), menu-suggestion refunds, tests |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | server only, optional | override the `VITE_` values in `/api` |
| `RESEND_API_KEY`, `PUBLIC_SITE_URL` | server only | `/api/quotation-email` |
| `GEMINI_API_KEY`, `GEMINI_*` | server only | `/api/menu-suggestions` |
| `SUPABASE_ENVIRONMENT` | staging file only | staging guard |

`ANTHROPIC_API_KEY` is present in `.env.local` but **no code references it** (AI moved to Gemini).
Revoke it in the Anthropic console and delete the line.

### Future advance payments (design only, not created)

`advance_payments(id, enquiry_id → enquiries, quotation_id → quotations, amount numeric(12,2) > 0,
paid_on date, method text check in (cash, upi, bank_transfer, cheque, card, other),
reference text, notes text, recorded_by uuid default auth.uid(), recorded_at timestamptz)`;
insert only through an admin function; RLS read for admins (and the assigned salesperson if
wanted); no update/delete grants (corrections as reversing entries); audited as `payment.recorded`.

## 9. Tests

Executed locally (11 Dec 2026):

| Suite | Command | Result |
| --- | --- | --- |
| Database (PGlite, all 17 migrations, Supabase roles + default grants imitated) | `npm run test:db` | **30 / 30 pass** |
| Unit (existing 77 + staff endpoint 16 + staging guard 2) | `npm run test:unit` | **95 / 95 pass** |
| Lint / production build | `npm run lint`, `npm run build` | clean / builds |
| Secrets in bundle | values of the four server keys searched in `dist/` | none found |
| Mutation check | broke `is_admin()`'s active check and the anon revoke | the matching tests failed, then passed again once restored |
| UI smoke (Chromium, every Supabase/`/api` response mocked, desktop + phone) | one-off script, not committed | Staff page + deactivate dialog, Audit log, assignment card, assignee in list, sales dashboard + detail, salesperson redirected from `/account` and refused `/admin`, deactivated screen on `/sales` and `/admin`: all render, no page errors, no sideways scrolling |
| Dev-server staging guard | `vite --mode staging` with a staging file pointing at the production URL | refused to start |

Mapping to the required checks: (1) admin access, (2) salesperson permitted reads,
(3) cross-salesperson isolation incl. direct ids, (4) no approval / send / pricing,
(5) no role change, (6) deactivated salesperson and admin, (7) anon has no privilege on any
table, (8) anon / signed-in direct inserts refused, (9) audit log unreadable and unchangeable
(incl. service role and owner), (10) customer submit, negotiate, counter, accept, cancel, profile
edit and sign-up still work and are audited.

**Prepared, not executed (need staging):** `npm run test:staging` (real PostgREST/Auth/RLS,
`/api/staff` create + duplicate + deactivate + ban, anon access, audit immutability via the API),
and a manual UI pass against real data: sign in on `/sales/login`, create / deactivate /
reactivate a salesperson, assign and reassign an enquiry, check the salesperson's notification and
portal, and confirm a deactivated salesperson's open tab loses access on its next action.

## 10. Remaining risks and dependencies

* **Deploy order.** The new app needs the migration; deploying the app first breaks profile loading.
* **Custom SMTP** is needed before invitations / password set-up for staff (and before real
  customer email confirmations, as before).
* **RLS cost.** The salesperson policies call ownership helpers per row. Fine at the current
  scale; revisit with `explain analyze` if lists grow to many thousands of rows.
* **Access tokens** stay valid up to their expiry (default 1 hour) after deactivation, but the
  database refuses every read and write made with them, so they grant nothing.
* **Audit coverage** is trigger-based for the listed tables. Draft edits are not logged one by
  one; what the customer receives is (`quotation.version_sent`, with before/after totals).
* **PGlite vs Supabase.** Local tests imitate Supabase's roles and default grants; the staging
  run is what confirms behaviour on the real platform.
* The existing E2E suite runs against the project in `.env.local` (production) and creates test
  data there. Consider pointing it at staging in a later phase.
