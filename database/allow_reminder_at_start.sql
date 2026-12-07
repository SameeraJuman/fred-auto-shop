-- ============================================================================
-- fred's auto electrical: allow a reminder "at start of appointment"
-- reminder_lead_minutes used to need to be more than 0; 0 now means the popup
-- shows when the appointment starts. the default stays 60
-- safe to run more than once in the supabase sql editor
--
-- the old check was written inline in create table, so postgres named it
-- itself. instead of guessing that name, this finds every check constraint on
-- appointments that covers only reminder_lead_minutes and drops it, then adds
-- the new one under a fixed name
-- ============================================================================

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att
      ON att.attrelid = con.conrelid
     AND att.attname = 'reminder_lead_minutes'
    WHERE con.conrelid = 'public.appointments'::regclass
      AND con.contype = 'c'
      AND con.conkey = ARRAY[att.attnum]
  LOOP
    EXECUTE format('ALTER TABLE public.appointments DROP CONSTRAINT %I', c.conname);
    RAISE NOTICE 'dropped constraint %', c.conname;
  END LOOP;
END $$;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_reminder_lead_minutes_check CHECK (reminder_lead_minutes >= 0);

-- unchanged, repeated so the intent is clear
ALTER TABLE public.appointments
  ALTER COLUMN reminder_lead_minutes SET DEFAULT 60;
