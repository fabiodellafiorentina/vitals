-- Connector registry: one row per (user, service) instead of per-service columns on users.
-- secret = credentials encrypted with VITALS_SECRET (HKDF info "<provider>-key"), external_id = the person's id
-- on the service (e.g. Withings user id). Existing Garmin keys and Withings links are copied as they are,
-- so nobody has to reconnect.
CREATE TABLE connections (
	user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	provider     TEXT NOT NULL,
	external_id  TEXT,
	secret       TEXT,
	connected_at TEXT NOT NULL,
	PRIMARY KEY (user_id, provider)
);

INSERT INTO connections (user_id, provider, external_id, secret, connected_at)
	SELECT id, 'garmin', NULL, garmin_key, COALESCE(garmin_connected_at, updated_at) FROM users WHERE garmin_key IS NOT NULL;
INSERT INTO connections (user_id, provider, external_id, secret, connected_at)
	SELECT id, 'withings', withings_user_id, NULL, COALESCE(withings_connected_at, updated_at) FROM users WHERE withings_user_id IS NOT NULL;

ALTER TABLE users DROP COLUMN garmin_key;
ALTER TABLE users DROP COLUMN garmin_connected_at;
ALTER TABLE users DROP COLUMN withings_user_id;
ALTER TABLE users DROP COLUMN withings_connected_at;
