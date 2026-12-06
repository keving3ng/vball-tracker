import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export const ETRANSFER_EMAIL = "kevingeng33@gmail.com";

// Builds the copy-paste reminder sent to a player who owes money.
// `runLines` are pre-formatted bullet lines, one per unpaid run — pass an empty
// array where the per-run breakdown isn't available and the total stands alone.
export function buildOwedReminder(balance: number, runLines: string[]): string {
	const owed = `$${Math.abs(balance).toFixed(2)}`;
	const signoff = "if this is incorrect lmk tyty";

	if (runLines.length === 0) {
		return `Hey, you owe me ${owed}. ${signoff}`;
	}

	return [`Hey, you owe me ${owed} from:`, "", ...runLines, "", signoff].join(
		"\n",
	);
}

// Formats an ISO date in the runs' local time zone.
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions): string {
	return new Date(iso).toLocaleString("en-CA", { ...opts, timeZone: "America/Toronto" });
}

// Orders by startDate (ascending, or descending with `desc`); undated items go last.
export function compareStartDate(
	a: { startDate: string | null },
	b: { startDate: string | null },
	desc = false,
): number {
	if (!a.startDate || !b.startDate) return Number(!a.startDate) - Number(!b.startDate);
	const cmp = a.startDate.localeCompare(b.startDate);
	return desc ? -cmp : cmp;
}

export function sendJson(url: string, body: unknown, method = "POST") {
	return fetch(url, {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}
