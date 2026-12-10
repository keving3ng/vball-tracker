"use client";

import { Fragment, useEffect, useState, useCallback } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn, ETRANSFER_EMAIL, compareStartDate, fmtDate, sendJson } from "@/lib/utils";
import type { PaymentAuditAction } from "@/lib/db";
import Link from "next/link";
import { AuditEntryRow, InlineEdit, PaidButton, PrevNextNav, useCopied } from "@/components/shared";

interface RunListItem {
	id: string;
	title: string;
	startDate: string | null;
}

interface RunsResponse {
	upcoming: RunListItem[];
	past: RunListItem[];
}

interface Payment {
	amount: number;
	amountPaid: number | null;
	paid: boolean;
	method: string | null;
	note: string | null;
}

interface Guest {
	userId: string;
	name: string;
	partifulName: string;
	rsvpStatus: string;
	priorBalance: number;
	payment: Payment;
	plusOneOf: string | null;
	isAnonPlusOne: boolean;
}

interface Run {
	eventId: string;
	title: string;
	displayTitle: string | null;
	startDate: string | null;
	capacity: number | null;
	totalCost: number | null;
	splitCount: number;
	costPerHead: number | null;
	notes: string | null;
	syncedAt: string | null;
	hostUserId: string | null;
	isHosting: boolean;
	guests: Guest[];
}

interface Preset {
	name: string;
	totalCost: number;
	splitCount: number;
}

interface AuditLogEntry {
	id: number;
	userId: string;
	action: PaymentAuditAction;
	amountPaid: number | null;
	changedAt: string;
	playerName: string;
}

interface PlayerBasic {
	userId: string;
	name: string;
	displayName: string | null;
}

