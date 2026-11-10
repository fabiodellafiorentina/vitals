import type { PersonRef } from "./shares";
import { fullName } from "./users";

/**
 * Picks the person a tool call is about from the people this connection may read (the connected user first,
 * then whoever shared with them). `person` is an id, a first name or a full name, any case; empty means the
 * connected user. Throws a message meant for Claude when it matches nobody, or more than one person.
 */
export function pickPerson(readable: PersonRef[], person: string | undefined): PersonRef {
	if (!readable.length) throw new Error("User not found.");
	if (!person || !person.trim()) return readable[0];
	const q = person.trim().toLowerCase();
	const matches = readable.filter((p) => p.id === q || p.firstName.toLowerCase() === q || fullName(p).toLowerCase() === q);
	if (matches.length === 1) return matches[0];
	const names = readable.map((p) => `${fullName(p)} (${p.id})`).join(", ");
	throw new Error(
		matches.length
			? `"${person}" is ambiguous: use the id. Available people: ${names}.`
			: `You have no access to the data of "${person}". Available people: ${names}. ` +
					`To see someone else's data, that person must share it with you from their vitals page (Sharing).`,
	);
}
