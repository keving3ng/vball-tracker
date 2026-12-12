import { describeOwingRuns } from "@/lib/owing-runs";
import { summarizeOwed } from "@/lib/owed-summary";

const MONEY_DECIMALS = 2;

export interface OwingPlayer {
	name: string;
	displayName: string | null;
	balance: number;
	owingRuns: number;
}

// Group-chat text: one "Name: $X.XX (N runs)" line per debtor, largest debt first, then a total.
// Empty string when nobody owes.
export function buildWhoOwes(players: OwingPlayer[]): string {
	const debtors = players
		.filter((p) => p.balance < 0)
		.sort((a, b) => a.balance - b.balance);
	if (debtors.length === 0) return "";
	const lines = debtors.map((p) => {
		const runs = describeOwingRuns(p.owingRuns);
		const amount = `$${Math.abs(p.balance).toFixed(MONEY_DECIMALS)}`;
		return `${p.displayName ?? p.name}: ${amount}${runs ? ` (${runs})` : ""}`;
	});
	const total = summarizeOwed(debtors.map((p) => p.balance)).totalOwed;
	lines.push(`Total: $${total.toFixed(MONEY_DECIMALS)}`);
	return lines.join("\n");
}
