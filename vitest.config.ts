import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the Workers runtime (Miniflare) with local D1, KV and R2: nothing touches production.
// Test-only secrets, also set in process.env so wrangler doesn't warn that the required secrets are missing.
const secrets = { VITALS_SECRET: "test-secret-0123456789abcdef", ADMIN_PASSWORD: "test-admin" };
Object.assign(process.env, secrets);

export default defineConfig({
	plugins: [
		cloudflareTest(async () => ({
			wrangler: { configPath: "./wrangler.jsonc" },
			miniflare: {
				bindings: {
					TEST_MIGRATIONS: await readD1Migrations("./migrations"),
					...secrets,
				},
			},
		})),
	],
	test: {
		include: ["test/**/*.test.ts"],
		setupFiles: ["./test/setup.ts"],
	},
});
