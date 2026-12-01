# Fred's Auto Electrical

A web app for running Fred's Auto Electrical, an auto electrical repair shop. Staff use it to register customers and their vehicles, track repair jobs from drop-off to delivery, record parts used and payments, and book customer appointments with reminders. Admins also get reports, parts restock alerts and staff account management.

**Live site:** https://fred-auto-shop.netlify.app

## Features

- **Jobs:** register a job for a customer's vehicle, move it through its statuses (not started, in progress, awaiting parts, overdue, ready for pickup, delivered), attach before/after photos, record parts used, and capture the receipt and amount paid at delivery.
- **Customers and vehicles:** a customer list with search, a details page with each customer's vehicles and service history, and a printable history.
- **Appointments:** calendar and list views. Staff book, edit, reschedule, cancel, complete or mark appointments as missed. Every appointment is copied to the shop's shared Google Calendar with a popup reminder (see [Google Calendar sync](#google-calendar-sync)).
- **Dashboards:** today's appointments and job counts, with quick-add for customers and appointments.
- **Admin:** reports (completed jobs, new customers, turnaround, missed appointments, revenue, CSV/PDF export), parts restock alerts and staff invitations.

## Stack

| Part | What we use |
| --- | --- |
| Frontend | Vite multi-page app, plain HTML, JavaScript (ES modules) and Tailwind CSS v4 |
| Backend | Supabase: Auth, Postgres with row level security, Storage (job photos) and Edge Functions (Deno) |
| Hosting | Netlify (builds with `npm run build` and serves `dist/`) |
| Integrations | Google Calendar API v3 for appointment reminders |

## Running it locally

You need Node.js 20 or newer, and a Supabase project (or a local one started with the Supabase CLI).

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your project's values:

   ```bash
   VITE_SUPABASE_URL=
   VITE_SUPABASE_ANON_KEY=
   ```

   Only the public anon key goes here. Never put a service role key or a Google credential in `.env`, because everything prefixed with `VITE_` ends up in the browser.

3. Set up the database. On a new project, run `database/fred_database_full.sql` in the Supabase SQL editor. On an existing project, run the smaller `database/add_*.sql` scripts it's missing; they are safe to run more than once. On every project, new or existing, also run `database/grant_service_role_privileges.sql`. It gives the `service_role` key access to the tables, and the edge functions (such as calendar sync) fail with `42501 permission denied` without it. It is safe to run more than once. `database/fake_data.sql` and `database/appointments_demo_data.sql` add sample data.

4. Start the dev server:

   ```bash
   npm run dev
   ```

   The app runs at http://localhost:5173. Staff accounts are created by an admin from the Staff page, which emails a set-password link.

Other scripts: `npm run build` builds into `dist/`, and `npm run preview` serves that build.

## Folder structure

```
├── index.html                 sign-in page
├── pages/                     one html file per page
│   ├── dashboard.html, jobs.html, customers.html, customer-details.html,
│   │   appointments.html, set-password.html
│   └── admin/                 admin-only pages (dashboard, parts, reports, staff)
├── src/
│   ├── css/main.css           tailwind setup, theme colours and shared component classes
│   └── js/
│       ├── lib/supabase.js    the one supabase client the whole app shares
│       ├── shared/            sidebar, top bar, page setup, toasts, confirm dialog, shortcuts
│       ├── auth/              sign-in and set-password
│       ├── dashboard/         dashboards and the quick-add box
│       ├── jobs/              jobs list, job drawer and new job box
│       ├── customers/         customers list, details page, modals, printable history
│       ├── appointments/      appointments page, drawer, new/edit/reschedule box, calendar sync
│       └── admin/             reports, parts alerts, staff management, invitations
├── supabase/
│   ├── config.toml            local supabase and edge function settings
│   └── functions/             edge functions (invite-employee, complete-activation,
│                              manage-staff, calendar-sync, calendar-access),
│                              plus _shared/google.ts used by both calendar functions
├── database/                  full schema script, add-on migration scripts and sample data
├── design/                    page prototypes and screenshots
├── vite.config.js             lists every page as a build input
└── netlify.toml               netlify build settings
```

## Google Calendar sync

Every appointment is copied to one shared Google Calendar that belongs to the shop's Google account, so the shop phone gets a popup reminder before each visit.

### How it works

