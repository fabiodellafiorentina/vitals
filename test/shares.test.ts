import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Accounts } from "../src/admin/accounts";
import { prettyCode } from "../src/codes";
import { ShareError, ShareStore } from "../src/shares";
import { createUser, uid } from "./helpers";

const shares = () => new ShareStore(env.DB);

async function pair() {
	const owner = await createUser("Owner", null, `owner-${uid()}`);
	const viewer = await createUser("Viewer", null, `viewer-${uid()}`);
	return { owner: owner.id, viewer: viewer.id };
}

describe("sharing", () => {
	it("a redeemed code gives read access in one direction only", async () => {
		const { owner, viewer } = await pair();
		const code = await shares().createCode(owner);
		// Typed as shown on the page: dashes and upper case are accepted.
		const ref = await shares().redeem(viewer, prettyCode(code).toUpperCase());
		expect(ref.id).toBe(owner);
		expect((await shares().ownersFor(viewer)).map((p) => p.id)).toEqual([owner]);
		expect((await shares().viewersOf(owner)).map((p) => p.id)).toEqual([viewer]);
		expect(await shares().ownersFor(owner)).toEqual([]);
	});

	it("a code works once", async () => {
		const { owner, viewer } = await pair();
		const other = (await createUser("Other", null, `other-${uid()}`)).id;
		const code = await shares().createCode(owner);
		await shares().redeem(viewer, code);
		await expect(shares().redeem(other, code)).rejects.toThrow(ShareError);
		expect((await shares().ownersFor(other)).length).toBe(0);
	});

	it("an expired code is refused", async () => {
		const { owner, viewer } = await pair();
		const code = await shares().createCode(owner);
		await env.DB.prepare("UPDATE share_codes SET expires_at = ? WHERE code = ?").bind(new Date(Date.now() - 1000).toISOString(), code).run();
		await expect(shares().redeem(viewer, code)).rejects.toThrow(ShareError);
		expect(await shares().pendingCode(owner)).toBeNull();
	});

	it("a new code replaces the previous one", async () => {
		const { owner, viewer } = await pair();
		const first = await shares().createCode(owner);
		const second = await shares().createCode(owner);
		await expect(shares().redeem(viewer, first)).rejects.toThrow(ShareError);
		await expect(shares().redeem(viewer, second)).resolves.toMatchObject({ id: owner });
	});

	it("nobody can share with themselves", async () => {
		const { owner } = await pair();
		const code = await shares().createCode(owner);
		await expect(shares().redeem(owner, code)).rejects.toThrow("self");
	});

	it("revoking the owner hides their data from viewers until re-enabled", async () => {
		const { owner, viewer } = await pair();
		await shares().redeem(viewer, await shares().createCode(owner));
		await new Accounts(env).revoke(owner);
		expect(await shares().ownersFor(viewer)).toEqual([]);
		await new Accounts(env).issueCode(owner);
		expect((await shares().ownersFor(viewer)).map((p) => p.id)).toEqual([owner]);
	});

	it("either side can end a share, nobody else can", async () => {
		const { owner, viewer } = await pair();
		const stranger = (await createUser("Stranger", null, `stranger-${uid()}`)).id;
		await shares().redeem(viewer, await shares().createCode(owner));
		await expect(shares().remove(stranger, owner, viewer)).rejects.toThrow("forbidden");
		expect((await shares().ownersFor(viewer)).length).toBe(1);

		await shares().remove(viewer, owner, viewer);
		expect(await shares().ownersFor(viewer)).toEqual([]);

		await shares().redeem(viewer, await shares().createCode(owner));
		await shares().remove(owner, owner, viewer);
		expect(await shares().ownersFor(viewer)).toEqual([]);
	});
});
