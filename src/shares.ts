import { newCode } from "./codes";
import { normalizeCode } from "./utils";

/** A person as seen in sharing lists. */
export type PersonRef = { id: string; firstName: string; lastName: string | null; since?: string };

export class ShareError extends Error {}

const CODE_TTL_MS = 24 * 3_600_000;

/**
 * Read-only sharing: the owner generates a one-time code, the viewer redeems it, and from then on
 * the viewer can ask Claude about the owner's data. Either side can end it.
 */
export class ShareStore {
	constructor(private db: D1Database) {}

	/** The owner's pending code, if any (one at a time). */
	async pendingCode(ownerId: string): Promise<{ code: string; expiresAt: string } | null> {
		const r = await this.db
			.prepare("SELECT code, expires_at FROM share_codes WHERE owner_id = ? AND expires_at > ?")
			.bind(ownerId, new Date().toISOString())
			.first<{ code: string; expires_at: string }>();
		return r ? { code: r.code, expiresAt: r.expires_at } : null;
	}

	/** Replaces any previous code of the owner with a new one valid 24 h. */
	async createCode(ownerId: string): Promise<string> {
		const code = newCode();
		await this.db.batch([
			this.db.prepare("DELETE FROM share_codes WHERE owner_id = ? OR expires_at <= ?").bind(ownerId, new Date().toISOString()),
			this.db
				.prepare("INSERT INTO share_codes (code, owner_id, expires_at) VALUES (?, ?, ?)")
				.bind(code, ownerId, new Date(Date.now() + CODE_TTL_MS).toISOString()),
		]);
		return code;
	}

	async cancelCode(ownerId: string): Promise<void> {
		await this.db.prepare("DELETE FROM share_codes WHERE owner_id = ?").bind(ownerId).run();
	}

	/** The viewer enters the owner's code: creates the share and burns the code. Returns the owner. */
	async redeem(viewerId: string, input: string): Promise<PersonRef> {
		const code = normalizeCode(input);
		const row = await this.db
			.prepare(
				"SELECT u.id, u.first_name, u.last_name FROM share_codes c JOIN users u ON u.id = c.owner_id WHERE c.code = ? AND c.expires_at > ?",
			)
			.bind(code, new Date().toISOString())
			.first<{ id: string; first_name: string; last_name: string | null }>();
		if (!row) throw new ShareError("bad");
		if (row.id === viewerId) throw new ShareError("self");
		await this.db.batch([
			this.db
				.prepare("INSERT OR IGNORE INTO shares (owner_id, viewer_id, created_at) VALUES (?, ?, ?)")
				.bind(row.id, viewerId, new Date().toISOString()),
			this.db.prepare("DELETE FROM share_codes WHERE code = ?").bind(code),
		]);
		return { id: row.id, firstName: row.first_name, lastName: row.last_name };
	}

	/** Ends a share. Allowed for both sides: `actorId` must be the owner or the viewer. */
	async remove(actorId: string, ownerId: string, viewerId: string): Promise<void> {
		if (actorId !== ownerId && actorId !== viewerId) throw new ShareError("forbidden");
		await this.db.prepare("DELETE FROM shares WHERE owner_id = ? AND viewer_id = ?").bind(ownerId, viewerId).run();
	}

	/** People who can read `ownerId`'s data. */
	async viewersOf(ownerId: string): Promise<PersonRef[]> {
		const { results } = await this.db
			.prepare(
				"SELECT u.id, u.first_name, u.last_name, s.created_at FROM shares s JOIN users u ON u.id = s.viewer_id WHERE s.owner_id = ? ORDER BY s.created_at",
			)
			.bind(ownerId)
			.all<any>();
		return results.map((r) => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, since: r.created_at }));
	}

	/**
	 * People whose data `viewerId` can read (not including themselves). An owner whose access is revoked
	 * (invite_code NULL) drops out until re-enabled: revoking someone also hides their data from their viewers.
	 */
	async ownersFor(viewerId: string): Promise<PersonRef[]> {
		const { results } = await this.db
			.prepare(
				"SELECT u.id, u.first_name, u.last_name, s.created_at FROM shares s JOIN users u ON u.id = s.owner_id " +
					"WHERE s.viewer_id = ? AND u.invite_code IS NOT NULL ORDER BY u.first_name",
			)
			.bind(viewerId)
			.all<any>();
		return results.map((r) => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, since: r.created_at }));
	}
}