1. A staff member books, edits, reschedules, cancels or changes the reminder on an appointment, from the appointments page, the dashboard quick-add or the reports page. The app saves it to the database first.
2. The browser then calls the `calendar-sync` Edge Function with only the appointment id and an action (`create`, `update` or `delete`).
3. The function:
   - checks the caller is a signed-in, active staff member or admin
   - loads the appointment, customer and vehicle from the database itself
   - gets a Google access token using the shop account's refresh token
   - creates, updates or deletes the event on the shop calendar
4. The event runs for 60 minutes in the `America/Guyana` time zone. It has one popup reminder at the appointment's reminder lead time (for example 1 or 2 hours before), or no popup if the reminder is turned off. The title is the customer and service, and the description has the contact number, vehicle and reference.
5. The function saves the Google event id in `appointments.google_event_id` and sets `appointments.sync_status` to `synced`, or to `failed` if Google refused.

What each action does to the calendar:

| In the app | On the calendar |
| --- | --- |
| Booked (including rebooking a missed appointment) | event created |
| Edited, rescheduled or reminder changed | event updated |
| Cancelled | event deleted |
| Completed or missed | event left as a record |

Rescheduling a missed appointment books a new appointment with its own event. The missed one stays, so the missed appointments report stays accurate.

**If the sync fails,** the appointment is still saved. The page shows a "not synced to Google Calendar" warning, and the appointment's card and drawer show a **Retry** button. Upcoming appointments booked before the sync existed show the same warning, so Retry adds them to the calendar too.

**Repeated calls are safe.** Each event id is made from the appointment's id, so a double click or a retry can't create a second event. Deleting an event that's already gone counts as success.

### Sharing the calendar with staff

Staff see the shop calendar in their own Google Calendar as a **reader**: they can see event details but can't edit events in Google, because the app is the source of truth. The `calendar-access` Edge Function handles this, and only active admins can call it.

| On the staff page | On the shop calendar |
| --- | --- |
| Invite a staff member | shared with their email as reader (Google emails them a notice) |
| Deactivate an account | their access is removed |
| Reactivate an account | shared again |
| **Sync calendar access** button | every active account is shared with, every deactivated one is removed |

- The function looks up the email in `profiles` itself; the browser only sends the profile id.
- Sharing only adds a reader rule when the person has no rule yet. Someone who already has reader or writer access keeps it (an admin's own account may have been added as a writer on purpose).
- Removing access deletes a reader or writer rule. The calendar **owner** (the shop account) is never changed or removed.
- The invite or deactivation is always saved first. If Google refuses, the page shows an amber warning and the admin can try again with **Sync calendar access**, which is safe to run as often as needed. Sync doesn't re-send the notice email to people who already have access.

**Staff need a Google account** (for example Gmail) on the email they were invited with to open the shared calendar. If an email isn't a Google account, sync lists that person as failed.

### Secrets

These are set as Supabase Edge Function secrets (Project settings → Edge Functions → Secrets, or `supabase secrets set NAME=...`). They are never in the frontend, `.env` or git.

| Secret | What it is |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client id of the shop's Google Cloud project |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret for that client |
| `GOOGLE_REFRESH_TOKEN` | refresh token for the shop's Google account, with the `https://www.googleapis.com/auth/calendar.events` scope (appointment events) and the `https://www.googleapis.com/auth/calendar.acls` scope (sharing the calendar with staff) |
| `GOOGLE_CALENDAR_ID` | id of the shared shop calendar |
| `SITE_URL` | the site's address. The function accepts browser calls from this and from `http://localhost:5173`, so update it to the Netlify URL when deploying |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase automatically.

The OAuth consent screen of the shop's Google Cloud project uses the app's public privacy policy: https://fred-auto-shop.netlify.app/pages/privacy.html (the page is `pages/privacy.html`).

### Database columns

On `appointments` (added by `database/add_google_calendar_sync.sql`):

- `google_event_id`: the matching Google event, used to update or delete it.
- `sync_status` (`pending`, `synced` or `failed`): whether Google has the latest version. The "not synced" warning is based on this.

### Deploying the functions

```bash
supabase functions deploy calendar-sync --no-verify-jwt
supabase functions deploy calendar-access --no-verify-jwt
```

Both check the caller's sign-in themselves. Both import `supabase/functions/_shared/google.ts`, so redeploy both after changing it.

If Google stops accepting the refresh token (for example, the shop account's password was changed or access was removed), syncs fail with a message saying the Google sign-in has expired. Create a new refresh token for the shop account and update `GOOGLE_REFRESH_TOKEN`. If the token is missing the `calendar.acls` scope, sharing fails with a message asking to reconnect with calendar sharing allowed.
