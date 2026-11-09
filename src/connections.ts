import { decrypt, encrypt } from "./crypto";

/** A person's link to one service. `secret` is decrypted (API key, tokens JSON...) or null. */
export type Connection = {
	userId: string;
	provider: string;
	externalId: string | null;
	secret: string | null;
	connectedAt: string;
};

export type ConnectionInfo = Omit<Connection, "secret">;

type Row = { user_id: string; provider: string; external_id: string | null; secret: string | null; connected_at: string };

const info = (provider: string) => `${provider}-key`;

/** Rows of the `connections` table, with secrets encrypted at rest. */
export class ConnectionStore {
	constructor(
		private db: D1Database,
		private vitalsSecret: string,
	) {}

	async get(userId: string, provider: string): Promise<Connection | null> {
		const r = await this.db.prepare("SELECT * FROM connections WHERE user_id = ? AND provider = ?").bind(userId, provider).first<Row>();
		if (!r) return null;
		return {
			userId: r.user_id,
			provider: r.provider,
			externalId: r.external_id,
			secret: r.secret ? await decrypt(this.vitalsSecret, info(provider), r.secret) : null,
			connectedAt: r.connected_at,
		};
	}

	/** Services linked by a user, without secrets. */
	async list(userId: string): Promise<ConnectionInfo[]> {
		const { results } = await this.db
			.prepare("SELECT user_id, provider, external_id, connected_at FROM connections WHERE user_id = ?")
			.bind(userId)
			.all<Row>();
		return results.map((r) => ({ userId: r.user_id, provider: r.provider, externalId: r.external_id, connectedAt: r.connected_at }));
	}

	/** Every (user, service) pair, for the admin list. */
	async all(): Promise<{ userId: string; provider: string }[]> {
		const { results } = await this.db.prepare("SELECT user_id, provider FROM connections").all<Row>();
		return results.map((r) => ({ userId: r.user_id, provider: r.provider }));
	}

	/** Creates or replaces the link (a new connection resets connected_at). */
	async set(userId: string, provider: string, value: { externalId?: string | null; secret?: string | null }): Promise<void> {
		const secret = value.secret ? await encrypt(this.vitalsSecret, info(provider), value.secret) : null;
		await this.db
			.prepare(
				"INSERT INTO connections (user_id, provider, external_id, secret, connected_at) VALUES (?, ?, ?, ?, ?) " +
					"ON CONFLICT (user_id, provider) DO UPDATE SET external_id = excluded.external_id, secret = excluded.secret, connected_at = excluded.connected_at",
			)
			.bind(userId, provider, value.externalId ?? null, secret, new Date().toISOString())
			.run();
	}

	/** Updates only the secret, e.g. after a token refresh. */
	async saveSecret(userId: string, provider: string, secret: string): Promise<void> {
		await this.db
			.prepare("UPDATE connections SET secret = ? WHERE user_id = ? AND provider = ?")
			.bind(await encrypt(this.vitalsSecret, info(provider), secret), userId, provider)
			.run();
	}

	async remove(userId: string, provider: string): Promise<void> {
		await this.db.prepare("DELETE FROM connections WHERE user_id = ? AND provider = ?").bind(userId, provider).run();
	}
}
