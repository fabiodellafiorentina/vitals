import type { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { scoped } from "../src/mcp";

type Handler = (args: { person?: string }, extra: unknown) => Promise<any>;

/** Just enough of McpServer to capture the handlers scoped() registers. */
function fakeServer() {
	const tools = new Map<string, { config: any; handler: Handler }>();
	const server = { registerTool: (name: string, config: unknown, handler: Handler) => tools.set(name, { config, handler }) };
	return { server: server as unknown as McpServer, tools };
}

/** registerTool on the scoped view, untyped: the fake handlers return plain values, not CallToolResult. */
const register = (s: { server: McpServer }) => s.server.registerTool.bind(s.server) as unknown as (name: string, config: unknown, cb: (...a: any[]) => unknown) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("scoped tools", () => {
	it("calls running at the same time for different people each see their own value", async () => {
		const { server, tools } = fakeServer();
		// The slower person's prepare finishes last: with a shared variable, every call would see their value.
		const delays: Record<string, number> = { anna: 30, bruno: 5, carla: 15 };
		const s = scoped(server, "x_", async (person) => {
			await sleep(delays[person!]);
			return { owner: person! };
		});
		register(s)("read", { inputSchema: z.object({}) }, async () => {
			await sleep(10); // the tool itself also awaits, like a real API call
			return s.current().owner;
		});

		const read = tools.get("x_read")!.handler;
		const people = ["anna", "bruno", "carla", "bruno", "anna", "carla"];
		const results = await Promise.all(people.map((person) => read({ person }, {})));
		expect(results).toEqual(people);
	});

	it("prefixes names, adds the person argument, and turns prepare errors into tool errors", async () => {
		const { server, tools } = fakeServer();
		const s = scoped(server, "y_", async (person) => {
			if (person === "nobody") throw new Error("You have no access to the data of \"nobody\".");
			return person;
		});
		let called = false;
		register(s)("get", { inputSchema: z.object({ day: z.string() }) }, async () => {
			called = true;
			return "ok";
		});
		register(s)("plain", {}, async (extra: unknown) => ({ extra, who: s.current() }));

		const get = tools.get("y_get")!;
		expect(Object.keys(get.config.inputSchema.shape)).toEqual(["day", "person"]);
		const res = await get.handler({ person: "nobody" }, {});
		expect(res).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("nobody") }] });
		expect(called).toBe(false);

		// A tool without a schema still gets the person argument, and receives only `extra`.
		const plain = tools.get("y_plain")!;
		expect(Object.keys(plain.config.inputSchema.shape)).toEqual(["person"]);
		expect(await plain.handler({ person: "lia" }, "EXTRA")).toEqual({ extra: "EXTRA", who: "lia" });
	});

	it("current() refuses to run outside a call", () => {
		const { server } = fakeServer();
		const s = scoped(server, "z_", async () => 1);
		expect(() => s.current()).toThrow(/outside its call scope/);
	});
});
