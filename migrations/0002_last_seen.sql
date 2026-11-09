-- When the person last used vitals (personal page or Claude). Updated at most once an hour.
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
