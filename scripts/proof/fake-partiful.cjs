// Preloaded into the Next.js server by scripts/proof/run-proof.mjs (NODE_OPTIONS=--require).
// Replaces global fetch for the three hosts @keg/partiful-api talks to (Firebase token
// refresh, api.partiful.com, Firestore) with answers built from PARTIFUL_FIXTURES.
// Every other request goes to the real fetch. Never loaded in production.
const fs = require('fs')

const KEVIN_PARTIFUL_USER_ID = 'uFItaBptDMVmeXFHhw1Rhma8FOq1'
const MS_PER_S = 1000
const S_PER_DAY = 86_400
const DAY_MS = S_PER_DAY * MS_PER_S
const TOKEN_TTL_S = 3600
const HTTP_NOT_FOUND = 404
const FIRESTORE_DOCS = '/v1/projects/getpartiful/databases/(default)/documents'

const fixturePath = process.env.PARTIFUL_FIXTURES
if (!fixturePath) throw new Error('fake-partiful: PARTIFUL_FIXTURES is not set')
const fixtures = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
const realFetch = globalThis.fetch

const json = (body, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const fakeIdToken = () =>
	[
		b64url({ alg: 'none', typ: 'JWT' }),
		b64url({ user_id: KEVIN_PARTIFUL_USER_ID, exp: Math.floor(Date.now() / MS_PER_S) + TOKEN_TTL_S }),
		'proof',
	].join('.')

const toEvent = (e) => ({
	id: e.id,
	title: e.title,
	status: e.status,
	startDate: new Date(Date.now() + e.dayOffset * DAY_MS).toISOString(),
	ownerIds: [e.owner === 'kevin' ? KEVIN_PARTIFUL_USER_ID : 'someone-else-user-id'],
})
const events = (upcoming) =>
	fixtures.events.filter((e) => (e.dayOffset >= 0) === upcoming).map(toEvent)

const guestDocs = (eventId) =>
	(fixtures.guests[eventId] ?? []).map((g) => ({
		document: {
			name: `projects/getpartiful/databases/(default)/documents/events/${eventId}/guests/${g.user}`,
			fields: {
				user: { stringValue: g.user },
				name: { stringValue: fixtures.players[g.user] ?? g.user },
				status: { stringValue: g.status },
				count: { integerValue: String(g.count ?? 1) },
			},
		},
	}))

const partifulRoutes = {
	'/getMyUpcomingEventsForHomePage': () => json({ result: { data: { upcomingEvents: events(true) } } }),
	'/getMyPastEventsForHomePage': () => json({ result: { data: { pastEvents: events(false) } } }),
}

function fakeResponse(url) {
	if (url.hostname === 'securetoken.googleapis.com') return json({ id_token: fakeIdToken() })
	if (url.hostname === 'api.partiful.com') {
		const route = partifulRoutes[url.pathname]
		return route ? route() : json({ error: `fixture has no ${url.pathname}` }, HTTP_NOT_FOUND)
	}
	if (url.hostname !== 'firestore.googleapis.com') return null
	const path = decodeURIComponent(url.pathname)
	const match = path.startsWith(FIRESTORE_DOCS) && /\/events\/([^/]+):runQuery$/.exec(path)
	return match ? json(guestDocs(match[1])) : json({ error: `fixture has no ${path}` }, HTTP_NOT_FOUND)
}

globalThis.fetch = async function fakePartifulFetch(input, init) {
	const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
	const fake = URL.canParse(href) ? fakeResponse(new URL(href)) : null
	return fake ?? realFetch(input, init)
}
