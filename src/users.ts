export type User = {
	id: string;
	firstName: string;
	lastName: string | null;
	otherNames: string | null;
	birthDate: string | null;
	email: string | null;
	notes: string | null;
	createdAt: string;
	lastSeenAt: string | null;
};

export type ProfileInput = Pick<User, "firstName" | "lastName" | "otherNames" | "birthDate" | "email" | "notes">;

type Row = {
	id: string;
	first_name: string;
	last_name: string | null;
	other_names: string | null;
	birth_date: string | null;
	email: string | null;
	notes: string | null;
	created_at: string;
	last_seen_at: string | null;
};

function toUser(r: Row): User {
	return {
		id: r.id,
		firstName: r.first_name,
		lastName: r.last_name,
		otherNames: r.other_names,
		birthDate: r.birth_date,
		email: r.email,
		notes: r.notes,
		createdAt: r.created_at,
		lastSeenAt: r.last_seen_at,
	};
}

export function fullName(u: Pick<User, "firstName" | "lastName">): string {
	return [u.firstName, u.lastName].filter(Boolean).join(" ");
}

/** Every way the person may be named in a document: first, last, full and other names. */
export function nameVariants(u: User): string[] {
	const out = [u.firstName, u.lastName ?? "", fullName(u), ...(u.otherNames ?? "").split(",")];
	return [...new Set(out.map((s) => s.trim()).filter((s) => s.length >= 2))];
}

/** Profile and invite code of each person. Linked services live in `connections` (see connections.ts). */
export class UserStore {
	constructor(private db: D1Database) {}

	private async row(id: string) {
		return this.db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<Row>();
	}

	async get(id: string): Promise<User | null> {
		const r = await this.row(id);
		return r ? toUser(r) : null;
	}

	/** The user an invite code belongs to (codes are stored normalized). */
	async userIdForCode(code: string): Promise<string | null> {
		const r = await this.db.prepare("SELECT id FROM users WHERE invite_code = ?").bind(code).first<{ id: string }>();
		return r?.id ?? null;
	}

	/** Is `code` still this user's code? False once revoked or replaced. */
	async hasCode(id: string, code: string): Promise<boolean> {
		return !!(await this.db.prepare("SELECT 1 FROM users WHERE id = ? AND invite_code = ?").bind(id, code).first());
	}

	/** Records that the person used vitals (page or Claude): at most one write per hour. */
	async touch(id: string): Promise<void> {
		const now = new Date();
		const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
		await this.db
			.prepare("UPDATE users SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)")
			.bind(now.toISOString(), id, hourAgo)
			.run();
	}

	async updateProfile(id: string, p: ProfileInput): Promise<void> {
		await this.db
			.prepare(
				"UPDATE users SET first_name = ?, last_name = ?, other_names = ?, birth_date = ?, email = ?, notes = ?, updated_at = ? WHERE id = ?",
			)
			.bind(p.firstName, p.lastName, p.otherNames, p.birthDate, p.email, p.notes, new Date().toISOString(), id)
			.run();
	}
}
