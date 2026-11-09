import { UserStore } from "./users";
import type { Props } from "./utils";

type Handler = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

/**
 * The MCP endpoint behind OAuth: lets a request through only while the invite code the token was issued with
 * is still the user's code. Once the code is revoked or replaced, every token issued with it stops working.
 */
export function guardedApi(handler: Handler) {
	return {
		async fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
			const props = (ctx as unknown as { props?: Props }).props;
			const users = new UserStore(bindings.DB);
			if (!props?.invite || !(await users.hasCode(props.userId, props.invite))) {
				return new Response("Forbidden: access revoked", { status: 403 });
			}
			ctx.waitUntil(users.touch(props.userId));
			return handler(request, bindings, ctx);
		},
	} satisfies ExportedHandler<Env>;
}
