-- People invited to vitals. Created from the CLI (npm run user -- add ...); they fill in the rest themselves.
-- Invite codes are not here: they live in KV as invite:<code> -> user id (deleting the key revokes access).
CREATE TABLE users (
	id                    TEXT PRIMARY KEY,   -- short slug, e.g. "fabio"
	first_name            TEXT NOT NULL,
	last_name             TEXT,
	other_names           TEXT,               -- other ways the person is named in documents, comma separated
	birth_date            TEXT,               -- YYYY-MM-DD
	email                 TEXT,
	notes                 TEXT,
	garmin_key            TEXT,               -- Garmin Personal API key, AES-GCM encrypted with VITALS_SECRET
	garmin_connected_at   TEXT,
	withings_user_id      TEXT,               -- tokens in KV under withings:token:<id>
	withings_connected_at TEXT,
	created_at            TEXT NOT NULL,
	updated_at            TEXT NOT NULL
);

-- One row per uploaded PDF; the file itself lives in R2 under file_key. Each plan belongs to one user.
CREATE TABLE plans (
	id          TEXT PRIMARY KEY,
	user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	type        TEXT NOT NULL CHECK (type IN ('training', 'nutrition')),
	title       TEXT NOT NULL,
	author      TEXT,
	valid_from  TEXT NOT NULL,  -- YYYY-MM-DD
	valid_to    TEXT,           -- YYYY-MM-DD, NULL = until replaced
	notes       TEXT,
	file_key    TEXT NOT NULL,
	file_name   TEXT NOT NULL,
	file_size   INTEGER NOT NULL,
	pages       INTEGER,
	text        TEXT NOT NULL,  -- layout-preserving text, extracted in the browser at upload
	uploaded_at TEXT NOT NULL
);

CREATE INDEX plans_user_type_from ON plans (user_id, type, valid_from DESC);
