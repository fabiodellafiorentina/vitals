-- Service settings managed from the admin page (connector registry): on/off switch and the app credentials each
-- service declares (e.g. Withings Client ID/Secret), encrypted with VITALS_SECRET (HKDF info "service:<id>").
-- No row = enabled, credentials from the Worker's secrets if present (e.g. WITHINGS_CLIENT_ID).
CREATE TABLE services (
	provider   TEXT PRIMARY KEY,
	enabled    INTEGER NOT NULL DEFAULT 1,
	settings   TEXT,
	updated_at TEXT NOT NULL
);
