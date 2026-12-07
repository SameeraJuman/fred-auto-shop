-- ============================================================================
-- fred's auto electrical: when a staff account was deactivated
-- safe to run more than once in the supabase sql editor
--
-- deactivated_at: set by the manage-staff edge function when an admin
--   deactivates an account, and cleared back to null on reactivation.
--   null for active accounts, and for accounts deactivated before this column
--   existed (the staff page then shows the badge without a date)
--
-- no policy or grant changes are needed: the existing profiles policies let
-- every active member read profiles and only admins update them
-- ============================================================================

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;
