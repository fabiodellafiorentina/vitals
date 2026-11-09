import { decrypt, encrypt } from "./crypto";
import { PROVIDERS, type Provider } from "./providers";

/** State of one service: switch, resolved settings and where each value comes from. */
export type ServiceState = {
	provider: Provider<any>;
	enabled: boolean;
	/** Resolved values: admin page first, then the Worker secret named in the field's `env`. */
	settings: Record<string, string>;
	source: Record<string, "admin" | "cloudflare">;
	/** Every required field has a value. */
	configured: boolean;
	/** Enabled and configured: shown to people and to Claude. */
	available: boolean;
};

type Row = { provider: string; enabled: number; settings: string | null };
const info = (id: string) => `service:${id}`;

/** The `services` table: per-service switch and app credentials (encrypted), with fallback to Worker secrets. */
export class ServiceStore {
	constructor(
		private env: Env,
		private db: D1Database = env.DB,
	) {}

	private async stored(id: string, row?: Row): Promise<Record<string, string>> {
		if (!row?.settings) return {};
		return JSON.parse(await decrypt(this.env.VITALS_SECRET, info(id), row.settings));
	}

	private async state(p: Provider<any>, row?: Row): Promise<ServiceState> {
		const stored = await this.stored(p.id, row);
		const settings: Record<string, string> = {};
		const source: ServiceState["source"] = {};
		for (const f of p.settings ?? []) {
			const fromEnv = f.env ? ((this.env as unknown as Record<string, unknown>)[f.env] as string | undefined) : undefined;
			if (stored[f.key]) {
				settings[f.key] = stored[f.key];
				source[f.key] = "admin";
			} else if (fromEnv) {
				settings[f.key] = fromEnv;
				source[f.key] = "cloudflare";
			}
		}
		const configured = (p.settings ?? []).every((f) => f.optional || !!settings[f.key]);
		const enabled = row ? !!row.enabled : true;
		return { provider: p, enabled, settings, source, configured, available: enabled && configured };
	}

	/** Every service in the registry, in registry order. */
	async all(): Promise<ServiceState[]> {
		const { results } = await this.db.prepare("SELECT provider, enabled, settings FROM services").all<Row>();
		return Promise.all(PROVIDERS.map((p) => this.state(p, results.find((r) => r.provider === p.id))));
	}

	async get(id: string): Promise<ServiceState | null> {
		const p = PROVIDERS.find((x) => x.id === id);
		if (!p) return null;
		const row = await this.db.prepare("SELECT provider, enabled, settings FROM services WHERE provider = ?").bind(id).first<Row>();
		return this.state(p, row ?? undefined);
	}

	/** Services people can use right now. */
	async available(): Promise<ServiceState[]> {
		return (await this.all()).filter((s) => s.available);
	}

	/**
	 * Updates the switch and/or settings. Empty values are ignored (a secret field left blank keeps its value);
	 * keys in `clear` drop the stored value (falls back to the Worker secret, if any).
	 */
	async update(id: string, change: { enabled?: boolean; values?: Record<string, string>; clear?: string[] }): Promise<void> {
		const p = PROVIDERS.find((x) => x.id === id);
		if (!p) throw new Error("Servizio sconosciuto");
		const row = await this.db.prepare("SELECT provider, enabled, settings FROM services WHERE provider = ?").bind(id).first<Row>();
		const stored = await this.stored(id, row ?? undefined);
		const known = new Set((p.settings ?? []).map((f) => f.key));
		for (const [k, v] of Object.entries(change.values ?? {})) {
			if (known.has(k) && v.trim()) stored[k] = v.trim();
		}
		for (const k of change.clear ?? []) delete stored[k];
		const enabled = change.enabled ?? (row ? !!row.enabled : true);
		const settings = Object.keys(stored).length ? await encrypt(this.env.VITALS_SECRET, info(id), JSON.stringify(stored)) : null;
		await this.db
			.prepare(
				"INSERT INTO services (provider, enabled, settings, updated_at) VALUES (?, ?, ?, ?) " +
					"ON CONFLICT (provider) DO UPDATE SET enabled = excluded.enabled, settings = excluded.settings, updated_at = excluded.updated_at",
			)
			.bind(id, enabled ? 1 : 0, settings, new Date().toISOString())
			.run();
	}
}
