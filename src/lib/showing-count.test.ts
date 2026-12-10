import { describe, expect, it } from "vitest";
import { describeShowing } from "@/lib/showing-count";

const SHOWN = 12;
const TOTAL = 52;

describe("describeShowing", () => {
	it.each([
		["nothing hidden", TOTAL, TOTAL, ""],
		["empty list", 0, 0, ""],
		["some hidden", SHOWN, TOTAL, "Showing 12 of 52 players"],
		["everything filtered out", 0, TOTAL, "Showing 0 of 52 players"],
	])("%s", (_label, shown, total, expected) => {
		expect(describeShowing(shown, total)).toBe(expected);
	});
});
