import type { PlanType } from "../utils";

export type PlanMeta = {
	id: string;
	type: PlanType;
	title: string;
	author: string | null;
	validFrom: string;
	validTo: string | null;
	notes: string | null;
	fileName: string;
	fileSize: number;
	pages: number | null;
	uploadedAt: string;
};
export type Plan = PlanMeta & { text: string; fileKey: string };

type Row = {
	id: string;
	type: PlanType;
	title: string;
	author: string | null;
	user_id: string;
	valid_from: string;
	valid_to: string | null;
	notes: string | null;
	file_key: string;
	file_name: string;
	file_size: number;
	pages: number | null;
	text?: string;
	uploaded_at: string;
};

const META_COLUMNS =
	"id, user_id, type, title, author, valid_from, valid_to, notes, file_key, file_name, file_size, pages, uploaded_at";

function toMeta(r: Row): PlanMeta {
	return {
		id: r.id,
		type: r.type,
		title: r.title,
		author: r.author,
		validFrom: r.valid_from,
		validTo: r.valid_to,
		notes: r.notes,
		fileName: r.file_name,
		fileSize: r.file_size,
		pages: r.pages,
		uploadedAt: r.uploaded_at,
	};
}

function toPlan(r: Row): Plan {
	return { ...toMeta(r), text: r.text ?? "", fileKey: r.file_key };
}

/** WHERE fragment: always scoped to one user, optionally to a type. */
function filters(userId: string, f: { type?: PlanType }) {
	const where = ["user_id = ?"];
	const binds: unknown[] = [userId];
	if (f.type) {
		where.push("type = ?");
		binds.push(f.type);
	}
	return { sql: "WHERE " + where.join(" AND "), binds };
}

/** Plans of one user: every query is scoped to userId, so nobody can read someone else's documents. */
export class PlanStore {
	constructor(
		private db: D1Database,
		private files: R2Bucket,
		private userId: string,
	) {}

	async list(f: { type?: PlanType } = {}): Promise<PlanMeta[]> {
		const { sql, binds } = filters(this.userId, f);
		const { results } = await this.db
			.prepare(`SELECT ${META_COLUMNS} FROM plans ${sql} ORDER BY valid_from DESC, uploaded_at DESC`)
			.bind(...binds)
			.all<Row>();
		return results.map(toMeta);
	}

	async get(id: string): Promise<Plan | null> {
		const row = await this.db
			.prepare(`SELECT ${META_COLUMNS}, text FROM plans WHERE id = ? AND user_id = ?`)
			.bind(id, this.userId)
			.first<Row>();
		return row ? toPlan(row) : null;
	}

	/**
	 * The plan in force on `day`: latest valid_from <= day (ties: latest upload).
	 * Also returns the next one if already uploaded, so Claude can say "from Monday the new block starts".
	 */
	async current(type: PlanType, day: string): Promise<{ plan: Plan | null; next: PlanMeta | null }> {
		const { sql, binds } = filters(this.userId, { type });
		const row = await this.db
			.prepare(
				`SELECT ${META_COLUMNS}, text FROM plans ${sql} AND valid_from <= ? ORDER BY valid_from DESC, uploaded_at DESC LIMIT 1`,
			)
			.bind(...binds, day)
			.first<Row>();
		const next = await this.db
			.prepare(`SELECT ${META_COLUMNS} FROM plans ${sql} AND valid_from > ? ORDER BY valid_from ASC, uploaded_at DESC LIMIT 1`)
			.bind(...binds, day)
			.first<Row>();
		return { plan: row ? toPlan(row) : null, next: next ? toMeta(next) : null };
	}

	/** Plans whose text contains `query` (case-insensitive for ASCII), newest first, with the text. */
	async search(query: string, f: { type?: PlanType }, limit: number): Promise<Plan[]> {
		const { sql, binds } = filters(this.userId, f);
		const like = "%" + query.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
		const { results } = await this.db
			.prepare(
				`SELECT ${META_COLUMNS}, text FROM plans ${sql} AND text LIKE ? ESCAPE '\\' ` +
					"ORDER BY valid_from DESC, uploaded_at DESC LIMIT ?",
			)
			.bind(...binds, like, limit)
			.all<Row>();
		return results.map(toPlan);
	}

	async create(meta: Omit<PlanMeta, "id" | "uploadedAt" | "fileSize">, text: string, file: ArrayBuffer): Promise<PlanMeta> {
		const id = crypto.randomUUID();
		const fileKey = `plans/${this.userId}/${id}.pdf`;
		const uploadedAt = new Date().toISOString();
		await this.files.put(fileKey, file, {
			httpMetadata: { contentType: "application/pdf" },
			customMetadata: { fileName: meta.fileName },
		});
		try {
			await this.db
				.prepare(
					"INSERT INTO plans (id, user_id, type, title, author, valid_from, valid_to, notes, file_key, file_name, file_size, pages, text, uploaded_at) " +
						"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
				)
				.bind(
					id,
					this.userId,
					meta.type,
					meta.title,
					meta.author,
					meta.validFrom,
					meta.validTo,
					meta.notes,
					fileKey,
					meta.fileName,
					file.byteLength,
					meta.pages,
					text,
					uploadedAt,
				)
				.run();
		} catch (err) {
			await this.files.delete(fileKey);
			throw err;
		}
		return { ...meta, id, uploadedAt, fileSize: file.byteLength };
	}

	async delete(id: string): Promise<boolean> {
		const row = await this.db
			.prepare("SELECT file_key FROM plans WHERE id = ? AND user_id = ?")
			.bind(id, this.userId)
			.first<{ file_key: string }>();
		if (!row) return false;
		await this.db.prepare("DELETE FROM plans WHERE id = ? AND user_id = ?").bind(id, this.userId).run();
		await this.files.delete(row.file_key);
		return true;
	}

	async file(id: string): Promise<{ body: R2ObjectBody; fileName: string } | null> {
		const row = await this.db
			.prepare("SELECT file_key, file_name FROM plans WHERE id = ? AND user_id = ?")
			.bind(id, this.userId)
			.first<{ file_key: string; file_name: string }>();
		if (!row) return null;
		const body = await this.files.get(row.file_key);
		return body ? { body, fileName: row.file_name } : null;
	}
}
