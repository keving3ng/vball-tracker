import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseInteracReceipt, type GmailMessage } from "@/lib/gmail";

const CENTS_PER_DOLLAR = 100;
const MAX_CENTS = 10_000_000;
const RECEIVED_AT_MS = Date.parse("2026-12-01T15:30:00Z");
const INTERAC_SENDER = "Interac <notify@payments.interac.ca>";
const INTERAC_SUBJECT = "INTERAC e-Transfer: Jane Doe sent you money";

function encodeBody(text: string): string {
	return Buffer.from(text, "utf8").toString("base64url");
}

function receiptMessage(overrides: {
	from?: string;
	subject?: string;
	bodyText: string;
}): GmailMessage {
	return {
		id: "msg-1",
		internalDate: String(RECEIVED_AT_MS),
		payload: {
			headers: [
				{ name: "From", value: overrides.from ?? INTERAC_SENDER },
				{ name: "Subject", value: overrides.subject ?? INTERAC_SUBJECT },
			],
			body: { data: encodeBody(overrides.bodyText) },
		},
	};
}

function formatDollars(cents: number): string {
	return (cents / CENTS_PER_DOLLAR).toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
}

describe("parseInteracReceipt", () => {
	it("parses sender, amount and date from an Interac receipt", () => {
		const parsed = parseInteracReceipt(
			receiptMessage({
				bodyText: "Jane Doe sent you $25.50 by Interac e-Transfer.",
			}),
		);
		expect(parsed).toMatchObject({
			gmailMessageId: "msg-1",
			senderName: "Jane Doe",
			amount: 25.5,
			transferDate: "2026-12-01",
		});
	});

	it("rejects mail that is not from interac.ca", () => {
		const message = receiptMessage({
			from: "Scammer <pay@evil.example>",
			bodyText: "From: Jane Doe $25.00",
		});
		expect(parseInteracReceipt(message)).toBeNull();
	});

	it("rejects a receipt with no amount", () => {
		expect(
			parseInteracReceipt(receiptMessage({ bodyText: "From: Jane Doe" })),
		).toBeNull();
	});

	it("keeps the dollar amount exact to the cent for any whole-cent total", () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: MAX_CENTS }), (cents) => {
				const message = receiptMessage({
					bodyText: `Jane Doe sent you $${formatDollars(cents)} by Interac e-Transfer.`,
				});
				const parsed = parseInteracReceipt(message);
				expect(parsed).not.toBeNull();
				expect(Math.round((parsed?.amount ?? 0) * CENTS_PER_DOLLAR)).toBe(
					cents,
				);
			}),
		);
	});
});
