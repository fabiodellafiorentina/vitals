import { PersonalTokenManager } from "../garmin/sdk/auth";
import { PersonalApiClient } from "../garmin/sdk/client";
import { registerReadTools } from "../garmin/tools";
import type { Provider } from "./types";

// One client per key and isolate, so the Personal API token is cached across requests.
const clients = new Map<string, PersonalApiClient>();

export const garmin: Provider<PersonalApiClient> = {
	id: "garmin",
	label: "Garmin Connect",
	description: "Attività, sonno, HRV, Body Battery, stress, passi, peso.",
	toolPrefix: "garmin_",
	summary: "garmin_* = Garmin Connect (activities, sleep, HRV, Body Battery, stress, steps, weight...)",
	auth: {
		kind: "apiKey",
		placeholder: "Personal API key",
		help: {
			url: "https://developer.garmin.com/gc-developer-program/personal/personal-api/",
			label: "Garmin Personal API key",
			note: "Garmin la mostra una volta sola: incollala qui.",
		},
		// The key must work: exchange it for a token right away.
		async verify(_ctx, key) {
			await new PersonalTokenManager(key).authorizationHeader();
		},
	},
	client(_ctx, connection) {
		const key = connection.secret!;
		const c = clients.get(key) ?? new PersonalApiClient({ apiKey: key });
		clients.set(key, c);
		return c;
	},
	registerTools: registerReadTools,
};
