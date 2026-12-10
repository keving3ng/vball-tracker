// Keeps only players who owe money (negative balance) when owingOnly is true.
export function filterOwing<T extends { balance: number }>(players: T[], owingOnly: boolean): T[] {
	if (!owingOnly) return players;
	return players.filter((player) => player.balance < 0);
}
