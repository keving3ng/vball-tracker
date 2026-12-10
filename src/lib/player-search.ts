interface SearchablePlayer {
	name: string;
	displayName: string | null;
}

// Case-insensitive substring match on the display name or the Partiful name.
export function searchPlayers<T extends SearchablePlayer>(players: T[], query: string): T[] {
	const needle = query.trim().toLowerCase();
	if (needle === "") return players;
	return players.filter(
		(player) =>
			player.name.toLowerCase().includes(needle) ||
			(player.displayName ?? "").toLowerCase().includes(needle),
	);
}
