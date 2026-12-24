-- The time zone's current offset and when it ends. Looking it up costs more than a whole check may use.
ALTER TABLE settings ADD COLUMN zone_clock TEXT;
