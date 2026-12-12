import { describe, expect, it } from "vitest";
import { buildWhoOwes } from "@/lib/who-owes";

const OWES_BIG = -25.25;
const OWES_MID = -10.1;
const OWES_SMALL = -5;
const OWES_ANN = -12.5;
const CREDIT = 9;
const THREE_RUNS = 3;
const TWO_RUNS = 2;

const p = (name: string, balance: number, owingRuns: number, displayName: string | null = null) => ({
	name,
	displayName,
	balance,
	owingRuns,
});

describe("buildWhoOwes", () => {
	it.each([
		["none owe -> empty", [p("A", 0, 0), p("B", CREDIT, 0)], ""],
		["one owes", [p("Ann", OWES_ANN, 1)], "Ann: $12.50 (1 run)\nTotal: $12.50"],
		[
			"several sorted by amount desc with total, display name preferred",
			[p("Small", OWES_SMALL, 1), p("Zed", OWES_BIG, THREE_RUNS, "Big"), p("Credit", CREDIT, 0), p("Mid", OWES_MID, TWO_RUNS)],
			"Big: $25.25 (3 runs)\nMid: $10.10 (2 runs)\nSmall: $5.00 (1 run)\nTotal: $40.35",
		],
	])("%s", (_label, players, expected) => {
		expect(buildWhoOwes(players)).toBe(expected);
	});
});
