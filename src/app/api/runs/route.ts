export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getUpcomingEvents, getPastEvents } from "@keg/partiful-api";
import { queries } from "@/lib/db";

const VBALL_RE = /vball|volley|🏐/i;
const KEVIN_PARTIFUL_USER_ID = "uFItaBptDMVmeXFHhw1Rhma8FOq1";

function isVballEvent(event: { title?: string; ownerIds?: string[] }) {
	return (
		VBALL_RE.test(event.title ?? "") &&
		(event.ownerIds ?? []).includes(KEVIN_PARTIFUL_USER_ID)
	);
}

interface PartifulEventRaw {
	id: string;
	title: string;
	startDate?: string | null;
	status?: string;
	ownerIds?: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isPartifulEventRaw(value: unknown): value is PartifulEventRaw {
	return (
		isRecord(value) &&
		typeof value.id === "string" &&
		typeof value.title === "string" &&
		(value.startDate === undefined ||
			value.startDate === null ||
			typeof value.startDate === "string") &&
		(value.status === undefined || typeof value.status === "string") &&
		(value.ownerIds === undefined || isStringArray(value.ownerIds))
	);
}

// The Partiful client returns `unknown`; pull `result.data[listKey]` out of the
// response and keep only entries that match the shape this route relies on.
function extractEvents(response: unknown, listKey: string): PartifulEventRaw[] {
	if (!isRecord(response) || !isRecord(response.result)) return [];
	const data = response.result.data;
	if (!isRecord(data)) return [];
	const events = data[listKey];
	if (!Array.isArray(events)) return [];
	return events.filter(isPartifulEventRaw);
}

interface EnrichedEvent extends PartifulEventRaw {
	displayTitle: string | null;
	syncedAt: string | null;
	goingCount: number;
	paidCount: number;
	totalCount: number;
	isHosting: boolean;
}

// Partiful event lists change rarely but cost a token refresh + two API calls
// per fetch. Cache them in-process: fresh for TTL, stale copy served if Partiful
// errors, concurrent callers share one in-flight request. `?refresh=1` bypasses.
const PARTIFUL_CACHE_TTL_MS = 5 * 60 * 1000;

type PartifulLists = {
	upcoming: Awaited<ReturnType<typeof getUpcomingEvents>>;
	past: Awaited<ReturnType<typeof getPastEvents>>;
};

const partifulCache: {
	value: PartifulLists | null;
	fetchedAt: number;
	inflight: Promise<PartifulLists> | null;
} = { value: null, fetchedAt: 0, inflight: null };

async function getPartifulLists(force: boolean): Promise<PartifulLists> {
	const fresh =
		partifulCache.value &&
		Date.now() - partifulCache.fetchedAt < PARTIFUL_CACHE_TTL_MS;
	if (!force && fresh) return partifulCache.value as PartifulLists;
	if (partifulCache.inflight) return partifulCache.inflight;

	partifulCache.inflight = Promise.all([getUpcomingEvents(), getPastEvents()])
		.then(([upcoming, past]) => {
			partifulCache.value = { upcoming, past };
			partifulCache.fetchedAt = Date.now();
			return partifulCache.value;
		})
		.catch((err) => {
			if (partifulCache.value) return partifulCache.value; // serve stale
			throw err;
		})
		.finally(() => {
			partifulCache.inflight = null;
		});
	return partifulCache.inflight;
}

export async function GET(request: Request) {
	const force = new URL(request.url).searchParams.get("refresh") === "1";
	const { upcoming, past } = await getPartifulLists(force);

	const manualRuns = (
		queries.getManualRuns.all() as {
			eventId: string;
			title: string;
			startDate: string | null;
		}[]
	).map((r) => ({
		id: r.eventId,
		title: r.title,
		startDate: r.startDate,
		status: "manual",
	}));

	const now = new Date().toISOString();
	const upcomingManual = manualRuns.filter(
		(r) => !r.startDate || r.startDate >= now,
	);
	const pastManual = manualRuns.filter((r) => r.startDate && r.startDate < now);

	// Build enrichment maps from local DB
	const runMetaRows = queries.getRunDisplayTitles.all() as {
		eventId: string;
		displayTitle: string | null;
		syncedAt: string | null;
		goingCount: number;
		isHosting: number | null;
	}[];
	const runMetaMap = new Map(runMetaRows.map((r) => [r.eventId, r]));

	const paymentSummaryRows = queries.getPaymentSummaries.all() as {
		eventId: string;
		paidCount: number;
		totalCount: number;
	}[];
	const paymentMap = new Map(paymentSummaryRows.map((s) => [s.eventId, s]));

	const upcomingVball = extractEvents(upcoming, "upcomingEvents").filter(
		isVballEvent,
	);
	const pastVball = extractEvents(past, "pastEvents").filter(isVballEvent);

	// Cancelled Partiful events (status CANCELED) are marked not-hosting so they stop
	// generating charges. One-way only: never flips a run back to hosting, since a run
	// can be not-hosting for reasons unrelated to cancellation.
	for (const event of [...upcomingVball, ...pastVball]) {
		const meta = runMetaMap.get(event.id);
		if (!/cancel/i.test(event.status ?? "") || !meta || meta.isHosting === 0) continue;
		queries.updateRunHosting.run({ eventId: event.id, isHosting: 0 });
		meta.isHosting = 0;
	}

	const enrich = (event: PartifulEventRaw): EnrichedEvent => {
		const meta = runMetaMap.get(event.id);
		const pay = paymentMap.get(event.id);
		return {
			...event,
			displayTitle: meta?.displayTitle ?? null,
			syncedAt: meta?.syncedAt ?? null,
			goingCount: meta?.goingCount ?? 0,
			paidCount: pay?.paidCount ?? 0,
			totalCount: pay?.totalCount ?? 0,
			isHosting: meta?.isHosting !== 0,
		};
	};

	return NextResponse.json({
		upcoming: [...upcomingVball.map(enrich), ...upcomingManual.map(enrich)],
		past: [...pastVball.map(enrich), ...pastManual.map(enrich)],
	});
}

export async function POST(request: Request): Promise<NextResponse> {
	const body = (await request.json()) as { title?: string; startDate?: string };
	const { title, startDate } = body;
	if (!title?.trim()) {
		return NextResponse.json({ error: "title is required" }, { status: 400 });
	}
	const eventId = `manual-${Date.now()}`;
	queries.insertManualRun.run({
		eventId,
		title: title.trim(),
		startDate: startDate ?? null,
	});
	return NextResponse.json({
		id: eventId,
		title: title.trim(),
		displayTitle: null,
		syncedAt: null,
		goingCount: 0,
		startDate: startDate ?? null,
		status: "manual",
		paidCount: 0,
		totalCount: 0,
		isHosting: true,
	});
}
