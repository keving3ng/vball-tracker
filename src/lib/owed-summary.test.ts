import { describe, expect, it } from "vitest";
import { describeOwed, summarizeOwed } from "@/lib/owed-summary";

const OWES_SIXTEEN_NINETY_FIVE = -16.95;
const OWES_TEN_TEN = -10.1;
const OWES_TEN = -10;
const CREDIT_TWENTY_FIVE = 25;

describe("describeOwed(summarizeOwed(balances))", () => {
	it.each([
		["nobody owes", [0, 0], "Everyone is settled"],
		["no players", [], "Everyone is settled"],
		["one player owes", [OWES_SIXTEEN_NINETY_FIVE, 0], "$16.95 owed by 1 player"],
		["several owe", [OWES_SIXTEEN_NINETY_FIVE, OWES_TEN_TEN, 0], "$27.05 owed by 2 players"],
		["credits are not netted against debts", [OWES_TEN, CREDIT_TWENTY_FIVE], "$10.00 owed by 1 player"],
	])("%s", (_label, balances, expected) => {
		expect(describeOwed(summarizeOwed(balances))).toBe(expected);
	});
});
