interface SearchableAuditEntry {
	playerName: string;
	eventTitle: string;
}

// Case-insensitive substring match on the player name or the run title.
export function searchAuditEntries<T extends SearchableAuditEntry>(
	entries: T[],
	query: string,
): T[] {
	const needle = query.trim().toLowerCase();
	if (needle === "") return entries;
	return entries.filter(
		(entry) =>
			entry.playerName.toLowerCase().includes(needle) ||
			entry.eventTitle.toLowerCase().includes(needle),
	);
}
