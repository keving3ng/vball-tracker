export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getEventGuests } from "@keg/partiful-api";
import { queries, DEFAULT_SPLIT_COUNT, autoMarkPaid, hasHappened } from "@/lib/db";

export async function POST(
	_req: Request,
	{ params }: { params: { id: string } },
) {
	const guests = await getEventGuests(params.id);

	const run = queries.getRunBasic.get(params.id) as any;
	const runHasHappened = hasHappened(run?.startDate);

	// A cancelled run (isHosting = 0) keeps its guest list and past payments,
	// but stops generating any new charges.
	const isCancelled = run?.isHosting === 0;

	let totalCost: number | null = run?.totalCost ?? null;
	let splitCount: number = run?.splitCount ?? DEFAULT_SPLIT_COUNT;

	if (runHasHappened && totalCost == null) {
		const last = queries.getLastRunCost.get() as any;
		if (last?.totalCost != null) {
			totalCost = last.totalCost;
			splitCount = last.splitCount ?? DEFAULT_SPLIT_COUNT;
			queries.updateRunCost.run({ eventId: params.id, totalCost, splitCount });
		}
	}

	// Split the cost across who is actually going. guest.count is Partiful's headcount
	// including the guest themselves, so this already accounts for +1s. Overwrites any
	// manually entered split count.
	const attendeeCount = guests
		.filter((g) => g.status === "GOING")
		.reduce((sum, g) => sum + (g.count ?? 1), 0);
	if (!isCancelled && attendeeCount > 0) {
		splitCount = attendeeCount;
		queries.updateSplitCount.run(attendeeCount, params.id);
	}

	const amountOwed =
		!isCancelled && totalCost != null && splitCount > 0
			? totalCost / splitCount
			: 0;

	// Charges a GOING attendee once the run has happened; drops unpaid fees of anyone not going.
	const charge = (userId: string, status: string) => {
		if (runHasHappened && status === "GOING" && amountOwed > 0)
			queries.upsertPaymentOwed.run({ eventId: params.id, userId, amount: amountOwed });
		else if (status !== "GOING") queries.deleteUnpaidPayment.run(params.id, userId);
	};

	for (const guest of guests) {
		queries.upsertPlayer.run({ userId: guest.userId, name: guest.name });
		queries.upsertAttendance.run({
			eventId: params.id,
			userId: guest.userId,
			rsvpStatus: guest.status,
		});
		charge(guest.userId, guest.status);

		// +1s: keep existing ones (preserves manually added +1s) and add new ones only if
		// Partiful's count is higher than what exists.
		const plusOneIds = (
			queries.getPlusOnesForHost.all(guest.userId, params.id) as { userId: string }[]
		).map((p1) => p1.userId);
		for (let i = plusOneIds.length; i < (guest.count ?? 1) - 1; i++) {
			const plusOneUserId = `${guest.userId}__plus1__${params.id}__${i}`;
			queries.upsertAnonPlusOnePlayer.run({ userId: plusOneUserId });
			plusOneIds.push(plusOneUserId);
		}
		for (const userId of plusOneIds) {
			queries.upsertAttendancePlusOne.run({
				eventId: params.id,
				userId,
				rsvpStatus: guest.status,
				plusOneOf: guest.userId,
			});
			charge(userId, guest.status);
		}
	}

	// Auto-set host from last run if not already set
	let hostUserId: string | null = run?.hostUserId ?? null;
	if (!hostUserId) {
		const lastHost = queries.getLastRunHost.get() as any;
		if (lastHost?.hostUserId) {
			hostUserId = lastHost.hostUserId;
			queries.updateRunHost.run({ hostUserId, eventId: params.id });
		}
	}

	// Mark the host (if going) and guests with enough credit as paid, once the run has happened.
	if (runHasHappened && amountOwed > 0) {
		const goingIds = guests.filter((g) => g.status === "GOING").map((g) => g.userId);
		autoMarkPaid(params.id, amountOwed, goingIds, hostUserId);
	}

	return NextResponse.json({ synced: guests.length });
}
