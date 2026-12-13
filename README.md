# Surinder Caterers – Catering Management Portal

A full-stack catering management platform with two experiences:

- **Customer portal**: register, plan an event, browse the live dish catalogue, get AI menu suggestions, submit enquiries, and review and accept quotations.
- **Owner/Admin portal**: manage dishes, review enquiries, build and send branded PDF quotations, and track events.

> **Upgrade (Dec 2026):** public enquiries without login, packages & add-ons, salesperson portal, approval workflow, Final events and advance payments. See `docs/upgrade-phases-3-9.md` (and `docs/phase-2-staff-roles-security.md` for roles and audit).
>
> **Status:** Phases 1–5 are complete: project foundation, the Supabase schema and RLS (applied to the live project), authentication with customer/admin portals, dish management with the customer menu, and customer enquiry submission and tracking (Phases 3–5 tested against live Supabase on 21 Nov 2026). Features are added phase by phase; see the roadmap below.

## Tech stack

| Area          | Choice                                              |
| ------------- | --------------------------------------------------- |
| Frontend      | React 19, Vite, JavaScript                          |
| Styling       | Tailwind CSS v4 (design tokens in `src/index.css`) |
| Routing       | React Router                                        |
| Icons / toast | Lucide React, Sonner                                |
| Backend       | Supabase (PostgreSQL, Auth, Storage, RLS)           |
| Server code   | Vercel serverless functions (`/api`) for AI calls   |
| Hosting       | Vercel                                              |

