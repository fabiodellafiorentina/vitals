// AES-GCM with keys derived from VITALS_SECRET (HKDF). One key per purpose: the info string.
// Connection secrets use info "<provider>-key" ("garmin-key" is what Garmin keys were encrypted with before
// the connector registry, so they still decrypt).
const enc = new TextEncoder();

async function aesKey(secret: string, info: string): Promise<CryptoKey> {
	if (!secret || secret.length < 16) throw new Error("VITALS_SECRET is missing or too short");
	const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
	return crypto.subtle.deriveKey(
		{ name: "HKDF", hash: "SHA-256", salt: enc.encode("vitals"), info: enc.encode(info) },
		base,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encrypt(secret: string, info: string, plain: string): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret, info), enc.encode(plain)));
	const out = new Uint8Array(iv.length + ct.length);
	out.set(iv);
	out.set(ct, iv.length);
	return "v1:" + toB64(out);
}

export async function decrypt(secret: string, info: string, stored: string): Promise<string> {
	if (!stored.startsWith("v1:")) throw new Error("Unknown secret format");
	const data = fromB64(stored.slice(3));
	const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, await aesKey(secret, info), data.slice(12));
	return new TextDecoder().decode(plain);
}
