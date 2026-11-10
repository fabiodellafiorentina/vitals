// User management for the /admin page, done directly on D1/KV/R2.
// Invite codes live in users.invite_code (D1: consistent right after a write); NULL = access revoked.
import { newCode } from "../codes";
import { ConnectionStore } from "../connections";
import { provider } from "../providers";
import { ServiceStore } from "../services";

export type Account = {
	id: string;
	firstName: string;
	lastName: string | null;
	/** Ids of the linked services (see src/providers). */
	connections: string[];
	documents: number;
	createdAt: string;
	lastSeenAt: string | null;
	/** Active invite code, null when access is revoked. */
	code: string | null;
	/** Names of the people who can read this user's data. */
	sharesWith: string[];
};

export function slug(s: string): string {
	return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export class AccountError extends Error {}

export class Accounts {
	constructor(private env: Env) {}

	async list(): Promise<Account[]> {
		const { results } = await this.env.DB.prepare(
			"SELECT u.id, u.first_name, u.last_name, " +
				"u.created_at, u.last_seen_at, u.invite_code, (SELECT COUNT(*) FROM plans p WHERE p.user_id = u.id) AS documents " +
				"FROM users u ORDER BY u.created_at",
		).all<any>();
		const shares = await this.env.DB.prepare(
			"SELECT s.owner_id, u.first_name, u.last_name FROM shares s JOIN users u ON u.id = s.viewer_id ORDER BY s.created_at",
		).all<any>();
		const linked = await new ConnectionStore(this.env.DB, this.env.VITALS_SECRET).all();
		const sharesWith = (id: string) =>
			shares.results.filter((s) => s.owner_id === id).map((s) => [s.first_name, s.last_name].filter(Boolean).join(" "));
		return results.map((r) => ({
			id: r.id,
			firstName: r.first_name,
			lastName: r.last_name,
			connections: linked.filter((l) => l.userId === r.id).map((l) => l.provider),
			documents: r.documents,
			createdAt: r.created_at,
			lastSeenAt: r.last_seen_at,
			code: r.invite_code,
			sharesWith: sharesWith(r.id),
		}));
	}

	private async exists(id: string) {
		return !!(await this.env.DB.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first());
	}

	/** Creates the user and their first invite code. The id is the first name as a slug, unless given. */
	async create(firstName: string, lastName: string | null, requestedId?: string): Promise<{ id: string; code: string }> {
		const id = requestedId || slug(firstName);
		if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new AccountError(`Id "${id}" non valido: usa lettere minuscole, numeri e trattini (2-40).`);
		if (await this.exists(id)) throw new AccountError(`Esiste già un utente "${id}": scegli un altro id.`);
		const now = new Date().toISOString();
		const code = newCode();
		await this.env.DB.prepare("INSERT INTO users (id, first_name, last_name, invite_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
			.bind(id, firstName, lastName, code, now, now)
			.run();
		return { id, code };
	}

	/** Replaces every code of the user with a new one (also re-enables a revoked user). */
	async issueCode(id: string): Promise<string> {
		const code = newCode();
		const r = await this.env.DB.prepare("UPDATE users SET invite_code = ?, updated_at = ? WHERE id = ?").bind(code, new Date().toISOString(), id).run();
		if (!r.meta.changes) throw new AccountError("Utente non trovato.");
		return code;
	}

	/** Revokes the code: page sessions and Claude tokens stop working at their next request. */
	async revoke(id: string): Promise<void> {
		await this.env.DB.prepare("UPDATE users SET invite_code = NULL, updated_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
	}

	/** Deletes the user with documents, PDFs, shares and linked services (each service cleans up its own data). */
	async delete(id: string): Promise<void> {
		if (!(await this.exists(id))) throw new AccountError("Utente non trovato.");
		const store = new ConnectionStore(this.env.DB, this.env.VITALS_SECRET);
		const services = await new ServiceStore(this.env).all();
		// Best effort: a service whose cleanup fails (unreadable secret, service down...) must not stop the deletion
		// halfway. Its connection row goes anyway with the batch below.
		for (const info of await store.list(id)) {
			try {
				const conn = await store.get(id, info.provider);
				const settings = services.find((s) => s.provider.id === info.provider)?.settings ?? {};
				if (conn) await provider(info.provider)?.disconnect?.({ env: this.env, settings }, conn);
			} catch (err) {
				console.error(`delete ${id}: ${info.provider} cleanup failed, deleting anyway:`, err instanceof Error ? err.message : err);
			}
		}
		const { results } = await this.env.DB.prepare("SELECT file_key FROM plans WHERE user_id = ?").bind(id).all<{ file_key: string }>();
		if (results.length) await this.env.FILES.delete(results.map((r) => r.file_key));
		await this.env.DB.batch([
			this.env.DB.prepare("DELETE FROM connections WHERE user_id = ?").bind(id),
			this.env.DB.prepare("DELETE FROM shares WHERE owner_id = ? OR viewer_id = ?").bind(id, id),
			this.env.DB.prepare("DELETE FROM share_codes WHERE owner_id = ?").bind(id),
			this.env.DB.prepare("DELETE FROM plans WHERE user_id = ?").bind(id),
			this.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
		]);
	}
}