export default function RunPage({ params }: { params: { id: string } }) {
	const [run, setRun] = useState<Run | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [loading, setLoading] = useState(true);
	const [presets, setPresets] = useState<Preset[]>([]);
	const [showAddGuest, setShowAddGuest] = useState(false);
	const [newGuestName, setNewGuestName] = useState("");
	const [allPlayers, setAllPlayers] = useState<PlayerBasic[]>([]);
	const [activeTab, setActiveTab] = useState<"guests" | "payments">("guests");
	const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
	const [auditLogLoaded, setAuditLogLoaded] = useState(false);
	const [auditLogOpen, setAuditLogOpen] = useState(false);
	const { copied, copy } = useCopied();
	const [prevRunId, setPrevRunId] = useState<string | null>(null);
	const [nextRunId, setNextRunId] = useState<string | null>(null);

	const loadAuditLog = useCallback(
		async (force = false) => {
			if (auditLogLoaded && !force) return;
			try {
				const res = await fetch(`/api/runs/${params.id}/audit-log`);
				if (res.ok) {
					setAuditLog(await res.json());
				}
			} catch (auditLogError) {
				// leave existing entries; the log will refresh on next open
				console.error("Run page: failed to load audit log", auditLogError);
			} finally {
				setAuditLogLoaded(true);
			}
		},
		[params.id, auditLogLoaded],
	);

	const patchRun = useCallback(
		(body: Record<string, unknown>) => sendJson(`/api/runs/${params.id}`, body, "PATCH"),
		[params.id],
	);

	const reload = useCallback(async () => {
		const res = await fetch(`/api/runs/${params.id}`);
		if (res.ok) setRun(await res.json());
	}, [params.id]);

	const sync = useCallback(async () => {
		setSyncing(true);
		try {
			const runsData: RunsResponse = await fetch("/api/runs?refresh=1").then(
				(r) => r.json(),
			);
			const all = [...runsData.upcoming, ...runsData.past];
			const event = all.find((e) => e.id === params.id);
			if (event) {
				await patchRun({ title: event.title, startDate: event.startDate });
			}
			await fetch(`/api/runs/${params.id}/sync`, { method: "POST" });
			await reload();
		} finally {
			setSyncing(false);
		}
	}, [params.id, patchRun, reload]);

	const load = useCallback(async () => {
		const [runRes, presetsRes, allRunsRes] = await Promise.all([
			fetch(`/api/runs/${params.id}`),
			fetch("/api/settings?key=costPresets"),
			fetch("/api/runs"),
		]);
		if (runRes.ok) {
			setRun(await runRes.json());
		} else {
			await sync();
		}
		if (presetsRes.ok) setPresets(await presetsRes.json());
		if (allRunsRes.ok) {
			const { upcoming, past } = await allRunsRes.json();
			const all: { id: string; startDate: string | null }[] = [
				...upcoming,
				...past,
			];
			all.sort((a, b) => compareStartDate(a, b));
			const idx = all.findIndex((r) => r.id === params.id);
			setPrevRunId(all[idx - 1]?.id ?? null);
			setNextRunId(idx >= 0 ? (all[idx + 1]?.id ?? null) : null);
		}
		setLoading(false);
	}, [params.id, sync]);

	useEffect(() => {
		load();
	}, [load]);

	const recordPayment = async (
		userId: string,
		amountOwed: number,
		amountPaid: number | null,
	) => {
		await sendJson(`/api/runs/${params.id}/payments`, {
			userId,
			amount: amountOwed,
			amountPaid,
		});
		setAuditLogLoaded(false);
		if (auditLogOpen) {
			loadAuditLog(true);
		}
		setRun((prev) =>
			prev
				? {
						...prev,
						guests: prev.guests.map((g) =>
							g.userId === userId
								? {
										...g,
										payment: {
											...g.payment,
											amount: amountOwed,
											amountPaid,
											paid: amountPaid != null,
										},
									}
								: g,
						),
					}
				: prev,
		);
	};

	const updateCost = async (
		totalCost: number,
		splitCount: number,
		resetPayments = false,
	) => {
		await patchRun({ totalCost, splitCount, resetPayments });
		if (resetPayments) {
			await reload();
		} else {
			setRun((prev) =>
				prev
					? {
							...prev,
							totalCost,
							splitCount,
							costPerHead: totalCost / splitCount,
						}
					: prev,
			);
		}
	};

	const updateNotes = async (notes: string) => {
		await patchRun({ notes });
		setRun((prev) => (prev ? { ...prev, notes } : prev));
	};

	const updateHost = async (hostUserId: string | null) => {
		const oldHostId = run?.hostUserId ?? null;
		await patchRun({ hostUserId });
		setRun((prev) => {
			if (!prev) return prev;
			const costPerHead = prev.costPerHead ?? 0;
			return {
				...prev,
				hostUserId,
				guests: prev.guests.map((g) => {
					if (g.userId === hostUserId) {
						return {
							...g,
							payment: {
								...g.payment,
								amountPaid: g.payment?.amount ?? costPerHead,
							},
						};
					}
					if (
						g.userId === oldHostId &&
						g.payment?.amountPaid === (g.payment?.amount ?? costPerHead)
					) {
						return { ...g, payment: { ...g.payment, amountPaid: null } };
					}
					return g;
				}),
			};
		});
	};

	const updateHosting = async (isHosting: boolean) => {
		await patchRun({ isHosting });
		setRun((prev) => (prev ? { ...prev, isHosting } : prev));
		if (!isHosting) setActiveTab("guests");
	};

	const updateDisplayTitle = async (displayTitle: string | null) => {
		await patchRun({ displayTitle });
		setRun((prev) => (prev ? { ...prev, displayTitle } : prev));
	};

	const copyEventReminder = async () => {
		if (!run) return;
		const price =
			run.costPerHead != null ? `$${run.costPerHead.toFixed(2)}` : "the cost";
		await copy(`Hi all, please etransfer ${ETRANSFER_EMAIL} ${price}! Thanks!`);
	};

	const savePreset = async () => {
		if (!run?.totalCost) return;
		const name = window.prompt('Preset name (e.g. "Weekday $90 / 12"):');
		if (!name) return;
		const newPresets = [
			...presets,
			{ name, totalCost: run.totalCost, splitCount: run.splitCount },
		];
		await sendJson("/api/settings", { key: "costPresets", value: newPresets });
		setPresets(newPresets);
	};

	const addPlusOne = async (hostUserId: string) => {
		await sendJson(`/api/runs/${params.id}/plus-one`, { hostUserId });
		await reload();
	};

	const removePlusOne = async (plusOneUserId: string) => {
		await sendJson(`/api/runs/${params.id}/plus-one`, { plusOneUserId }, "DELETE");
		await reload();
	};

	const openAddGuest = async () => {
		setShowAddGuest(true);
		if (allPlayers.length === 0) {
			const res = await fetch("/api/players");
			if (res.ok) setAllPlayers(await res.json());
		}
	};

	const addGuest = async (userId?: string) => {
		const body = userId ? { userId } : { name: newGuestName.trim() };
		if (!userId && !newGuestName.trim()) return;
		await sendJson(`/api/runs/${params.id}/guests`, body);
		setNewGuestName("");
		setShowAddGuest(false);
		await reload();
	};

	if (loading) return <p className="text-muted-foreground">Loading...</p>;
	if (!run) return <p className="text-destructive">Run not found</p>;

	const going = run.guests.filter((g) => g.rsvpStatus === "GOING");
	const withStatus = (status: string) => run.guests.filter((g) => g.rsvpStatus === status);
	const notGoing = [
		...withStatus("MAYBE"),
		...withStatus("WAITLIST"),
		...run.guests.filter((g) => !["GOING", "MAYBE", "WAITLIST"].includes(g.rsvpStatus)),
	];
	const paid = going.filter((g) => g.payment?.amountPaid != null);
	const costPerHead = run.costPerHead ?? 0;

	// Separate primary guests from +1s and build host → plusOnes map
	// A +1 whose host is not in GOING is treated as primary so it always appears.
	const primaryGoingIds = new Set(
		going.filter((g) => !g.plusOneOf).map((g) => g.userId),
	);
	const primaryGoing = going.filter(
		(g) => !g.plusOneOf || !primaryGoingIds.has(g.plusOneOf),
	);
	const plusOneMap = new Map<string, Guest[]>();
	for (const g of going) {
		if (g.plusOneOf) {
			const list = plusOneMap.get(g.plusOneOf) ?? [];
			list.push(g);
			plusOneMap.set(g.plusOneOf, list);
		}
	}

	// Going guests with each host's +1s listed right under them.
	const goingRows = (mode: "guests" | "payments") => (
		<div className="rounded-lg border overflow-hidden divide-y">
			{primaryGoing.map((guest) => {
				const plusOnes = plusOneMap.get(guest.userId) ?? [];
				return (
					<Fragment key={guest.userId}>
						<FeeRow
							mode={mode}
							guest={guest}
							costPerHead={costPerHead}
							onRecord={recordPayment}
							plusOneCount={plusOnes.length}
							onAddPlusOne={addPlusOne}
						/>
						{plusOnes.map((p1) => (
							<FeeRow
								key={p1.userId}
								mode={mode}
								guest={p1}
								costPerHead={costPerHead}
								onRecord={recordPayment}
								onRemovePlusOne={removePlusOne}
							/>
						))}
					</Fragment>
				);
			})}
		</div>
	);

	const tabClass = (tab: "guests" | "payments") =>
		cn(
			"px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
			activeTab === tab
				? "border-foreground text-foreground"
				: "border-transparent text-muted-foreground hover:text-foreground",
		);

	return (
		<div className="space-y-5">
			<PrevNextNav kind="run" prevId={prevRunId} nextId={nextRunId} allHref="/" />

			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
				<div className="space-y-1">
					<InlineEdit
						value={run.displayTitle ?? ""}
						onSave={(v) => updateDisplayTitle(v.trim() || null)}
						inputClassName="text-2xl font-bold border-b border-input bg-transparent outline-none"
						display={(edit) => (
							<h1
								className="text-2xl font-bold cursor-pointer hover:underline decoration-dotted"
								onClick={edit}
								title="Click to set custom display name"
							>
								{run.displayTitle ?? run.title}
							</h1>
						)}
					/>
					{run.displayTitle && (
						<p className="text-xs text-muted-foreground">
							Partiful: {run.title}
						</p>
					)}
					<p className="text-muted-foreground text-sm">
						{run.startDate
							? fmtDate(run.startDate, {
									weekday: "long",
									year: "numeric",
									month: "long",
									day: "numeric",
									hour: "numeric",
									minute: "2-digit",
								})
							: "Date TBD"}
					</p>
					<InlineEdit
						multiline
						value={run.notes ?? ""}
						onSave={updateNotes}
						display={(edit) => (
							<p
								className="text-sm text-muted-foreground cursor-pointer hover:text-foreground min-h-[1.25rem]"
								onClick={edit}
							>
								{run.notes || <em>Add run notes…</em>}
							</p>
						)}
					/>
				</div>
				<div className="flex gap-2 self-start flex-wrap justify-end">
					<Button
						onClick={() => updateHosting(!run.isHosting)}
						variant="outline"
						size="sm"
						title={
							run.isHosting
								? "This run charges its guests — mark as cancelled / not hosting instead"
								: "This run charges nobody — mark as a run I'm hosting instead"
						}
					>
						{run.isHosting ? "🏠 Hosting" : "Cancelled / not hosting"}
					</Button>
					{run.isHosting && run.costPerHead != null && (
						<Button onClick={copyEventReminder} variant="outline" size="sm">
							{copied != null ? "Copied!" : "Copy reminder"}
						</Button>
					)}
					<a
						href={`https://partiful.com/events/${run.eventId}`}
						target="_blank"
						rel="noopener noreferrer"
						className={buttonVariants({ variant: "outline", size: "sm" })}
					>
						View on Partiful
					</a>
					<Button onClick={sync} disabled={syncing} variant="outline" size="sm">
						{syncing ? "Syncing..." : "Sync Partiful"}
					</Button>
				</div>
			</div>

			{!run.isHosting && (
				<div className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
					<span className="font-medium text-foreground">
						Cancelled / not hosting.
					</span>{" "}
					Nobody is charged for this run and it is left out of player balances
					and stats. Guests still sync. Payments already recorded are kept.
				</div>
			)}

			{/* Compact stats */}
			<div className="flex gap-5 text-sm">
				<div className="flex items-baseline gap-1.5">
					<span className="text-muted-foreground">Going</span>
					<span className="font-semibold text-base">
						{going.length}
						{run.capacity ? ` / ${run.capacity}` : ""}
					</span>
				</div>
				{run.isHosting && (
					<>
						<div className="w-px bg-border" />
						<div className="flex items-baseline gap-1.5">
							<span className="text-muted-foreground">Paid</span>
							<span className="font-semibold text-base">
								{paid.length} / {going.length}
							</span>
						</div>
					</>
				)}
			</div>

			<div className="space-y-4">
				<div className="flex border-b">
					<button onClick={() => setActiveTab("guests")} className={tabClass("guests")}>
						Guest List
					</button>
					{run.isHosting && (
						<button onClick={() => setActiveTab("payments")} className={tabClass("payments")}>
							Payments
						</button>
					)}
				</div>

				{activeTab === "guests" && (
					<div className="space-y-3">
						{going.length > 0 && goingRows("guests")}

						{notGoing.length > 0 && (
							<div className="rounded-lg border overflow-hidden divide-y opacity-60">
								{notGoing.map((guest) => (
									<div key={guest.userId} className="flex items-center px-4 py-2.5 gap-2.5 bg-background">
										<Link href={`/players/${guest.userId}`} className="font-medium hover:underline">
											{guest.name}
										</Link>
										<RsvpBadge status={guest.rsvpStatus} />
										<ManualTag userId={guest.userId} />
									</div>
								))}
							</div>
						)}

						<div>
							{showAddGuest ? (
								<AddGuestForm
									query={newGuestName}
									onQueryChange={setNewGuestName}
									allPlayers={allPlayers}
									currentGuestIds={new Set(run.guests.map((g) => g.userId))}
									onSelectExisting={(userId) => addGuest(userId)}
									onAddNew={() => addGuest()}
									onCancel={() => {
										setShowAddGuest(false);
										setNewGuestName("");
									}}
								/>
							) : (
								<Button variant="outline" size="sm" onClick={openAddGuest}>
									+ Add Guest
								</Button>
							)}
						</div>
					</div>
				)}

				{activeTab === "payments" && (
					<div className="space-y-3">
						<CostSection
							totalCost={run.totalCost}
							splitCount={run.splitCount}
							presets={presets}
							onUpdate={updateCost}
							onSavePreset={savePreset}
						/>
						<div className="flex items-center gap-3 flex-wrap text-sm">
							<span className="text-muted-foreground">Host:</span>
							<select
								value={run.hostUserId ?? ""}
								onChange={(e) => updateHost(e.target.value || null)}
								className="border rounded px-2 py-0.5 text-sm"
							>
								<option value="">None</option>
								{going
									.filter((g) => !g.isAnonPlusOne)
									.map((g) => (
										<option key={g.userId} value={g.userId}>
											{g.name}
										</option>
									))}
							</select>
						</div>
						{going.length > 0 && goingRows("payments")}
					</div>
				)}
			</div>

			<div className="border rounded-lg overflow-hidden">
				<button
					onClick={() => {
						if (!auditLogOpen) loadAuditLog();
						setAuditLogOpen((v) => !v);
					}}
					className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-muted/50 transition-colors"
				>
					<span>Payment history</span>
					<span className="text-muted-foreground">{auditLogOpen ? "▲" : "▼"}</span>
				</button>
				{auditLogOpen && (
					<div className="divide-y border-t">
						{!auditLogLoaded ? (
							<p className="px-4 py-3 text-sm text-muted-foreground">Loading…</p>
						) : auditLog.length === 0 ? (
							<p className="px-4 py-3 text-sm text-muted-foreground">
								No payment history yet.
							</p>
						) : (
							auditLog.map((e) => <AuditEntryRow key={e.id} entry={e} />)
						)}
					</div>
				)}
			</div>

			{run.syncedAt && (
				<p className="text-xs text-muted-foreground">
					Last synced: {new Date(run.syncedAt).toLocaleString()}
				</p>
			)}
		</div>
	);
}

