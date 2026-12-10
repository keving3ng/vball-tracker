import { describe, expect, it } from "vitest";
import { searchPlayers } from "@/lib/player-search";

const players = [
	{ name: "Michal Jez", displayName: null },
	{ name: "Rishabh Ravindran", displayName: "Rish" },
	{ name: "Irene Z.", displayName: null },
];

describe("searchPlayers", () => {
	it.each([
		["a blank query keeps everyone", "   ", ["Michal Jez", "Rishabh Ravindran", "Irene Z."]],
		["matches the Partiful name ignoring case", "MICHAL", ["Michal Jez"]],
		["matches the display name", "rish", ["Rishabh Ravindran"]],
		["trims the query", "  irene ", ["Irene Z."]],
		["no match returns nothing", "zzz", []],
	])("%s", (_label, query, expected) => {
		expect(searchPlayers(players, query).map((p) => p.name)).toEqual(expected);
	});
});
