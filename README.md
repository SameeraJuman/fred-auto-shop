# Fred's Auto Electrical management system

A web app that runs the day-to-day work of Fred's Auto Electrical, an auto electrical repair shop. Staff register customers and their vehicles, track each repair job from drop-off to delivery (photos, parts used, receipt and payment), and book customer appointments that are copied to the shop's Google Calendar with reminders. Admins also get reports, parts restock alerts and staff account management.

**Live site:** https://fred-auto-shop.netlify.app

## Features

**Sign in and set password**
- Email and password sign-in. Each role lands on its own dashboard.
- New employees are invited by email and choose their password on the set-password page before they can sign in.

**Dashboards** (staff and admin)
- Counts of open jobs, overdue jobs and today's appointments, a list of jobs needing attention, today's appointments (pending or done) and recent jobs, with a search box.
- Quick add for jobs, appointments and customers.
- The admin dashboard also shows parts that need restocking.

**Jobs**
- A jobs list with search and status filters.
- A job drawer for editing: status (not started, in progress, awaiting parts, overdue, ready for pickup, delivered), before/after photos, parts used, and the receipt and amount paid at delivery.
- Jobs past their expected completion date are flagged overdue.

**Customers and customer details**
- A customer list with search, and CSV and print export.
- A details page with the customer's vehicles and job history, a printable history and a CSV export.

**Appointments**
- Calendar and list views. Staff book, edit, reschedule, cancel, complete or mark appointments as missed.
- Every appointment is copied to the shop's shared Google Calendar with a popup reminder. The reminder can be turned off or set to fire at the start of the appointment.
- If a sync fails, the appointment is still saved, and a "not synced" warning with a **Retry** button appears.

**Parts alerts** (admin only)
- A parts list with usage thresholds. A part shows under "Needs restocking" once its usage over the alert period reaches the threshold.

**Reports** (admin only)
- Jobs completed, job status, missed appointments and sales by period, with CSV and PDF export.
- Missed appointments can be rebooked from here.

**Staff management** (admin only)
- Invite employees by email.
- Deactivate or reactivate accounts. The last active admin can't be deactivated.
- Share the shop calendar with staff through **Sync calendar access**.

## User roles

| | Staff | Admin |
| --- | --- | --- |
| Customers, vehicles, jobs, appointments | view, add and edit | everything staff can do |
| Delivered jobs | read only | can still edit them |
| Delete customers, vehicles or jobs | no | yes |
| Move a job to another customer | no | yes |
| Correct or remove a sales record | no | yes |
| Parts alerts, reports, staff management | no (redirected to the staff dashboard) | yes |

Hiding pages is only for convenience. The real checks are Supabase row level security policies, database triggers and role checks inside the edge functions.

## Tech stack

- **Frontend:** HTML, Tailwind CSS v4 and plain JavaScript (ES modules), built with Vite as a multi-page app
- **Backend:** Supabase: Auth, PostgreSQL with row level security, Storage (job photos) and Edge Functions (Deno)
- **Integrations:** Google Calendar API
- **Hosting:** Netlify
- **Design:** designed in Figma

## Design

