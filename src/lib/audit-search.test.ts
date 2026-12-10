import { describe, expect, it } from "vitest";
import { searchAuditEntries } from "@/lib/audit-search";

const entries = [
	{ id: "vivian", playerName: "Vivian Wang", eventTitle: "WE (V)BALL #21" },
	{ id: "ahmed", playerName: "Ahmed", eventTitle: "WE (V)BALL #22" },
	{ id: "jai", playerName: "Jai", eventTitle: "Beach day" },
];

describe("searchAuditEntries", () => {
	it.each([
		["a blank query keeps everything", "  ", ["vivian", "ahmed", "jai"]],
		["matches the player name ignoring case", "VIVIAN", ["vivian"]],
		["matches the run title", "#22", ["ahmed"]],
		["trims the query", " beach ", ["jai"]],
		["no match returns nothing", "zzz", []],
	])("%s", (_label, query, expectedIds) => {
		expect(searchAuditEntries(entries, query).map((e) => e.id)).toEqual(
			expectedIds,
		);
	});
});
