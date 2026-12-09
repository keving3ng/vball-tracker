#!/usr/bin/env node
// Run-the-app proof: builds the app, starts it against a throwaway DATA_DIR with fake
// Partiful data (fixtures.json via fake-partiful.cjs), seeds runs/costs/payments through
// the real API routes, screenshots every page with headless Chromium, and records /readyz.
//
//   npm run proof                      # build + run, writes ./proof-output
//   npm run proof -- --no-build        # reuse an existing .next build
//   npm run proof -- --out <dir> --keep-data
//
// Chromium: uses $PROOF_CHROMIUM, else /usr/bin/chromium if present, else Playwright's own
// download (`npx playwright-core install chromium`). Exits non-zero if /readyz is not 200,
// a page fails to load, or a page throws.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const NEXT_BIN = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
const STARTUP_TIMEOUT_MS = 60_000
const POLL_MS = 500
const PAGE_TIMEOUT_MS = 30_000
const SETTLE_MS = 500
const VIEWPORT = { width: 1280, height: 900 }
const HTTP_OK = 200
const ERROR_BODY_CHARS = 200
const JSON_INDENT = 2
const ARGV_SKIP = 2 // node + script path

// Seed data: total court cost per run (split is derived from the GOING headcount on sync)
// and which players have paid for which run.
const RUN_COSTS = { 'proof-past-1': 140, 'proof-past-2': 100 }
const PAID = { 'proof-past-1': ['p-alex', 'p-bea', 'p-cam'], 'proof-past-2': ['p-alex'] }

const PAGES = [
	{ name: '01-dashboard', path: '/' },
	{ name: '02-run-detail-past', path: '/runs/proof-past-1' },
	{ name: '03-run-payments', path: '/runs/proof-past-1', clickButton: 'Payments' },
	{ name: '04-run-detail-upcoming', path: '/runs/proof-upcoming' },
	{ name: '05-run-detail-cancelled', path: '/runs/proof-cancelled' },
	{ name: '06-payments-reconcile', path: '/reconcile' },
	{ name: '07-players', path: '/players' },
	{ name: '08-player-detail', path: '/players/p-alex' },
	{ name: '09-calendar', path: '/calendar' },
	{ name: '10-audit-log', path: '/audit-log' },
]

function parseArgs(argv) {
	const args = { build: true, keepData: false, out: join(ROOT, 'proof-output') }
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]
		if (a === '--no-build') args.build = false
		else if (a === '--keep-data') args.keepData = true
		else if (a === '--out') args.out = resolve(argv[++i] ?? args.out)
		else throw new Error(`unknown argument ${a}`)
	}
	return args
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function freePort() {
	return new Promise((res, rej) => {
		const srv = createServer()
		srv.on('error', rej)
		srv.listen(0, '127.0.0.1', () => {
			const { port } = srv.address()
			srv.close(() => res(port))
		})
	})
}

// Only pass what the app needs: never leak real Partiful/Gmail credentials into the proof run.
function serverEnv(dataDir, port) {
	const keep = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'TZ', 'CI']
	const env = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
	return {
		...env,
		NODE_ENV: 'production',
		NEXT_TELEMETRY_DISABLED: '1',
		PORT: String(port),
		DATA_DIR: dataDir,
		PARTIFUL_REFRESH_TOKEN: 'proof-fake-refresh-token',
		FIREBASE_API_KEY: 'proof-fake-api-key',
		PARTIFUL_FIXTURES: join(HERE, 'fixtures.json'),
		NODE_OPTIONS: `--require ${join(HERE, 'fake-partiful.cjs')}`,
	}
}

async function waitForServer(base, server) {
	const deadline = Date.now() + STARTUP_TIMEOUT_MS
	while (Date.now() < deadline) {
		if (server.exitCode !== null) throw new Error(`server exited early (code ${server.exitCode})`)
		const ok = await fetch(`${base}/`).then((r) => r.ok, () => false)
		if (ok) return
		await sleep(POLL_MS)
	}
	throw new Error(`server not ready after ${STARTUP_TIMEOUT_MS} ms`)
}