The screens were designed in Figma before they were built: [Figma prototype](https://www.figma.com/design/B7bFMEtC1lRwN2Znk7Uj1O/fred-management-system?node-id=0-1&t=T92Gl89GbZ7gOUc1-1).

## Screenshots

Screenshots of the live site with demo data. The rest (sign in, set password, admin dashboard, customers, parts alerts, reports, staff) are in [`design/screenshots/`](design/screenshots/).

**Dashboard**

![Staff dashboard](design/screenshots/staff-dashboard.png)

**Jobs**

![Jobs page](design/screenshots/jobs-pg.png)

**Appointments**

![Appointments page](design/screenshots/appointments-pg.png)

**Customer details**

![Customer details page](design/screenshots/customers-details.png)

## Getting started

**Prerequisites**
- Node.js 20.19+ or 22.12+ (required by Vite 8)
- A Supabase project
- The Supabase CLI, only if you deploy edge functions

**Steps**

```bash
git clone https://github.com/SameeraJuman/fred-auto-shop.git
cd fred-auto-shop
npm install
cp .env.example .env    # then fill in the two values
npm run dev             # http://localhost:5173
npm run build           # production build in dist/ (npm run preview serves it)
```

`.env` needs two variables:

| Variable | What it is |
| --- | --- |
| `VITE_SUPABASE_URL` | your Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | your project's public anon key |

Only the anon key goes in `.env`. Everything prefixed with `VITE_` ends up in the browser, so never put a service role key or a Google credential there. `.env` is git-ignored.

## Database setup

Run these in the Supabase SQL editor, in this order:

| # | File | Notes |
| --- | --- | --- |
| 1 | `database/fred_database_full.sql` | full schema: types, tables, functions, triggers, RLS policies, reporting views, the `job-photos` storage bucket and grants |
| 2 | `database/add_reminder_enabled.sql` | reminder on/off column on appointments |
| 3 | `database/add_google_calendar_sync.sql` | `google_event_id` and `sync_status` columns on appointments |
| 4 | `database/allow_reminder_at_start.sql` | allows a reminder lead time of 0 (at start) |
| 5 | `database/grant_service_role_privileges.sql` | **required on every project.** Without it, the edge functions fail with `42501 permission denied` |
| 6 | `database/add_deactivated_at.sql` | **required on every project.** Adds `deactivated_at` to profiles, which the staff page and `manage-staff` use |

On a new project, the full schema already includes steps 2 to 4. They are safe to run more than once, so running them anyway does no harm. On an older project, run whichever ones it's missing. Steps 5 and 6 are needed on every project, and both are also safe to run more than once.


**Test data only. Never run these on the real shop database:**

| File | Notes |
| --- | --- |
| `database/fake_data.sql` | sample parts, customers, vehicles, jobs, a sale and missed appointments. Run after the schema |
| `database/appointments_demo_data.sql` | more customers and appointments around today's date. Run after `fake_data.sql` |

## Google Calendar setup for staff

Appointments sync to the shop calendar automatically. Staff only need these steps to view it in their own Google Calendar.

1. Use a Google account with the same email as your staff account.
2. Ask an admin to click **Sync calendar access** on the Staff management page if you haven't received a sharing email.
3. Open the sharing email from Google and add the calendar.
4. To get reminders, open Google Calendar on a computer, go to Settings, select the shop calendar and add event notifications. On your phone, make sure the calendar is ticked and notifications are allowed.

The shop's phone should be signed in to the shop Google account (fredsautoelectrical@gmail.com) to receive the reminders set in the app.

## Edge functions and secrets

All five are in `supabase/functions/`. Each one checks the caller's sign-in itself, so they run with `verify_jwt = false` (see `supabase/config.toml`).

| Function | What it does |
| --- | --- |
| `invite-employee` | an active admin invites an employee by email with a role; the email links to the set-password page |
| `complete-activation` | the invited employee sets their password (8 to 72 bytes) and their account is activated |
| `manage-staff` | an admin deactivates or reactivates an account |
| `calendar-sync` | creates, updates or deletes the Google Calendar event for an appointment |
| `calendar-access` | an admin shares the shop calendar with staff as readers, or removes their access |

`calendar-sync` and `calendar-access` share `_shared/google.ts`, so redeploy both after changing it. Deploy with:

```bash
supabase functions deploy <name> --no-verify-jwt
```

**Secrets** (Supabase → Edge Functions → Secrets; never in `.env` or git):

| Secret | Used by |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | calendar functions: the shop's Google Cloud OAuth client |
| `GOOGLE_REFRESH_TOKEN` | calendar functions: the shop Google account's refresh token, with the `calendar.events` and `calendar.acls` scopes |
| `GOOGLE_CALENDAR_ID` | calendar functions: the shared shop calendar |
| `SITE_URL` | the site address (https://fred-auto-shop.netlify.app). The calendar functions accept browser calls from it and from `http://localhost:5173`. `invite-employee` falls back to it for the invite link |

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to every function automatically.

**Supabase auth URL settings** (Authentication → URL Configuration):
- **Site URL:** `https://fred-auto-shop.netlify.app`
- **Redirect URLs:** `https://fred-auto-shop.netlify.app/pages/set-password.html`, plus `http://localhost:5173/pages/set-password.html` for local development. The invite email sends people to the set-password page of the site the admin invited them from.

The Google OAuth consent screen uses the app's public privacy policy at https://fred-auto-shop.netlify.app/pages/privacy.html.

## Keyboard shortcuts

Press **?** anywhere in the app for the full list.

| Key | Where | Action |
| --- | --- | --- |
| `Ctrl/Cmd + K` | anywhere | search customers, jobs and plates |
| `/` | dashboard, jobs, customers, parts | search this page |
| `N` | most pages | new job / customer / appointment / part / staff invite |
| `B` / `C` | dashboard | new appointment / add customer |
| `E` | customer details | edit customer |
| `T` / `V` | appointments | jump to today / switch calendar and list |
| `Ctrl/Cmd + Enter` | forms | save |
| `Esc` | anywhere | close the open window, menu or search |

Single-letter keys don't fire while you're typing, and staff never get admin-only shortcuts.

## Project structure

```
├── index.html            sign-in page
├── pages/                one html file per page (set-password, dashboard, jobs, customers, appointments, privacy)
│   └── admin/            admin-only pages: dashboard, parts, reports, staff
├── src/
│   ├── css/              main.css: tailwind setup, theme colours and shared component classes
│   └── js/
│       ├── lib/          the shared supabase client
│       ├── shared/       page setup, sidebar, top bar, skeletons, animations, toasts, shortcuts
│       ├── auth/         sign-in and set-password
│       ├── dashboard/    dashboards and quick add
│       ├── jobs/         jobs list, job drawer, new job box
│       ├── customers/    customers list, details page, modals, printable history
│       ├── appointments/ appointments page, drawer, modals, calendar sync
│       └── admin/        parts alerts, reports, staff management, invitations
├── supabase/
│   ├── config.toml       supabase cli and edge function settings
│   └── functions/        edge functions, plus _shared/google.ts for the calendar ones
├── database/             schema, change scripts and test data
├── design/screenshots/   screenshots of the live site (not part of the build)
├── vite.config.js        lists every page as a build input
└── netlify.toml          netlify build settings (npm run build, publish dist/)
```

## Branch workflow

- `dev` is the development branch. Feature branches (for example `feature/google-calendar`) branch off it.
- `main` is production, and it's the branch Netlify deploys.
- Changes go in by pull request: feature branch → `dev`, then `dev` → `main` for a release.
