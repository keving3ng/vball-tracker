"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { fmtDate } from "@/lib/utils";
import type { PaymentAuditAction } from "@/lib/db";

// Copies text to the clipboard and reports which key was copied for 2 seconds.
export function useCopied() {
	const [copied, setCopied] = useState<string | null>(null);
	const copy = async (text: string, key = "") => {
		await navigator.clipboard.writeText(text);
		setCopied(key);
		setTimeout(() => setCopied((k) => (k === key ? null : k)), 2000);
	};
	return { copied, copy };
}

export function PrevNextNav({
	kind,
	prevId,
	nextId,
	allHref,
}: {
	kind: "run" | "player";
	prevId: string | null;
	nextId: string | null;
	allHref: string;
}) {
	const base = kind === "run" ? "/runs" : "/players";
	const linkClass = "text-muted-foreground hover:text-foreground";
	return (
		<div className="flex items-center justify-between text-sm">
			{prevId ? (
				<Link href={`${base}/${prevId}`} className={linkClass}>
					← Prev {kind}
				</Link>
			) : (
				<span />
			)}
			<Link href={allHref} className="text-xs text-muted-foreground hover:text-foreground">
				All {kind}s
			</Link>
			{nextId ? (
				<Link href={`${base}/${nextId}`} className={linkClass}>
					Next {kind} →
				</Link>
			) : (
				<span />
			)}
		</div>
	);
}

// Toggles a fee between paid (at the owed amount) and unpaid.
export function PaidButton({
	paid,
	onToggle,
}: {
	paid: boolean;
	onToggle: () => void;
}) {
	return (
		<Button variant={paid ? "default" : "outline"} size="sm" onClick={onToggle}>
			{paid ? "✓ Paid" : "Mark Paid"}
		</Button>
	);
}

export function AuditEntryRow({
	entry,
	children,
}: {
	entry: {
		userId: string;
		playerName: string;
		action: PaymentAuditAction;
		amountPaid: number | null;
		changedAt: string;
	};
	children?: React.ReactNode;
}) {
	const paid = entry.action === "marked_paid";
	return (
		<div className="px-4 py-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
			<Link href={`/players/${entry.userId}`} className="font-medium hover:underline">
				{entry.playerName}
			</Link>
			<span className={paid ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}>
				{paid ? "paid" : "unpaid"}
			</span>
			{entry.amountPaid != null && (
				<span className="text-muted-foreground">${entry.amountPaid.toFixed(2)}</span>
			)}
			{children}
			<span className="ml-auto text-xs text-muted-foreground">
				{fmtDate(entry.changedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
			</span>
		</div>
	);
}

// Click-to-edit text: shows `display`, or an input/textarea with Save and cancel.
export function InlineEdit({
	value,
	onSave,
	display,
	multiline = false,
	inputClassName,
}: {
	value: string;
	onSave: (v: string) => void | Promise<void>;
	display: (startEditing: () => void) => React.ReactNode;
	multiline?: boolean;
	inputClassName?: string;
}) {
	const [editing, setEditing] = useState(false);
	const [val, setVal] = useState(value);
	if (!editing)
		return display(() => {
			setVal(value);
			setEditing(true);
		});
	const save = async () => {
		await onSave(val);
		setEditing(false);
	};
	return (
		<div className={multiline ? "flex flex-col gap-2" : "flex items-center gap-2"}>
			{multiline ? (
				<textarea
					value={val}
					onChange={(e) => setVal(e.target.value)}
					className="w-full border rounded px-2 py-1 text-sm min-h-[60px]"
					autoFocus
				/>
			) : (
				<input
					value={val}
					onChange={(e) => setVal(e.target.value)}
					className={inputClassName}
					autoFocus
					onKeyDown={(e) => {
						if (e.key === "Enter") save();
						if (e.key === "Escape") setEditing(false);
					}}
				/>
			)}
			<div className="flex gap-2">
				<Button size="sm" onClick={save}>
					Save
				</Button>
				<Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
					{multiline ? "Cancel" : "✕"}
				</Button>
			</div>
		</div>
	);
}
