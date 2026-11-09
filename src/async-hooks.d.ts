// AsyncLocalStorage is provided by the Workers runtime (nodejs_compat). The project doesn't load @types/node,
// so this declares just the part vitals uses (see scoped() in mcp.ts).
declare module "node:async_hooks" {
	export class AsyncLocalStorage<T> {
		getStore(): T | undefined;
		run<R>(store: T, callback: () => R): R;
	}
}
