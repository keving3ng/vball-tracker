"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { buildOwedReminder, fmtDate } from "@/lib/utils";
import { useCopied } from "@/components/shared";
import { describeOwingRuns } from "@/lib/owing-runs";
import { filterOwing } from "@/lib/owing-filter";
import { searchPlayers } from "@/lib/player-search";
import { describeOwed, summarizeOwed } from "@/lib/owed-summary";
import {
	buildPlayerFiltersSearch,
	parsePlayerFilters,
} from "@/lib/player-filters-url";
import { describeShowing } from "@/lib/showing-count";
import { buildWhoOwes } from "@/lib/who-owes";
import { describeTimeAgo } from "@/lib/time-ago";

interface PlayerStats {
	userId: string;
	name: string;
	displayName: string | null;
	totalRuns: number;
	owingRuns: number;
	balance: number;
	lastAttendedDate: string | null;
}

type SortKey = "name" | "runs" | "balance" | "lastAttended";
type SortDir = "asc" | "desc";

function fmtDay(iso: string | null): string {
	return iso
		? fmtDate(iso, { month: "short", day: "numeric", year: "numeric" })
		: "—";
}

// Owed amounts in red, credit in green, a dash when settled.
function BalanceText({
	balance,
	owingRuns = 0,
	className = "",
}: {
	balance: number;
	owingRuns?: number;
	className?: string;
}) {
	if (balance < 0)
		return (
			<span className={`text-destructive font-medium ${className}`}>
				${Math.abs(balance).toFixed(2)} owed
				{owingRuns > 0 && (
					<span className="ml-1 font-normal text-muted-foreground">
						· {describeOwingRuns(owingRuns)}
					</span>
				)}
			</span>
		);
	if (balance > 0)
		return (
			<span className={`text-green-600 font-medium ${className}`}>
				${balance.toFixed(2)} credit
			</span>
		);
	return <span className={className}>—</span>;
}

