export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queries, removeSinglePlusOne, chargeGoingGuests } from "@/lib/db";

// After a +1 is added or removed, split the run cost across the new GOING headcount.
function resplit(eventId: string) {
	const { count } = queries.getGoingCount.get(eventId) as { count: number };
	queries.updateSplitCount.run(count, eventId);
	const run = queries.getRunBasic.get(eventId) as { totalCost: number | null } | undefined;
	if (run?.totalCost != null && count > 0) chargeGoingGuests(eventId, run.totalCost / count);
}

export async function POST(
	request: Request,
	{ params }: { params: { id: string } },
): Promise<NextResponse> {
	const { hostUserId } = (await request.json()) as { hostUserId?: string };
	if (!hostUserId) {
		return NextResponse.json({ error: "hostUserId required" }, { status: 400 });
	}

	const row = queries.countPlusOnesForHost.get(hostUserId, params.id) as {
		count: number;
	};
	const plusOneUserId = `${hostUserId}__plus1__${params.id}__${row.count}`;

	queries.upsertAnonPlusOnePlayer.run({ userId: plusOneUserId });
	queries.upsertAttendancePlusOne.run({
		eventId: params.id,
		userId: plusOneUserId,
		rsvpStatus: "GOING",
		plusOneOf: hostUserId,
	});
	resplit(params.id);

	return NextResponse.json({ plusOneUserId });
}

export async function DELETE(
	request: Request,
	{ params }: { params: { id: string } },
): Promise<NextResponse> {
	const { plusOneUserId } = (await request.json()) as { plusOneUserId?: string };
	if (!plusOneUserId) {
		return NextResponse.json(
			{ error: "plusOneUserId required" },
			{ status: 400 },
		);
	}

	removeSinglePlusOne(params.id, plusOneUserId);
	resplit(params.id);

	return NextResponse.json({ removed: true });
}
