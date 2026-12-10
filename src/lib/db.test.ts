import { describe, expect, it } from "vitest";
import fc from "fast-check";
import db, {
	applyGmailReceiptAllocations,
	chargeGoingGuests,
	queries,
} from "@/lib/db";

const CENTS_PER_DOLLAR = 100;
const MAX_TOTAL_CENTS = 100_000;
const MAX_GUESTS = 30;
const MAX_FEE_CENTS = 50_000;
const MAX_FEES = 6;
const RECEIPT_CENTS = 1000;
const FEE_ONE_CENT_OVER = 10.01;
const SMALL_RECEIPT_CENTS = 500;
const SMALL_FEE = 5;
const RUN_DATE = "2026-11-01T19:00:00.000Z";
const RECEIVED_AT = "2026-12-01T15:30:00.000Z";

let runCounter = 0;
let receiptCounter = 0;

interface SeededRun {
	eventId: string;
	guestIds: string[];
}

interface ReceiptState {
	unallocatedAmount: number;
	status: string;
}

function seedRun(guestCount: number, totalCents: number): SeededRun {
	runCounter += 1;
	const eventId = `run-${runCounter}`;
	queries.upsertRun.run({ eventId, title: "Test run", startDate: RUN_DATE });
	queries.updateRunCost.run({
		eventId,
		totalCost: totalCents / CENTS_PER_DOLLAR,
		splitCount: guestCount,
	});
	const guestIds: string[] = [];
	for (let index = 0; index < guestCount; index += 1) {
		const userId = `${eventId}-guest-${index}`;
		queries.upsertPlayer.run({ userId, name: `Guest ${index}` });
		queries.upsertAttendance.run({ eventId, userId, rsvpStatus: "GOING" });
		guestIds.push(userId);
	}
	return { eventId, guestIds };
}

function sumOwedCents(eventId: string): number {
	const row = db
		.prepare<[string], { total: number }>(
			"SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE eventId = ?",
		)
		.get(eventId);
	return Math.round((row?.total ?? 0) * CENTS_PER_DOLLAR);
}

function insertReceipt(amountCents: number): number {
	receiptCounter += 1;
	const gmailMessageId = `gmail-${receiptCounter}`;
	queries.insertGmailReceipt.run({
		gmailMessageId,
		senderName: "Jane Doe",
		amount: amountCents / CENTS_PER_DOLLAR,
		transferDate: "2026-12-01",
		receivedAt: RECEIVED_AT,
		subject: "INTERAC e-Transfer",
	});
	const row = db
		.prepare<[string], { id: number }>(
			"SELECT id FROM gmail_receipts WHERE gmailMessageId = ?",
		)
		.get(gmailMessageId);
	if (!row) throw new Error("Receipt was not inserted");
	return row.id;
}

function readReceipt(receiptId: number): ReceiptState {
	const receipt = queries.getGmailReceipt.get(receiptId) as
		| ReceiptState
		| undefined;
	if (!receipt) throw new Error("Receipt not found");
	return receipt;
}

function seedOneFee(amount: number): { eventId: string; userId: string } {
	const { eventId, guestIds } = seedRun(1, 1);
	const userId = guestIds[0];
	if (!userId) throw new Error("Seed produced no guest");
	queries.upsertPaymentOwed.run({ eventId, userId, amount });
	return { eventId, userId };
}

describe("splitting a run cost", () => {
	it("charges shares that add back up to the total to the cent", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: MAX_TOTAL_CENTS }),
				fc.integer({ min: 1, max: MAX_GUESTS }),
				(totalCents, guestCount) => {
					const { eventId } = seedRun(guestCount, totalCents);
					chargeGoingGuests(
						eventId,
						totalCents / CENTS_PER_DOLLAR / guestCount,
					);
					expect(sumOwedCents(eventId)).toBe(totalCents);
				},
			),
		);
	});
});

describe("applying a Gmail receipt", () => {
	it("keeps allocated plus unallocated equal to the receipt amount to the cent", () => {
		const fees = fc.array(fc.integer({ min: 1, max: MAX_FEE_CENTS }), {
			minLength: 1,
			maxLength: MAX_FEES,
		});
		fc.assert(
			fc.property(
				fees,
				fc.integer({ min: 0, max: MAX_FEE_CENTS }),
				(feeCents, extraCents) => {
					const allocatedCents = feeCents.reduce(
						(sum, cents) => sum + cents,
						0,
					);
					const receiptCents = allocatedCents + extraCents;
					const receiptId = insertReceipt(receiptCents);
					const { eventId, guestIds } = seedRun(feeCents.length, 1);
					const allocations = guestIds.map((userId, index) => {
						const amountOwed = (feeCents[index] ?? 0) / CENTS_PER_DOLLAR;
						queries.upsertPaymentOwed.run({
							eventId,
							userId,
							amount: amountOwed,
						});
						return { eventId, userId, amountOwed };
					});

					applyGmailReceiptAllocations(receiptId, allocations);

					const receipt = readReceipt(receiptId);
					expect(
						Math.round(receipt.unallocatedAmount * CENTS_PER_DOLLAR) +
							allocatedCents,
					).toBe(receiptCents);
					expect(receipt.status).toBe(extraCents === 0 ? "applied" : "partial");
				},
			),
		);
	});

	it("refuses allocations that exceed the receipt and leaves it pending", () => {
		const receiptId = insertReceipt(RECEIPT_CENTS);
		const { eventId, userId } = seedOneFee(FEE_ONE_CENT_OVER);

		expect(() =>
			applyGmailReceiptAllocations(receiptId, [
				{ eventId, userId, amountOwed: FEE_ONE_CENT_OVER },
			]),
		).toThrow("Allocations exceed the receipt amount");
		expect(readReceipt(receiptId).status).toBe("pending");
	});

	it("refuses to apply the same receipt twice", () => {
		const receiptId = insertReceipt(SMALL_RECEIPT_CENTS);
		const { eventId, userId } = seedOneFee(SMALL_FEE);
		const allocation = { eventId, userId, amountOwed: SMALL_FEE };

		applyGmailReceiptAllocations(receiptId, [allocation]);

		expect(() => applyGmailReceiptAllocations(receiptId, [allocation])).toThrow(
			"Receipt is unavailable or has already been applied",
		);
	});
});
