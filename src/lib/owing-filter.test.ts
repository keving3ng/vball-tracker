import { describe, expect, it } from "vitest";
import { filterOwing } from "@/lib/owing-filter";

const OWES = -5;
const CREDIT = 5;

const players = [
	{ name: "owes", balance: OWES },
	{ name: "settled", balance: 0 },
	{ name: "credit", balance: CREDIT },
];

describe("filterOwing", () => {
	it.each([
		["off keeps everyone", false, ["owes", "settled", "credit"]],
		["on keeps only players who owe", true, ["owes"]],
	])("%s", (_label, owingOnly, expected) => {
		expect(filterOwing(players, owingOnly).map((p) => p.name)).toEqual(expected);
	});
});
