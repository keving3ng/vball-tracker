import { describe, expect, it } from "vitest";
import {
	buildPlayerFiltersSearch,
	parsePlayerFilters,
} from "@/lib/player-filters-url";

describe("parsePlayerFilters", () => {
	it.each([
		["empty search", "", { owingOnly: false, query: "" }],
		["owing on", "?owing=1", { owingOnly: true, query: "" }],
		[
			"owing with another value stays off",
			"?owing=yes",
			{ owingOnly: false, query: "" },
		],
		["query is trimmed", "?q=%20mich%20", { owingOnly: false, query: "mich" }],
		[
			"both together, unknown params ignored",
			"?owing=1&q=mich&sort=name",
			{ owingOnly: true, query: "mich" },
		],
	])("%s", (_label, search, expected) => {
		expect(parsePlayerFilters(search)).toEqual(expected);
	});
});

describe("buildPlayerFiltersSearch", () => {
	it.each([
		["no filters gives an empty string", { owingOnly: false, query: "" }, ""],
		["a blank query is dropped", { owingOnly: false, query: "   " }, ""],
		["owing only", { owingOnly: true, query: "" }, "?owing=1"],
		[
			"query only is encoded",
			{ owingOnly: false, query: "mich j" },
			"?q=mich+j",
		],
		["both", { owingOnly: true, query: "mich" }, "?owing=1&q=mich"],
	])("%s", (_label, filters, expected) => {
		expect(buildPlayerFiltersSearch(filters)).toBe(expected);
	});
});
