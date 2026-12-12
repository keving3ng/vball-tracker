export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queries, upsertPaymentWithAudit } from "@/lib/db";

interface UnpaidFee {
	eventId: string;
	title: string;
	startDate: string;
	amountOwed: number;
}

export async function GET() {
	const rows = queries.getUnpaidRunsForReconcile.all() as (UnpaidFee & {
		userId: string;
		name: string;
		displayName: string | null;
	})[];
	const p1Rows = queries.getUnpaidPlusOnesForReconcile.all() as (UnpaidFee & {
		hostUserId: string;
		plusOneUserId: string;
	})[];

	const playerMap = new Map<
		string,
		{ userId: string; name: string; displayName: string | null; unpaidRuns: (UnpaidFee & { plusOneUserId: string | null })[] }
	>();
	for (const { userId, name, displayName, eventId, title, startDate, amountOwed } of rows) {
		let entry = playerMap.get(userId);
		if (!entry) {
			entry = { userId, name, displayName, unpaidRuns: [] };
			playerMap.set(userId, entry);
		}
		entry.unpaidRuns.push({ eventId, title, startDate, amountOwed, plusOneUserId: null });
	}
	// +1 fees are listed under their host
	for (const { hostUserId, plusOneUserId, eventId, title, startDate, amountOwed } of p1Rows) {
		playerMap.get(hostUserId)?.unpaidRuns.push({ eventId, title, startDate, amountOwed, plusOneUserId });
	}
	for (const player of playerMap.values()) {
		player.unpaidRuns.sort((a, b) => b.startDate.localeCompare(a.startDate));
	}

	return NextResponse.json({ players: [...playerMap.values()] });
}

export async function POST(req: Request) {
	const { payments } = (await req.json()) as {
		payments: { userId: string; eventId: string; amountOwed: number }[];
	};

	for (const p of payments) {
		upsertPaymentWithAudit({
			eventId: p.eventId,
			userId: p.userId,
			amount: p.amountOwed,
			amountPaid: p.amountOwed,
			paid: 1,
			method: null,
			note: "reconciled",
			action: "marked_paid",
		});
	}

	return NextResponse.json({ ok: true, count: payments.length });
}
