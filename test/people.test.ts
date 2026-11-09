import { describe, expect, it } from "vitest";
import { pickPerson } from "../src/people";

const me = { id: "fabio", firstName: "Fabio", lastName: "Della Fiorentina" };
const fabiola = { id: "fabiola", firstName: "Fabiola", lastName: "Rossi" };
const alex1 = { id: "alex-b", firstName: "Alex", lastName: "Bianchi" };
const alex2 = { id: "alex-v", firstName: "Alex", lastName: "Verdi" };

describe("pickPerson", () => {
	it("defaults to the connected user", () => {
		expect(pickPerson([me, fabiola], undefined)).toBe(me);
		expect(pickPerson([me, fabiola], "   ")).toBe(me);
	});

	it("matches id, first name or full name, any case", () => {
		expect(pickPerson([me, fabiola], "fabiola")).toBe(fabiola);
		expect(pickPerson([me, fabiola], "FABIOLA")).toBe(fabiola);
		expect(pickPerson([me, fabiola], " Fabiola Rossi ")).toBe(fabiola);
	});

	it("does not match on prefixes (Fabio is not Fabiola)", () => {
		expect(pickPerson([me, fabiola], "Fabio")).toBe(me);
		expect(() => pickPerson([me, fabiola], "Fab")).toThrow(/Non hai accesso/);
	});

	it("refuses people who have not shared with the user", () => {
		expect(() => pickPerson([me], "fabiola")).toThrow(/Non hai accesso ai dati di "fabiola"/);
	});

	it("asks for the id when a first name is ambiguous", () => {
		expect(() => pickPerson([me, alex1, alex2], "alex")).toThrow(/ambiguo/);
		expect(pickPerson([me, alex1, alex2], "alex-v")).toBe(alex2);
		expect(pickPerson([me, alex1, alex2], "Alex Bianchi")).toBe(alex1);
	});

	it("fails when the connected user is gone", () => {
		expect(() => pickPerson([], undefined)).toThrow();
	});
});
