-- ============================================================================
-- fred's auto electrical: google calendar sync columns on appointments
-- safe to run more than once in the supabase sql editor. the full script
-- (fred_database_full.sql) already has both columns, so on a database made
-- from it this changes nothing
--
-- google_event_id: id of the matching event on the shop's google calendar,
--   so a reschedule can update that event and a cancel can delete it.
--   null until the calendar-sync edge function has created the event
-- sync_status: 'synced' once google has the latest version of the appointment,
--   'failed' when google rejected the last call, 'pending' when no call has
--   finished yet. the appointments page shows a "not synced" warning with a
--   retry button for open appointments that aren't 'synced'
--
-- reuses the sync_status enum ('pending','synced','failed') from the full
-- script; it is not created here
-- ============================================================================

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS google_event_id varchar(255);

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS sync_status sync_status NOT NULL DEFAULT 'pending';
