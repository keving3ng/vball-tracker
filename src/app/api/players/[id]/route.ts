export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queries, DEFAULT_SPLIT_COUNT } from "@/lib/db";

export async function GET(
	_req: Request,
	{ params }: { params: { id: string } },
) {
	const rows = queries.getPlayerProfile.all(params.id);
	if (!rows.length)
		return NextResponse.json({ error: "Player not found" }, { status: 404 });

	const p = rows[0];
	if (!p)
		return NextResponse.json({ error: "Player not found" }, { status: 404 });

	// +1s this player has brought, grouped by run
	const p1Rows = queries.getPlusOnesForPlayer.all(params.id) as {
		eventId: string;
		plusOneUserId: string;
		amountOwed: number;
		amountPaid: number | null;
	}[];
	const plusOnesByRun = new Map<string, { userId: string; amountOwed: number; amountPaid: number | null; paid: boolean }[]>();
	for (const { eventId, plusOneUserId, amountOwed, amountPaid } of p1Rows) {
		let list = plusOnesByRun.get(eventId);
		if (!list) {
			list = [];
			plusOnesByRun.set(eventId, list);
		}
		list.push({ userId: plusOneUserId, amountOwed, amountPaid, paid: amountPaid != null });
	}

	const runs = rows
		.flatMap((r) => {
			const runEventId = r.eventId;
			if (!runEventId) return [];
			const splitCount = r.splitCount ?? DEFAULT_SPLIT_COUNT;
			const amountOwed =
				r.amount ?? (r.totalCost != null ? r.totalCost / splitCount : 0);
			const amountPaid: number | null =
				r.amountPaid;
			return [{
				eventId: runEventId,
				title: r.displayTitle ?? r.title,
				startDate: r.startDate,
				amountOwed,
				amountPaid,
				paid: amountPaid != null,
				method: r.method,
				note: r.note,
				plusOnes: plusOnesByRun.get(runEventId) ?? [],
			}];
		});

	const balance = runs.reduce(
		(sum, r) => sum + (r.amountPaid ?? 0) - r.amountOwed,
		0,
	);

	// Streaks count consecutive hosted runs attended, most recent first.
	const history = queries.getPlayerAttendanceHistory.all(params.id) as { attended: number }[];
	const firstMiss = history.findIndex((row) => !row.attended);
	const currentStreak = firstMiss === -1 ? history.length : firstMiss;
	let bestStreak = 0;
	let streak = 0;
	for (const row of history) {
		streak = row.attended ? streak + 1 : 0;
		bestStreak = Math.max(bestStreak, streak);
	}

	return NextResponse.json({
		userId: p.userId,
		name: p.name,
		displayName: p.displayName,
		notes: p.notes,
		balance,
		currentStreak,
		bestStreak,
		runs,
	});
}

export async function PATCH(
	req: Request,
	{ params }: { params: { id: string } },
) {
	const body = await req.json();
	const existing = queries.getPlayerProfile.all(params.id)[0];
	if (!existing)
		return NextResponse.json({ error: "Player not found" }, { status: 404 });

	queries.updatePlayerProfile.run({
		userId: params.id,
		displayName:
			body.displayName !== undefined ? body.displayName : existing.displayName,
		notes: body.notes !== undefined ? body.notes : existing.notes,
	});

	return NextResponse.json({ ok: true });
}
