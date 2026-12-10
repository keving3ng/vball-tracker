// "Showing 12 of 52 players", or an empty string when nothing is hidden.
export function describeShowing(shown: number, total: number): string {
	if (shown >= total) return "";
	return `Showing ${shown} of ${total} players`;
}
