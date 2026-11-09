import { garmin } from "./garmin";
import type { Provider } from "./types";
import { withings } from "./withings";

/**
 * The connector registry. Order = order on the page and in Claude's instructions.
 * Adding a service: see the comment on Provider in types.ts and "Aggiungere un servizio" in the README.
 */
export const PROVIDERS: Provider<any>[] = [garmin, withings];

export function provider(id: string): Provider<any> | undefined {
	return PROVIDERS.find((p) => p.id === id);
}

export type { Provider, ServiceContext, SettingField } from "./types";
export { callbackPath } from "./types";