function ManualTag({ userId }: { userId: string }) {
	if (!userId.startsWith("manual-")) return null;
	return <span className="text-xs text-muted-foreground bg-muted px-1 rounded">manual</span>;
}

function AddGuestForm({
	query,
	onQueryChange,
	allPlayers,
	currentGuestIds,
	onSelectExisting,
	onAddNew,
	onCancel,
}: {
	query: string;
	onQueryChange: (v: string) => void;
	allPlayers: PlayerBasic[];
	currentGuestIds: Set<string>;
	onSelectExisting: (userId: string) => void;
	onAddNew: () => void;
	onCancel: () => void;
}) {
	const q = query.trim().toLowerCase();
	const suggestions = q
		? allPlayers.filter(
				(p) =>
					!currentGuestIds.has(p.userId) &&
					((p.displayName ?? p.name).toLowerCase().includes(q) ||
						p.name.toLowerCase().includes(q)),
			)
		: [];

	return (
		<div className="space-y-1">
			<div className="flex gap-2">
				<input
					value={query}
					onChange={(e) => onQueryChange(e.target.value)}
					placeholder="Search players or enter new name"
					className="border rounded px-2 py-1 text-sm flex-1 min-w-0"
					autoFocus
					onKeyDown={(e) => {
						if (e.key === "Escape") onCancel();
					}}
				/>
				<Button size="sm" variant="ghost" onClick={onCancel}>
					✕
				</Button>
			</div>
			{q && (
				<div className="border rounded overflow-hidden text-sm">
					{suggestions.map((p) => (
						<button
							key={p.userId}
							className="w-full text-left px-3 py-2 hover:bg-muted flex items-center gap-2"
							onClick={() => onSelectExisting(p.userId)}
						>
							<span className="font-medium">{p.displayName ?? p.name}</span>
							{p.displayName && (
								<span className="text-muted-foreground text-xs">{p.name}</span>
							)}
						</button>
					))}
					<button
						className="w-full text-left px-3 py-2 hover:bg-muted text-muted-foreground"
						onClick={onAddNew}
					>
						+ Add &ldquo;{query.trim()}&rdquo; as new player
					</button>
				</div>
			)}
		</div>
	);
}

