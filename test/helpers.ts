import { env } from "cloudflare:workers";
import { Accounts } from "../src/admin/accounts";

/** Creates a user the way the admin page does and returns its id and invite code. */
export async function createUser(firstName: string, lastName: string | null = null, id?: string) {
	return new Accounts(env).create(firstName, lastName, id);
}

/** A unique suffix, so tests in the same file never collide on ids. */
export const uid = () => crypto.randomUUID().slice(0, 8);
