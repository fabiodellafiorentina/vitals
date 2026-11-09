-- Invite codes move from KV to D1: D1 reads are consistent right after a write, KV listings are not
-- (a code just created could be missing from the list, and so escape a revoke).
-- NULL = access revoked. Existing KV codes are copied with: npm run user -- migrate-codes
ALTER TABLE users ADD COLUMN invite_code TEXT;
CREATE UNIQUE INDEX users_invite_code ON users (invite_code);
