import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeasureGroup, WithingsClient } from "../src/withings/client";
import { latestMeasures, listMeasures, measureTrend } from "../src/withings/service";

// 2026-11-10 23:30 UTC = 2026-11-11 00:30 in Rome: UTC still says "yesterday".
const NOW = new Date("2026-11-10T23:30:00Z");
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

/** A client that returns fixed measure groups and records the window it was asked for. */
function fakeClient(timeZone: string, groups: MeasureGroup[]) {
	const asked: { startUnix: number; endUnix: number }[] = [];
	const client = {
		timeZone,
		async getMeasureGroups(opts: { startUnix: number; endUnix: number }) {
			asked.push(opts);
			return { timezone: "Europe/Rome", groups };
		},
	};
	return { client: client as unknown as WithingsClient, asked };
}

// A weigh-in at 00:15 Rome time on the 11th.
const justAfterMidnight: MeasureGroup = {
	grpid: 1,
	attrib: 0,
	date: unix("2026-11-10T23:15:00Z"),
	category: 1,
	measures: [{ value: 72000, type: 1, unit: -3 }],
};

describe("Withings dates", () => {
	afterEach(() => vi.useRealTimers());

	it("default ranges end on today in the configured time zone, not in UTC", async () => {
		vi.useFakeTimers({ now: NOW });
		const { client } = fakeClient("Europe/Rome", [justAfterMidnight]);

		const list = await listMeasures(client, {});
		expect(list.endDate).toBe("2026-11-11");
		expect(list.startDate).toBe("2026-10-13");
		expect(list.measures).toEqual([{ date: "2026-11-11", time: "00:15", weight_kg: 72 }]);

		expect((await latestMeasures(client, { lookbackDays: 7 })).lookback).toBe("2026-11-05 → 2026-11-11");
		expect((await measureTrend(client, {})).endDate).toBe("2026-11-11");
	});

	it("without a time zone it keeps using UTC", async () => {
		vi.useFakeTimers({ now: NOW });
		const { client } = fakeClient(undefined as unknown as string, [justAfterMidnight]);
		const list = await listMeasures(client, {});
		expect(list.endDate).toBe("2026-11-10");
		// The open end still keeps the weigh-in made after local midnight.
		expect(list.measures).toHaveLength(1);
	});

	it("explicit dates are used as given", async () => {
		vi.useFakeTimers({ now: NOW });
		const { client } = fakeClient("Europe/Rome", [justAfterMidnight]);
		const list = await listMeasures(client, { startDate: "2026-11-01", endDate: "2026-11-10" });
		expect(list).toMatchObject({ startDate: "2026-11-01", endDate: "2026-11-10", count: 0 });
	});
});
