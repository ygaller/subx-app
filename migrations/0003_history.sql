-- First day the regular checks covered. Empty until the months before it have been loaded.
ALTER TABLE sync_state ADD COLUMN tracked_from TEXT;
