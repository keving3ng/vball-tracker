import { describe, expect, it } from "vitest";
import { describeOwingRuns } from "@/lib/owing-runs";

const THREE_RUNS = 3;

describe("describeOwingRuns", () => {
	it.each([
		["none", 0, ""],
		["one run is singular", 1, "1 run"],
		["several runs are plural", THREE_RUNS, "3 runs"],
	])("%s", (_label, owingRuns, expected) => {
		expect(describeOwingRuns(owingRuns)).toBe(expected);
	});
});
