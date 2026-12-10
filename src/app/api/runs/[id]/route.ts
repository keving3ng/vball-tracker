export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queries, DEFAULT_SPLIT_COUNT, priorBalances, autoMarkPaid, chargeGoingGuests, hasHappened } from "@/lib/db";

export async function GET(
	_req: Request,
	{ params }: { params: { id: string } },
) {
	const rows = queries.getRunWithGuests.all(params.id);
	const r0 = rows[0];
	if (!r0)
		return NextResponse.json({ error: "Run not found" }, { status: 404 });
	const splitCount = r0.splitCount ?? DEFAULT_SPLIT_COUNT;
	const costPerHead =
		r0.totalCost != null ? r0.totalCost / splitCount : (r0.costPerHead ?? null);

	const balances = priorBalances(params.id);

	const run = {
		eventId: r0.eventId,
		title: r0.title,
		displayTitle: (r0.displayTitle as string | null) ?? null,
		startDate: r0.startDate,
		capacity: r0.capacity,
		totalCost: r0.totalCost,
		splitCount,
		costPerHead,
		notes: r0.notes,
		syncedAt: r0.syncedAt,
		hostUserId: r0.hostUserId ?? null,
		isHosting: r0.isHosting !== 0,
		guests: rows
			.flatMap((r) => {
				const guestId = r.userId;
				if (!guestId) return [];
				return [{
				userId: guestId,
				name: r.displayName ?? r.name,
				partifulName: r.name,
				rsvpStatus: r.rsvpStatus,
				priorBalance: balances.get(guestId) ?? 0,
				payment: {
					amount: r.amount,
					amountPaid: r.amountPaid,
					paid: r.amountPaid != null,
					method: r.method,
					note: r.note,
				},
				plusOneOf: typeof r.plus_one_of === "string" ? r.plus_one_of : null,
				isAnonPlusOne: Boolean(r.is_anon_plus_one),
				}];
			}),
	};

	return NextResponse.json(run);
}

export async function PATCH(
	req: Request,
	{ params }: { params: { id: string } },
) {
	const body = await req.json();

	if (body.title) {
		queries.upsertRun.run({
			eventId: params.id,
			title: body.title,
			startDate: body.startDate ?? null,
		});
	}
	if (body.totalCost !== undefined || body.splitCount !== undefined) {
		const newTotalCost: number | null = body.totalCost ?? null;
		const newSplitCount: number = body.splitCount ?? DEFAULT_SPLIT_COUNT;
		queries.updateRunCost.run({
			eventId: params.id,
			totalCost: newTotalCost,
			splitCount: newSplitCount,
		});
		const run = queries.getRunBasic.get(params.id);
		if (hasHappened(run?.startDate) && newTotalCost != null && newTotalCost > 0) {
			if (body.resetPayments) {
				queries.clearAllPaymentsForRun.run(params.id);
			}
			const amountOwed = newTotalCost / newSplitCount;
			const going = chargeGoingGuests(params.id, amountOwed);
			const host = run?.hostUserId ?? null;
			autoMarkPaid(params.id, amountOwed, host ? [host, ...going] : going, host);
		}
	}
	if ("displayTitle" in body) {
		queries.updateRunDisplayTitle.run({
			eventId: params.id,
			displayTitle: body.displayTitle ?? null,
		});
	}
	if (body.notes !== undefined) {
		queries.updateRunNotes.run({ eventId: params.id, notes: body.notes });
	}
	if ("isHosting" in body) {
		queries.updateRunHosting.run({
			eventId: params.id,
			isHosting: body.isHosting ? 1 : 0,
		});
	}
	if ("hostUserId" in body) {
		const current = queries.getRunBasic.get(params.id);
		const oldHostId: string | null = current?.hostUserId ?? null;
		const newHostId: string | null = body.hostUserId ?? null;

		queries.updateRunHost.run({ hostUserId: newHostId, eventId: params.id });

		if (newHostId && current?.totalCost != null && current.totalCost > 0) {
			const costPerHead =
				current.totalCost / (current.splitCount ?? DEFAULT_SPLIT_COUNT);
			queries.markHostPaid.run({
				amount: costPerHead,
				amountPaid: costPerHead,
				eventId: params.id,
				userId: newHostId,
			});
		}
		if (oldHostId && oldHostId !== newHostId) {
			queries.clearHostPayment.run(params.id, oldHostId);
		}
	}

	return NextResponse.json({ ok: true });
}
