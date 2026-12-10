import { describe, expect, it } from "vitest";
import { describeTimeAgo } from "@/lib/time-ago";

const NOW = new Date("2026-12-10T12:00:00Z");

describe("describeTimeAgo", () => {
	it.each([
		["same moment is today", "2026-12-10T12:00:00Z", "today"],
		["a future date is clamped to today", "2026-12-15T12:00:00Z", "today"],
		["one day back is yesterday", "2026-12-09T12:00:00Z", "yesterday"],
		["several days", "2026-12-05T12:00:00Z", "5 days ago"],
		["one week", "2026-12-03T12:00:00Z", "1 week ago"],
		["several weeks", "2026-11-19T12:00:00Z", "3 weeks ago"],
		["one month", "2026-11-10T12:00:00Z", "1 month ago"],
		["several months", "2026-04-16T12:00:00Z", "7 months ago"],
	])("%s", (_label, iso, expected) => {
		expect(describeTimeAgo(iso, NOW)).toBe(expected);
	});
});
