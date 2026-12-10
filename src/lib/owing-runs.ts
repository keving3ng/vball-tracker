// "1 run" / "3 runs"; empty when the player owes for no runs.
export function describeOwingRuns(owingRuns: number): string {
	if (owingRuns <= 0) return "";
	return owingRuns === 1 ? "1 run" : `${owingRuns} runs`;
}