// A going guest's row. Guest-list mode shows +1 controls; payments mode shows the fee and credit.
function FeeRow({
	mode,
	guest,
	costPerHead,
	onRecord,
	plusOneCount = 0,
	onAddPlusOne,
	onRemovePlusOne,
}: {
	mode: "guests" | "payments";
	guest: Guest;
	costPerHead: number;
	onRecord: (userId: string, amountOwed: number, amountPaid: number | null) => void;
	plusOneCount?: number;
	onAddPlusOne?: (hostUserId: string) => void;
	onRemovePlusOne?: (plusOneUserId: string) => void;
}) {
	const amountOwed = guest.payment?.amount ?? costPerHead;
	const isPaid = guest.payment?.amountPaid != null;
	const credit = guest.priorBalance ?? 0;
	return (
		<div
			className={cn(
				"flex items-center px-4 py-2.5 gap-3 bg-background",
				onRemovePlusOne && "pl-10",
			)}
		>
			<PaidButton
				paid={isPaid}
				onToggle={() => onRecord(guest.userId, amountOwed, isPaid ? null : amountOwed)}
			/>
			<div className="flex items-center gap-3">
				<Link href={`/players/${guest.userId}`} className="font-medium hover:underline">
					{guest.name}
				</Link>
				{plusOneCount > 0 && (
					<span className="text-xs text-muted-foreground">(+{plusOneCount})</span>
				)}
				{mode === "guests" && <ManualTag userId={guest.userId} />}
				{mode === "payments" && (
					<span className="text-sm text-muted-foreground">${amountOwed.toFixed(2)}</span>
				)}
				{mode === "payments" && credit > 0 && (
					<span className="text-xs text-green-600 dark:text-green-400">
						credit ${credit.toFixed(2)}
					</span>
				)}
			</div>
			{mode === "guests" && (
				<div className="ml-auto">
					{onRemovePlusOne ? (
						<button
							onClick={() => onRemovePlusOne(guest.userId)}
							className="text-xs text-muted-foreground hover:text-destructive transition-colors px-1"
							title="Remove this +1"
						>
							×
						</button>
					) : (
						<button
							onClick={() => onAddPlusOne?.(guest.userId)}
							className="text-xs text-muted-foreground hover:text-foreground transition-colors px-1"
							title="Add +1"
						>
							+1
						</button>
					)}
				</div>
			)}
		</div>
	);
}