export default function PlayersPage() {
	const [players, setPlayers] = useState<PlayerStats[]>([]);
	const [loading, setLoading] = useState(true);
	const { copied: copiedId, copy } = useCopied();
	const [sortKey, setSortKey] = useState<SortKey>("runs");
	const [sortDir, setSortDir] = useState<SortDir>("desc");
	const [initialFilters] = useState(() =>
		parsePlayerFilters(
			typeof window === "undefined" ? "" : window.location.search,
		),
	);
	const [owingOnly, setOwingOnly] = useState(initialFilters.owingOnly);
	const [now] = useState(() => new Date());
	const [query, setQuery] = useState(initialFilters.query);

	useEffect(() => {
		const search = buildPlayerFiltersSearch({ owingOnly, query });
		window.history.replaceState(
			null,
			"",
			`${window.location.pathname}${search}`,
		);
	}, [owingOnly, query]);

	useEffect(() => {
		fetch("/api/players")
			.then((r) => {
				if (!r.ok) throw new Error(`Failed to load players: ${r.status}`);
				return r.json();
			})
			.then(setPlayers)
			.finally(() => setLoading(false));
	}, []);

	async function copyReminder(p: PlayerStats) {
		// No per-run breakdown on this page — the profile page itemizes it.
		await copy(buildOwedReminder(p.balance, []), p.userId);
	}

	const whoOwesText = buildWhoOwes(players);

	function toggleSort(key: SortKey) {
		if (sortKey === key) {
			setSortDir((d) => (d === "asc" ? "desc" : "asc"));
		} else {
			setSortKey(key);
			setSortDir(key === "name" ? "asc" : "desc");
		}
	}

	const sorted = [
		...searchPlayers(filterOwing(players, owingOnly), query),
	].sort((a, b) => {
		let cmp = 0;
		if (sortKey === "name") {
			const na = (a.displayName ?? a.name).toLowerCase();
			const nb = (b.displayName ?? b.name).toLowerCase();
			cmp = na.localeCompare(nb);
		} else if (sortKey === "runs") {
			cmp = a.totalRuns - b.totalRuns;
		} else if (sortKey === "balance") {
			cmp = a.balance - b.balance;
		} else if (sortKey === "lastAttended") {
			if (!a.lastAttendedDate && !b.lastAttendedDate) cmp = 0;
			else if (!a.lastAttendedDate) cmp = -1;
			else if (!b.lastAttendedDate) cmp = 1;
			else cmp = a.lastAttendedDate.localeCompare(b.lastAttendedDate);
		}
		return sortDir === "asc" ? cmp : -cmp;
	});

	function SortHeader({
		label,
		col,
		className,
	}: {
		label: string;
		col: SortKey;
		className?: string;
	}) {
		const active = sortKey === col;
		return (
			<th
				className={`px-4 py-2 font-medium cursor-pointer select-none hover:text-foreground transition-colors ${className ?? ""}`}
				onClick={() => toggleSort(col)}
			>
				{label}
				<span className="ml-1 text-xs">
					{active ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
				</span>
			</th>
		);
	}

	if (loading)
		return <p className="text-muted-foreground">Loading players...</p>;

	return (
		<div className="space-y-6">
			<h1 className="text-2xl font-bold">Players</h1>
			<p className="text-sm text-muted-foreground" data-testid="owed-summary">
				{describeOwed(summarizeOwed(players.map((p) => p.balance)))}
			</p>
			{whoOwesText !== "" && (
				<button
					onClick={() => copy(whoOwesText, "who-owes")}
					className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted transition-colors"
				>
					{copiedId === "who-owes" ? "Copied!" : "Copy who owes"}
				</button>
			)}
			<input
				type="search"
				value={query}
				onChange={(e) => setQuery(e.target.value)}
				placeholder="Search players"
				aria-label="Search players"
				className="w-full sm:w-64 rounded-md border px-3 py-1.5 text-sm bg-background"
			/>
			<label className="flex items-center gap-2 text-sm">
				<input
					type="checkbox"
					checked={owingOnly}
					onChange={(e) => setOwingOnly(e.target.checked)}
				/>
				Owing only
			</label>
			{describeShowing(sorted.length, players.length) !== "" && (
				<p
					className="text-xs text-muted-foreground"
					data-testid="showing-count"
				>
					{describeShowing(sorted.length, players.length)}
				</p>
			)}
			{sorted.length === 0 && (
				<p className="text-sm text-muted-foreground">
					{query.trim() === ""
						? "Nobody owes anything."
						: "No players match your search."}
				</p>
			)}

			{/* Mobile: card stack */}
			<div className="sm:hidden space-y-2">
				{sorted.map((p) => (
					<div
						key={p.userId}
						className="flex items-center justify-between px-4 py-3 rounded-lg border"
					>
						<Link
							href={`/players/${p.userId}`}
							className="flex-1 min-w-0 hover:opacity-75"
						>
							<span className="font-medium">{p.displayName ?? p.name}</span>
							{p.displayName && (
								<span className="ml-1 text-xs text-muted-foreground">
									({p.name})
								</span>
							)}
							<p className="text-xs text-muted-foreground">
								{p.totalRuns} runs
								{p.lastAttendedDate && (
									<span className="ml-2">
										· {fmtDay(p.lastAttendedDate)} (
										{describeTimeAgo(p.lastAttendedDate, now)})
									</span>
								)}
							</p>
						</Link>
						<div className="flex items-center gap-2 shrink-0 ml-2">
							{p.balance < 0 && (
								<button
									onClick={() => copyReminder(p)}
									className="text-xs text-muted-foreground hover:text-foreground transition-colors"
								>
									{copiedId === p.userId ? "Copied!" : "Copy"}
								</button>
							)}
							<BalanceText
								balance={p.balance}
								owingRuns={p.owingRuns}
								className={
									p.balance === 0 ? "text-muted-foreground text-sm" : "text-sm"
								}
							/>
						</div>
					</div>
				))}
			</div>

			{/* Desktop: table */}
			<div className="hidden sm:block rounded-lg border overflow-hidden">
				<table className="w-full text-sm">
					<thead className="bg-muted text-muted-foreground">
						<tr>
							<SortHeader label="Player" col="name" className="text-left" />
							<SortHeader label="Runs" col="runs" className="text-center" />
							<SortHeader
								label="Last Attended"
								col="lastAttended"
								className="text-center"
							/>
							<SortHeader
								label="Balance"
								col="balance"
								className="text-center"
							/>
							<th className="px-4 py-2"></th>
						</tr>
					</thead>
					<tbody>
						{sorted.map((p, i) => (
							<tr
								key={p.userId}
								className={i % 2 === 0 ? "bg-background" : "bg-muted/30"}
							>
								<td className="px-4 py-2">
									<Link
										href={`/players/${p.userId}`}
										className="block font-medium hover:underline"
									>
										{p.displayName ?? p.name}
										{p.displayName && (
											<span className="ml-1 text-xs text-muted-foreground">
												({p.name})
											</span>
										)}
									</Link>
								</td>
								<td className="px-4 py-2 text-center">{p.totalRuns}</td>
								<td className="px-4 py-2 text-center text-muted-foreground">
									{fmtDay(p.lastAttendedDate)}
									{p.lastAttendedDate && (
										<span className="block text-xs">
											{describeTimeAgo(p.lastAttendedDate, now)}
										</span>
									)}
								</td>
								<td className="px-4 py-2 text-center">
									<BalanceText balance={p.balance} owingRuns={p.owingRuns} />
								</td>
								<td className="px-4 py-2 text-right">
									{p.balance < 0 && (
										<button
											onClick={() => copyReminder(p)}
											className="text-xs text-muted-foreground hover:text-foreground transition-colors"
										>
											{copiedId === p.userId ? "Copied!" : "Copy reminder"}
										</button>
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}
