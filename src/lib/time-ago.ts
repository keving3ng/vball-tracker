const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const MS_PER_DAY =
	HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;
const DAYS_PER_WEEK = 7;
const DAYS_PER_MONTH = 30;

function plural(count: number, unit: string): string {
	return count === 1 ? `1 ${unit} ago` : `${count} ${unit}s ago`;
}

// "today", "yesterday", "5 days ago", "3 weeks ago", "2 months ago". Future dates count as today.
export function describeTimeAgo(iso: string, now: Date): string {
	const days = Math.floor(
		(now.getTime() - new Date(iso).getTime()) / MS_PER_DAY,
	);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < DAYS_PER_WEEK) return plural(days, "day");
	if (days < DAYS_PER_MONTH)
		return plural(Math.floor(days / DAYS_PER_WEEK), "week");
	return plural(Math.floor(days / DAYS_PER_MONTH), "month");
}
