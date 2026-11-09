// Random codes shown as xxxx-xxxx-xxxx: 12 characters without look-alikes (no 0/o, 1/l/i), about 60 bits.
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export function newCode(): string {
	const out: string[] = [];
	// Rejection sampling keeps every character equally likely.
	while (out.length < 12) {
		for (const b of crypto.getRandomValues(new Uint8Array(16))) {
			if (b < 248 && out.length < 12) out.push(ALPHABET[b % ALPHABET.length]);
		}
	}
	return out.join("");
}

export function prettyCode(code: string): string {
	return code.match(/.{1,4}/g)!.join("-");
}
