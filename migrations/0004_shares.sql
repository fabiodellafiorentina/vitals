-- Read-only sharing between users: owner_id lets viewer_id read their data through Claude.
-- Created when the viewer redeems a one-time code the owner generated (share_codes, valid 24 h).
CREATE TABLE shares (
	owner_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	viewer_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	created_at TEXT NOT NULL,
	PRIMARY KEY (owner_id, viewer_id)
);
CREATE INDEX shares_viewer ON shares (viewer_id);

CREATE TABLE share_codes (
	code       TEXT PRIMARY KEY,
	owner_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL
);
CREATE INDEX share_codes_owner ON share_codes (owner_id);