const RESET_WARNING =
	"This will reset all payment statuses to unpaid (except the host and players with sufficient credit).";
const perHead = (totalCost: number, splitCount: number) =>
	`$${totalCost.toFixed(2)} ÷ ${splitCount} = $${(totalCost / splitCount).toFixed(2)}/head`;

function CostSection({
	totalCost,
	splitCount,
	presets,
	onUpdate,
	onSavePreset,
}: {
	totalCost: number | null;
	splitCount: number;
	presets: Preset[];
	onUpdate: (t: number, s: number, resetPayments?: boolean) => void;
	onSavePreset: () => void;
}) {
	const [editing, setEditing] = useState(false);
	const [cost, setCost] = useState(String(totalCost ?? ""));
	const [split, setSplit] = useState(String(splitCount));
	useEffect(() => {
		setCost(String(totalCost ?? ""));
		setSplit(String(splitCount));
	}, [totalCost, splitCount]);
	const costPerHead =
		totalCost != null ? (totalCost / splitCount).toFixed(2) : null;

	const handleSave = () => {
		const newCost = parseFloat(cost);
		const newSplit = parseInt(split) || 12;
		if (totalCost != null) {
			if (!window.confirm(`Change run cost to ${perHead(newCost, newSplit)}?\n\n${RESET_WARNING}`)) return;
			onUpdate(newCost, newSplit, true);
		} else {
			onUpdate(newCost, newSplit, false);
		}
		setEditing(false);
	};
	const onKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === "Enter") handleSave();
		if (e.key === "Escape") setEditing(false);
	};

	if (!editing)
		return (
			<div className="flex items-center gap-3 flex-wrap text-sm">
				<span className="text-muted-foreground">Run cost:</span>
				<button
					onClick={() => setEditing(true)}
					className="font-medium underline decoration-dotted"
				>
					{totalCost != null
						? `$${totalCost.toFixed(2)} ÷ ${splitCount}`
						: "Set cost"}
				</button>
				{costPerHead && (
					<span className="text-muted-foreground">= ${costPerHead} / head</span>
				)}
				{presets.length > 0 && (
					<select
						className="text-xs border rounded px-1 py-0.5 text-muted-foreground"
						defaultValue=""
						onChange={(e) => {
							const p = presets[parseInt(e.target.value)];
							if (!p) return;
							e.target.value = "";
							if (window.confirm(`Apply preset "${p.name}"?\n${perHead(p.totalCost, p.splitCount)}\n\n${RESET_WARNING}`))
								onUpdate(p.totalCost, p.splitCount, true);
						}}
					>
						<option value="">Apply preset…</option>
						{presets.map((p, i) => (
							<option key={i} value={i}>
								{p.name}
							</option>
						))}
					</select>
				)}
				{totalCost != null && (
					<button
						onClick={onSavePreset}
						className="text-xs text-muted-foreground underline decoration-dotted"
					>
						Save as preset
					</button>
				)}
			</div>
		);

	return (
		<div className="flex flex-wrap items-center gap-2 text-sm">
			<span className="text-muted-foreground">$</span>
			<input
				type="number"
				value={cost}
				onChange={(e) => setCost(e.target.value)}
				className="w-20 border rounded px-2 py-0.5"
				placeholder="120"
				autoFocus
				onKeyDown={onKeyDown}
			/>
			<span className="text-muted-foreground">÷</span>
			<input
				type="number"
				value={split}
				onChange={(e) => setSplit(e.target.value)}
				className="w-16 border rounded px-2 py-0.5"
				onKeyDown={onKeyDown}
			/>
			<Button size="sm" onClick={handleSave}>
				Save
			</Button>
			<Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
				✕
			</Button>
			<p className="w-full text-xs text-muted-foreground">
				Split count is set to the number of guests going and is updated on every
				sync.
			</p>
		</div>
	);
}

function RsvpBadge({ status }: { status: string }) {
	const variants: Record<string, "default" | "secondary" | "destructive"> = {
		GOING: "default",
		MAYBE: "secondary",
		NOT_GOING: "destructive",
	};
	return <Badge variant={variants[status] ?? "secondary"}>{status}</Badge>;
}
