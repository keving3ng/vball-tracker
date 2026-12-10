"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { GlobalPaymentAuditLogRow } from "@/lib/db";
import { AuditEntryRow } from "@/components/shared";
import { searchAuditEntries } from "@/lib/audit-search";

export default function AuditLogPage() {
	const [entries, setEntries] = useState<GlobalPaymentAuditLogRow[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [query, setQuery] = useState("");

	useEffect(() => {
		fetch("/api/audit-log")
			.then((r) => {
				if (!r.ok) throw new Error(`Failed to load audit log: ${r.status}`);
				return r.json();
			})
			.then(setEntries)
			.catch((e) => setError(e instanceof Error ? e.message : "Unknown error"))
			.finally(() => setLoading(false));
	}, []);

	if (loading) return <p className="text-muted-foreground">Loading...</p>;
	if (error) return <p className="text-destructive">Error: {error}</p>;

	const visibleEntries = searchAuditEntries(entries, query);

	return (
		<div className="space-y-4">
			<h1 className="text-2xl font-bold">Payment Audit Log</h1>
			{entries.length > 0 && (
				<input
					type="search"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
					placeholder="Search by player or run"
					aria-label="Search audit log"
					className="w-full sm:w-64 rounded-md border px-3 py-1.5 text-sm bg-background"
				/>
			)}
			{visibleEntries.length < entries.length && (
				<p
					className="text-xs text-muted-foreground"
					data-testid="audit-showing-count"
				>
					Showing {visibleEntries.length} of {entries.length} entries
				</p>
			)}
			{entries.length === 0 && (
				<p className="text-muted-foreground">No payment history yet.</p>
			)}
			{entries.length > 0 && visibleEntries.length === 0 && (
				<p className="text-muted-foreground">No entries match your search.</p>
			)}
			{visibleEntries.length > 0 && (
				<div className="rounded-lg border overflow-hidden divide-y">
					{visibleEntries.map((e) => (
						<AuditEntryRow key={e.id} entry={e}>
							<span className="text-muted-foreground">for</span>
							<Link
								href={`/runs/${e.eventId}`}
								className="text-muted-foreground hover:underline hover:text-foreground"
							>
								{e.eventTitle}
							</Link>
						</AuditEntryRow>
					))}
				</div>
			)}
		</div>
	);
}