async function api(base, path, method = 'GET', body) {
	const res = await fetch(`${base}${path}`, {
		method,
		headers: body ? { 'content-type': 'application/json' } : undefined,
		body: body ? JSON.stringify(body) : undefined,
	})
	if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${(await res.text()).slice(0, ERROR_BODY_CHARS)}`)
	return res.json()
}

// Mirrors what the UI does: list runs from Partiful, store each, sync guests, set costs, record payments.
async function seed(base) {
	const runs = await api(base, '/api/runs?refresh=1')
	const events = [...runs.upcoming, ...runs.past]
	for (const e of events) {
		await api(base, `/api/runs/${e.id}`, 'PATCH', { title: e.title, startDate: e.startDate })
		await api(base, `/api/runs/${e.id}/sync`, 'POST')
	}
	for (const [eventId, totalCost] of Object.entries(RUN_COSTS)) {
		// Like the UI's cost editor, send the synced split too (PATCH alone resets it to the default).
		const { splitCount } = await api(base, `/api/runs/${eventId}`)
		await api(base, `/api/runs/${eventId}`, 'PATCH', { totalCost, splitCount })
		const run = await api(base, `/api/runs/${eventId}`)
		const payers = run.guests.filter((g) => (PAID[eventId] ?? []).includes(g.userId))
		for (const g of payers) {
			const amount = g.payment.amount ?? run.costPerHead
			await api(base, `/api/runs/${eventId}/payments`, 'POST', { userId: g.userId, amount, amountPaid: amount, method: 'etransfer' })
		}
	}
	// Re-list so the CANCELED event is auto-marked not-hosting now that it exists in SQLite.
	await api(base, '/api/runs?refresh=1')
	return events.map((e) => ({ id: e.id, title: e.title, status: e.status }))
}

function chromiumPath() {
	if (process.env.PROOF_CHROMIUM) return process.env.PROOF_CHROMIUM
	return existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined
}

async function screenshotPage(context, base, out, { name, path, clickButton }) {
	const page = await context.newPage()
	const errors = []
	page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
	page.on('console', (msg) => msg.type() === 'error' && errors.push(`console: ${msg.text()}`))
	const res = await page.goto(`${base}${path}`, { waitUntil: 'networkidle', timeout: PAGE_TIMEOUT_MS })
	if (clickButton) await page.getByRole('button', { name: clickButton, exact: true }).click()
	await sleep(SETTLE_MS)
	const file = join(out, `${name}.png`)
	await page.screenshot({ path: file, fullPage: true })
	await page.close()
	return { name, path, status: res?.status() ?? null, screenshot: `${name}.png`, errors }
}

async function screenshots(base, out) {
	const browser = await chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox'] })
	try {
		const context = await browser.newContext({ viewport: VIEWPORT })
		const results = []
		for (const p of PAGES) results.push(await screenshotPage(context, base, out, p))
		return results
	} finally {
		await browser.close()
	}
}

function writeReport(out, report) {
	writeFileSync(join(out, 'readyz.json'), `${JSON.stringify(report.readyz, null, JSON_INDENT)}\n`)
	writeFileSync(join(out, 'summary.json'), `${JSON.stringify(report, null, JSON_INDENT)}\n`)
	const rows = report.pages.map(
		(p) => `| ${p.path} | ${p.status} | ${p.errors.length} | ![${p.name}](${p.screenshot}) |`,
	)
	const md = [
		'# Run-the-app proof',
		'',
		`Commit: ${report.commit} · ${report.startedAt}`,
		'',
		`**/readyz** → HTTP ${report.readyz.status} \`${JSON.stringify(report.readyz.body)}\``,
		'',
		`Runs seeded from fake Partiful: ${report.runs.map((r) => r.id).join(', ')}`,
		'',
		'| Page | HTTP | Errors | Screenshot |',
		'| --- | --- | --- | --- |',
		...rows,
		'',
	]
	writeFileSync(join(out, 'summary.md'), md.join('\n'))
}

function stopServer(server) {
	if (server.exitCode !== null) return Promise.resolve()
	return new Promise((res) => {
		server.once('exit', () => res())
		server.kill('SIGTERM')
	})
}

async function main() {
	const args = parseArgs(process.argv.slice(ARGV_SKIP))
	if (args.build) {
		const build = spawnSync(process.execPath, [NEXT_BIN, 'build'], { cwd: ROOT, stdio: 'inherit' })
		if (build.status !== 0) throw new Error('next build failed')
	}
	rmSync(args.out, { recursive: true, force: true })
	mkdirSync(args.out, { recursive: true })
	const dataDir = mkdtempSync(join(tmpdir(), 'vball-proof-'))
	const port = await freePort()
	const base = `http://127.0.0.1:${port}`
	const server = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(port), '-H', '127.0.0.1'], {
		cwd: ROOT,
		env: serverEnv(dataDir, port),
		stdio: ['ignore', 'inherit', 'inherit'],
	})
	try {
		await waitForServer(base, server)
		const runs = await seed(base)
		const pages = await screenshots(base, args.out)
		const ready = await fetch(`${base}/readyz`)
		const readyz = { status: ready.status, body: await ready.json() }
		const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim()
		const report = { commit, startedAt: new Date().toISOString(), readyz, runs, pages }
		writeReport(args.out, report)
		console.log(`proof: /readyz HTTP ${readyz.status} ${JSON.stringify(readyz.body)}`)
		for (const p of pages) console.log(`proof: ${p.path} -> ${p.status}, ${p.errors.length} errors, ${p.screenshot}`)
		console.log(`proof: wrote ${args.out}`)
		const bad = pages.filter((p) => p.status !== HTTP_OK || p.errors.some((e) => e.startsWith('pageerror')))
		if (readyz.status !== HTTP_OK || bad.length) process.exitCode = 1
	} finally {
		await stopServer(server)
		if (args.keepData) console.log(`proof: kept DATA_DIR ${dataDir}`)
		else rmSync(dataDir, { recursive: true, force: true })
	}
}

main().catch((err) => {
	console.error(`proof: ${err.stack ?? err}`)
	process.exit(1)
})
