const CENTS_PER_DOLLAR = 100;
const MONEY_DECIMALS = 2;

export interface OwedSummary {
	totalOwed: number;
	playersOwing: number;
}

// Sums only negative balances. Credits are not netted against what others owe.
export function summarizeOwed(balances: number[]): OwedSummary {
	let totalCents = 0;
	let playersOwing = 0;
	for (const balance of balances) {
		if (balance >= 0) continue;
		totalCents += Math.round(-balance * CENTS_PER_DOLLAR);
		playersOwing += 1;
	}
	return { totalOwed: totalCents / CENTS_PER_DOLLAR, playersOwing };
}

export function describeOwed(summary: OwedSummary): string {
	if (summary.playersOwing === 0) return "Everyone is settled";
	const noun = summary.playersOwing === 1 ? "player" : "players";
	return `$${summary.totalOwed.toFixed(MONEY_DECIMALS)} owed by ${summary.playersOwing} ${noun}`;
}