## Getting started

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local   # then fill in real values
npm run dev                  # http://localhost:5173
```

| Script            | Purpose                    |
| ----------------- | -------------------------- |
| `npm run dev`     | Start the dev server       |
| `npm run build`   | Production build to `dist` |
| `npm run preview` | Serve the production build |
| `npm run lint`    | Run ESLint                 |
| `npm run test:e2e` | End-to-end tests (Playwright; see [Testing](#testing)) |
| `npm run test:e2e:cleanup` | Remove all data created by the E2E tests |
| `npm run test:unit` | Unit tests (no database or keys) |
| `npm run test:db` | Database tests: every migration on an in-memory PostgreSQL (PGlite) with Supabase's roles imitated |
| `LIVE_TESTS=1 npm run test:live` | End-to-end checks of the upgrade against the live project through the real API handlers (test accounts only, cleans up, sends no email) |
| `npm run dev:staging` / `npm run test:staging` | App / Phase 2 API checks against the **staging** project only (see `docs/phase-2-staff-roles-security.md`) |

## Testing

`npm run test:unit` runs the fast unit tests in `tests/unit` with Node's built-in test runner. They need no database or keys.

`npm run test:db` applies every migration to an in-memory PostgreSQL (PGlite) that imitates Supabase's `anon` / `authenticated` / `service_role` roles and default grants, then checks roles, salesperson isolation, deactivation, grants and the audit log as each kind of API caller. No network or keys.

`npm run test:e2e` builds the app, serves it with `vite preview`, and drives Chromium through it. `vite preview` serves `/api` like Vercel and sends the security headers from `vercel.json`, so the tests run under the production Content-Security-Policy. Any CSP violation or uncaught error on a page fails the test. One-time setup: `npx playwright install chromium`.

The tests run against the **live Supabase project** and need `SUPABASE_SECRET_KEY` in `.env.local`. They sign in as the test admin (`surinder-test-admin@example.com`) and an E2E customer (`e2e.customer@example.com`, created on the first run). Sessions are minted server-side from a magic-link token, so no passwords are used and no emails are sent.

- `e2e/security.spec.js`: security headers, route guards for signed-out users and customers, off-site `?redirect=` values ignored, RLS checks (other profiles, owner notes, self-promotion), and API auth (401 without a session, 404 for quotations the caller can't see, 404 for unknown routes).
- `e2e/responsive.spec.js`: every main page on desktop and on a phone (Pixel 7) shows its heading and does not scroll sideways. Also checks that the navigation and the notification panel fit a phone screen.
- `e2e/flow.spec.js`: the full story through the UI. A customer sends an enquiry with two dishes, the owner starts a review and sends a per-person quotation, the customer is notified, downloads the PDF (checked to be a real PDF) and accepts, and the owner sees the confirmed event and the notification. Each detail page is also checked at phone width.
- `e2e/data-export.spec.js`: the owner's Excel downloads contain every record and write nothing to the database, and customers can't open the export page or read other customers' rows.
- `e2e/master.spec.js`: the Customer & Event Master lists every customer and event (counts compared with the database, including customers without events and every status), with search, sorting, records and the Excel file. It only reads, and customers are refused.
- `e2e/negotiation.spec.js`: the customer asks for a better price, the owner counter-proposes, rejects and accepts, every offer is a new version with its own PDF, earlier versions stay unchanged, and customers can't set prices or write the history. Needs migration `20261204090000_quotation_negotiation.sql`.
- `e2e/notifications.spec.js`: the notification panel after signing in on the real login form as customer and owner, on desktop and phone: order, paging, read/unread, live arrivals, links, and that each person only gets their own. It inserts notifications into the two test accounts only, then removes them.
- `e2e/whatsapp-consent.spec.js`: the WhatsApp checkbox is optional and unticked, consent can be given and withdrawn, changing the phone number ends it, the owner sees the status, and nobody can opt in someone else. Needs migration `20261203090000_whatsapp_consent.sql`. No messages are sent.
- `e2e/dish-images.spec.js`: dishes with a photo show it, with the right veg/non-veg mark, on the customer menu and in the enquiry's dish selection, on desktop and phone.

Everything else the tests create belongs to the E2E customer (venues are tagged `[E2E]`) and is deleted at the end of each run. Set `E2E_KEEP_DATA=1` to keep it for debugging, then run `npm run test:e2e:cleanup`. `npm run test:e2e:remove-account` also deletes the E2E customer account. Cleanup needs migration `20261128090000_server_cleanup_deletes.sql`.

## Environment variables

See `.env.example`.

- `VITE_*` variables are bundled into the browser. Only **public** values belong there (the Supabase URL and publishable key).
- `RESEND_API_KEY` (and the optional `PUBLIC_SITE_URL`) is **server-only** and used only by `api/quotation-email.js`, which emails the quotation PDF to the customer's registered address after the owner sends it. The portal delivery never depends on it.
- `GEMINI_API_KEY` (and the optional `GEMINI_*` model settings) and `SUPABASE_SECRET_KEY` are **server-only**. `SUPABASE_SECRET_KEY` is used by the menu-suggestion refunds and by the E2E test tooling. They are used only inside `/api` functions and set in Vercel's environment settings. Never prefix them with `VITE_`. In development, put them in `.env.local`: `npm run dev` serves `/api/*` from the `api/` folder and passes them only to those handlers. `src/lib/supabase.js` refuses to start if a secret key is configured for the browser.
- `.env` and `.env.local` are git-ignored.

## Database

The schema lives in `supabase/migrations/` and is applied in filename order:

| Migration           | Contents                                                                 |
| ------------------- | ------------------------------------------------------------------------ |
| `…_core_schema.sql` | Tables, constraints, indexes, snapshot and total-calculation triggers    |
| `…_rls_policies.sql`| Row Level Security policies and table/column privileges                  |
| `…_storage.sql`     | `dish-images` bucket (public read, admin write)                          |
| `…_seed_catalogue.sql` | Starter categories and cuisines (no dishes). Safe to re-run          |
| `…_storage_admin_select.sql` | Lets admins list and delete dish photos (needed for photo cleanup) |
| `…_enquiry_rpcs.sql` | `submit_enquiry` / `cancel_enquiry`: the only way customers create or cancel enquiries |
| `…_ai_suggestions.sql` | `claim_ai_suggestion()` rate limit (3/minute, 20/day per user) and `submit_enquiry` recording `source = 'ai'` for accepted suggestions |
| `…_menu_catalogue.sql` | Nullable dish `price` ("price on request"), the menu's five descriptive columns, and dish names unique per category |
| `…_ai_suggestion_refunds.sql` | `refund_ai_suggestion()`: gives back one suggestion slot when the AI provider fails or times out. Server-only (needs `SUPABASE_SECRET_KEY`), at most once per claim |
| `…_quotation_workflow.sql` | Owner enquiry status changes (`set_enquiry_status`) and the quotation lifecycle: create, save draft, send, revise, withdraw, discard, and the customer's accept/decline. Quotation tables become read-only through the API; all writes go through these functions |
| `…_notifications.sql` | Publishes `notifications` to Supabase Realtime (RLS still applies) and makes `read_at` set-once with the server's time (no backdating or marking unread) |
| `…_notifications_mark_unread.sql` | Lets people mark their own notifications as unread again. Read times are still the server's and can't be moved |
| `…_whatsapp_consent.sql` | WhatsApp consent on `profiles` (status, time, source, withdrawal time), `set_whatsapp_consent()`, and the server-only `whatsapp_recipient()` gate. **Apply before deploying the matching app version**, which reads these columns |
| `…_quotation_negotiation.sql` | `quotation_negotiations` (append-only log, read by RLS), `request_quotation_change()` for customers, `reject_quotation_request()` and an extended `send_quotation()` for the owner. **Apply before deploying the matching app version** |
| `…_quotation_emails.sql` | `quotation_emails` (one row per emailed version: status, Resend message id, attempts, last error; owner-read only) and the owner-only `begin_quotation_email()` / `finish_quotation_email()` used by `api/quotation-email.js` to prevent duplicate emails. **Apply before deploying the matching app version** |
| `…_staff_roles_audit.sql` | Phase 2 upgrade: `salesperson` role and staff status on `profiles`, `is_admin()` now requires an active account, enquiry assignment (`assign_enquiry`), salesperson read-only RLS on assigned records, a restrictive policy that shuts out deactivated users, the append-only `audit_log`, and privilege hardening. **Apply before deploying the matching app version**. Details: `docs/phase-2-staff-roles-security.md` |

### WhatsApp consent

No WhatsApp integration exists yet and nothing sends messages. Consent is stored on the customer's profile and covers `profiles.phone` only. Everyone starts as not opted in. Customers can opt in when registering, when sending an enquiry, or on their profile page, where they can also withdraw. Changing or removing the phone number withdraws consent. The owner sees the status on enquiries and, for every customer, in the Customers export, but can't change it.

Any future sender must call `whatsapp_recipient(customer_id)` with the secret key immediately before each message, and send only to the number it returns. `null` means don't send. Never send to an enquiry's `contact_phone`.

### Importing the official menu

`Menu_Portal_Classification.xlsx` is the customer-facing menu (337 vegetarian + 242 non-vegetarian dishes). `scripts/menu-import/generate_menu_import.py` (Python 3.10+, standard library only) checks the workbook and writes two SQL files to `supabase/imports/`:

```sh
python -I scripts/menu-import/generate_menu_import.py Menu_Portal_Classification.xlsx
```

Run `menu_portal_classification.dry_run.sql` in the SQL editor first. It performs the whole import, returns a report table, and rolls back. Then run `menu_portal_classification.apply.sql`. Both files are safe to re-run: dishes are matched by category + name. Re-running refreshes the workbook columns only, never prices, photos, allergens, descriptions or availability set in the app. Categories and cuisines are matched by name ignoring case and spacing, so no duplicates are created. Imported dishes have no price until an admin sets one.

Key rules enforced **in the database** (not just the UI):

- Every new sign-up gets a `customer` profile. No API user, including an admin, can change `role`.
- Customers see only their own enquiries, quotations and notifications, and never draft quotations or internal admin notes.
- Dish names and prices in enquiries and quotations are **snapshots** taken from the `dishes` table. Client-supplied prices are ignored. Editing or deleting a dish never changes history.
- Quotation totals (subtotal, charges, discount, GST, total, advance, balance) are computed by the database. A version is locked once sent; changes require a new revision.
- Logged-out visitors have no table access.
- Customers cannot insert or update enquiry tables directly; `submit_enquiry()` / `cancel_enquiry()` always act as the signed-in user.
- Enquiry status only changes through the database functions, which enforce the allowed transitions (an admin's direct `update … set status` is rejected). Quotations, versions and items cannot be written directly by anyone using the API, admins included. A quotation is sent, revised, withdrawn, accepted or declined only through validated functions, so a customer can only accept the exact version they were shown, before it expires. Enquiries can't be deleted through the API, and an account that has enquiries can't be deleted from the dashboard (`on delete restrict`) so business records survive.

### Adding dish images in bulk

`node scripts/dish-images/import_dish_images.mjs <folder>` checks a folder of JPEGs and its `manifest.csv` (`dish_name`, `menu_group`, `image_file`) against the live menu without changing anything. Add `--apply` to upload them to the `dish-images` bucket and set each dish's `image_path`. It needs `SUPABASE_SECRET_KEY` in `.env.local`. Dishes that already have an image, have no exact name match, share a name, or disagree on veg/non-veg are skipped and reported. Single photos can be added or replaced on the owner's dish page.

### Authentication setup (Supabase dashboard)

- **Authentication → URL Configuration**: set **Site URL** to the app's address (`http://localhost:5173` in development, the Vercel URL in production) and add `<app-url>/**` to **Redirect URLs**. Confirmation and password-reset links only work for listed URLs.
- **Email delivery**: Supabase's built-in email sender only delivers to members of your Supabase organisation and is heavily rate-limited. Configure custom SMTP (**Authentication → Emails → SMTP Settings**) before real customers sign up.
- Sessions use the PKCE flow, so confirmation and reset links must be opened in the same browser that requested them.

### Making someone an admin

Admins are promoted manually in the Supabase **SQL editor** (never through the app). The user must have signed up first:

```sql
update public.profiles set role = 'admin' where email = 'owner@example.com';
```

## Project structure

```
api/                  Vercel serverless functions (menu-suggestions.js, quotation-pdf.js)
  _lib/               Server-only helpers (quotation PDF layout); not routes
  _fonts/             Noto Sans (SIL Open Font License) embedded in PDFs for the ₹ sign
supabase/migrations/  SQL schema, RLS policies, storage policies
e2e/                  Playwright end-to-end tests; support/ holds sign-in, cleanup and fixtures
tests/unit/           Unit tests (`npm run test:unit`)
src/
  components/
    brand/            Logo and brand elements
    ui/               Reusable design-system components (Button, …)
    catalogue/        Dish photo, veg/non-veg mark, image picker
    quotation/        Read-only quotation document and totals, PDF download button
    notifications/    Notification bell, panel, full card, dashboard card
    feedback/         Alerts, loaders, empty states, confirm dialog
  constants/          Labels that mirror database CHECK constraints; business.js (details printed on PDFs)
  hooks/              useForm, useAsync
  layouts/            Public, customer and admin layouts
  pages/
    public/           Marketing / landing pages
    auth/             Login, register, password reset                     – Phase 3
    customer/         Customer portal pages                               – Phase 3+
    admin/            Admin portal pages                                  – Phase 3+
    shared/           Pages used by both portals (notifications)
  lib/                Supabase client and configuration
  services/           Database service functions (one file per domain)    – Phase 4+
  ai/                 Client-side calls to the /api AI endpoints
  export/             Owner data export: paged reads, sheet definitions, .xlsx writer
  notifications/      Live notifications context (Supabase Realtime)
  utils/              Small shared helpers
```

Import from `src` with the `@/` alias, for example `import Button from '@/components/ui/Button.jsx'`.

## Design system

Colour tokens: `ivory` (backgrounds), `forest` (primary), `burgundy` (accent and destructive), `gold` (highlights), `ink` (text). Fonts: `font-display` (Cormorant Garamond) for headings and `font-sans` (Manrope) for body text. All tokens are defined in `src/index.css` under `@theme`.

## Roadmap

1. ✅ Project foundation: Vite, React, Tailwind, routing, design tokens, Git
2. ✅ Supabase connection, database schema, RLS policies
3. ✅ Authentication, profiles, protected customer and admin layouts. Verified live: sign-up and profile creation, login, logout, password change, route protection, customer blocked from admin, and the RLS checks (no self-promotion, own-profile-only). The email links themselves (confirmation and reset) depend on email delivery; re-test them once custom SMTP is configured.
4. ✅ Dish management (admin: dishes with photos, categories, cuisines) and menu browsing (customer: search, cuisine/diet/range filters). Verified live 21 Nov 2026, including RLS (customers read-only, hidden categories invisible) and photo upload/cleanup
5. ✅ Enquiry submission and tracking: a four-step enquiry form (event, optional dishes from the live menu, contact/budget, review) that autosaves a draft; enquiry list and detail pages with a status timeline; cancel while submitted or under review. Submission goes through a validated database function (prices snapshotted from `dishes`, max 10 enquiries per customer per day). Verified live 21 Nov 2026
6. 🚧 AI menu recommendations: a "Suggest a menu" panel on the enquiry Menu step. `api/menu-suggestions.js` checks the caller's Supabase session, loads the catalogue with the caller's own token (RLS applies), claims a rate-limit slot, and asks Google Gemini (`gemini-4-hydrogen` with low thinking, then `gemini-3.5-flash-lite` and `gemini-3.5-flash` as fallbacks; JSON response schema; override with `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL` (comma-separated) / `GEMINI_THINKING_LEVEL`) to choose dishes by reference and name from that catalogue only. Gemini models are often overloaded ("high demand" 503s or hung requests), so the requests are hedged (`api/_lib/gemini.js`): a model that fails hands over at once, one still running after 20 s (fallbacks: 10 s) gets the next model started alongside it, and the first answer wins. Unknown references are dropped, and a reference whose name disagrees is matched by exact name or dropped, so every reason belongs to its dish and names and prices always come from the database. Customers add suggestions one at a time or all at once; accepted dishes are stored with `source = 'ai'`. If the AI provider fails, times out or returns unusable output, the customer's daily slot is refunded (server-only, at most once per claim). Verified 21 Nov 2026 with mocked AI responses against the live database (64 handler checks) and on PostgreSQL 17 (33 refund/concurrency checks). Fixed 7 Dec 2026: suggestions failed with "Our menu assistant is busy" when the primary hung and the single fallback was also overloaded; checked live (handler and UI) with the hedged three-model chain. Pending: wider live AI checks (dietary rules, prompt injection)
7. ✅ Admin enquiry management and quotation builder: an Enquiries area for the owner (status filters, search, detail page with contact links, internal notes and a status history), and status actions (start review, decline or cancel with an optional message to the customer, mark completed on or after the event date). The quotation builder starts from the customer's requested dishes. It supports itemised or per-person pricing, custom items, additional charges, a fixed or percentage discount, GST, an advance, a validity date, terms and a note, with a live totals preview. Totals are always recalculated by the database. Sending locks the version; changes go out as revisions, and the customer always sees the latest one. Customers review the quotation in their account and accept it (the event is confirmed) or decline it with a note (the enquiry returns to review, and the note is kept as an internal note). Amounts above ₹1,000 crore are rejected with a clear message. Verified live 22 Nov 2026 against the Supabase project with the test admin and two test customers (300 automated checks, plus one mis-scoped check verified by hand): status transitions and history, internal notes, quotation creation, sending, revisions, withdrawal, discard, customer accept/decline (including a simultaneous accept and decline), cross-customer isolation, and blocked direct writes by customers and admins. Totals (GST, discounts, advance, rounding) were matched to the paisa against an exact calculation and the client preview in 56 cases, 40 of them randomised. Earlier verified on PostgreSQL (PGlite, 88 checks). Expiry at the end of the validity date was verified on PGlite only, because a quotation can't be sent with a past date
8. 🚧 PDF quotations and in-app notifications: `api/quotation-pdf.js` builds an A4 PDF of any quotation version on the server (pdfkit, embedded Noto Sans for ₹). It reads with the caller's own session, so RLS decides access: customers get only versions sent to them, and the owner can also preview drafts. Anything else is a plain 404. The PDF prints the database's saved totals, the total in words (lakh/crore), and the customer, event and business details. Superseded, withdrawn, declined, expired and draft versions are watermarked. The layout follows the company letterhead (logo in `api/_assets`, address, mobile numbers). A version without its own terms prints the standard notes from `src/constants/business.js`, with the payment note built from that quotation's advance and balance. Download buttons are on the customer quotation page and the owner's quotation page and editor. In-app notifications: a large panel that opens after every sign-in (customer and owner) and from the bell, with an unread count, live updates (Supabase Realtime), full messages, links and read/unread controls; a notification history page (also delete); and a latest-notifications card on both dashboards. Opening the panel never marks anything as read. Links in notifications are followed only within the app. Email notifications are planned for a later phase. Pending: apply `…_notifications.sql` and `…_notifications_mark_unread.sql`, live checks, and a production PDF download after deploy
9. 🚧 Security, responsiveness and end-to-end testing: security headers on every response (`vercel.json`: a strict Content-Security-Policy with no inline or eval scripts, no framing, HSTS, nosniff, a strict referrer policy, a locked-down permissions policy, COOP) and long-lived caching for hashed assets. A Playwright suite (see [Testing](#testing)) covers the headers, route guards, open redirects, RLS spot checks, API auth, phone and desktop layouts of every main page, and the full enquiry → quotation → PDF → acceptance flow. Fixed: the notification panel ran off the left edge of the screen on phones. Migration `…_server_cleanup_deletes.sql` lets server-side roles (never app users) delete sent quotation versions, so test data can be removed. 59 tests pass locally against the live project (23 Nov 2026). Pending: apply the migration, check the headers on the deployed site (sign-in, menu photos, PDF download, live notifications)
10. ✅ Owner data export: `/admin/export` downloads customers, enquiries and events, or everything, as Excel workbooks built in the browser. It is read-only and uses the owner's own session, so RLS decides access. Text that looks like a formula is stored as plain text

### Quotation negotiation

A customer with an open quotation can use "Request Better Price" to send a budget, a new guest count or menu changes, with a message. It never changes the quotation, which they can still accept meanwhile. One request can be open at a time. The owner sees requests on the dashboard, under Enquiries → Price requests, and on the quotation, and answers by:

- **Accept or counter-propose**: opens a revision in the quotation editor. Sending it creates a new locked version with its own PDF and notifies the customer. "Accept" fills in the customer's terms first, and the database refuses to call it an acceptance if the total is above their budget or the guest count differs.
- **Reject**: the quotation stays open unchanged.

The customer then accepts or declines through the usual workflow. Each step is logged with the user, time, amount and message in `quotation_negotiations`, which nobody can edit through the API. The history appears on the quotation, in the Customer & Event Master and in the Excel exports.

### Customer & Event Master

`/admin/master` has one row per event, plus one row for each customer without an event. `/admin/master/:customerId` shows one customer's complete record. Both are read-only and use the owner's own session, so RLS decides access. The page and its Excel file (Customer Master, Event Master, Consolidated Customer & Event) are built from the same rows in `src/export/master.js`, and the Excel columns reuse the ones from the data export. Every row of every table is read, and paging only limits what is drawn. The Excel file ignores the page's filters. The database has no payment records, so an accepted quotation shows its advance and balance payable with payment status "Not recorded".

## Deployment (Vercel)

Before launch: remove the test accounts (the test admin and the earlier test customers, plus `npm run test:e2e:remove-account` for the E2E customer). Then fill in the remaining business details printed on quotation PDFs in `src/constants/business.js` (email, GSTIN, payment details; the address and phone are set). Anything left `null` is simply left off the PDF.

Framework preset: **Vite**. Build command: `npm run build`. Output directory: `dist`. `vercel.json` rewrites every non-`/api` route to `index.html` so client-side routes work on refresh.
