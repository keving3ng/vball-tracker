import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const DATA_DIR = process.env.DATA_DIR ?? ".";

// `next build` loads every route module in parallel workers to collect page data. If they all
// open the same file and switch it to WAL at once, the build dies with SQLITE_BUSY, so the
// build gets a throwaway in-memory DB instead (no route handler actually runs at build time).
const isNextBuild = process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD;
if (!isNextBuild) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(isNextBuild ? ":memory:" : path.join(DATA_DIR, "vball.db"));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    userId      TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    updatedAt   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS runs (
    eventId     TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    startDate   TEXT,
    capacity    INTEGER,
    costPerHead REAL,
    syncedAt    TEXT
  );

  CREATE TABLE IF NOT EXISTS attendance (
    eventId    TEXT NOT NULL REFERENCES runs(eventId),
    userId     TEXT NOT NULL REFERENCES players(userId),
    rsvpStatus TEXT NOT NULL DEFAULT 'GOING',
    PRIMARY KEY (eventId, userId)
  );

  CREATE TABLE IF NOT EXISTS payments (
    eventId  TEXT NOT NULL REFERENCES runs(eventId),
    userId   TEXT NOT NULL REFERENCES players(userId),
    amount   REAL NOT NULL DEFAULT 0,
    paid     INTEGER NOT NULL DEFAULT 0,
    method   TEXT,
    note     TEXT,
    PRIMARY KEY (eventId, userId)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_audit_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    eventId   TEXT NOT NULL,
    userId    TEXT NOT NULL,
    action    TEXT NOT NULL,
    amount    REAL,
    amountPaid REAL,
    changedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS gmail_connection (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    email TEXT NOT NULL,
    encryptedRefreshToken TEXT NOT NULL,
    connectedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS gmail_oauth_states (
    state TEXT PRIMARY KEY,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS gmail_sender_mappings (
    senderName TEXT PRIMARY KEY,
    userId TEXT NOT NULL REFERENCES players(userId),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS gmail_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gmailMessageId TEXT NOT NULL UNIQUE,
    senderName TEXT NOT NULL,
    amount REAL NOT NULL,
    transferDate TEXT NOT NULL,
    receivedAt TEXT NOT NULL,
    subject TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    unallocatedAmount REAL NOT NULL,
    importedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS gmail_receipt_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receiptId INTEGER NOT NULL REFERENCES gmail_receipts(id),
    eventId TEXT NOT NULL,
    userId TEXT NOT NULL,
    amount REAL NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(receiptId, eventId, userId)
  );
`);

// Additive schema migrations — safe to run on every startup
for (const sql of [
	`ALTER TABLE runs ADD COLUMN totalCost REAL`,
	`ALTER TABLE runs ADD COLUMN splitCount INTEGER DEFAULT 12`,
	`ALTER TABLE runs ADD COLUMN notes TEXT`,
	`ALTER TABLE players ADD COLUMN displayName TEXT`,
	`ALTER TABLE players ADD COLUMN notes TEXT`,
	`ALTER TABLE payments ADD COLUMN amountPaid REAL`,
	`ALTER TABLE runs ADD COLUMN hostUserId TEXT`,
	`ALTER TABLE attendance ADD COLUMN plus_one_of TEXT`,
	`ALTER TABLE players ADD COLUMN is_anon_plus_one INTEGER DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN displayTitle TEXT`,
	`ALTER TABLE runs ADD COLUMN isHosting INTEGER DEFAULT 1`,
	`CREATE INDEX IF NOT EXISTS idx_attendance_userId ON attendance(userId)`,
	`CREATE INDEX IF NOT EXISTS idx_payments_userId ON payments(userId)`,
	`CREATE INDEX IF NOT EXISTS idx_payments_eventId ON payments(eventId)`,
	`CREATE INDEX IF NOT EXISTS idx_runs_startDate ON runs(startDate)`,
	`CREATE INDEX IF NOT EXISTS idx_audit_log_changedAt ON payment_audit_log(changedAt)`,
	`CREATE INDEX IF NOT EXISTS idx_audit_log_eventId ON payment_audit_log(eventId)`,
	`CREATE INDEX IF NOT EXISTS idx_gmail_receipts_status ON gmail_receipts(status)`,
	`CREATE INDEX IF NOT EXISTS idx_gmail_allocations_receipt ON gmail_receipt_allocations(receiptId)`,
]) {
	try {
		db.exec(sql);
	} catch (e) {
		if (!(e instanceof Error) || !e.message.includes("duplicate column name"))
			throw e;
	}
}

export const DEFAULT_SPLIT_COUNT = 12;

export const hasHappened = (startDate: string | null | undefined) =>
	startDate != null && startDate <= new Date().toISOString();

export type PaymentAuditAction = "marked_paid" | "marked_unpaid";

export interface PaymentAuditLogRow {
	id: number;
	eventId: string;
	userId: string;
	action: PaymentAuditAction;
	amount: number | null;
	amountPaid: number | null;
	changedAt: string;
	playerName: string;
}

export interface GlobalPaymentAuditLogRow extends PaymentAuditLogRow {
	eventTitle: string;
}

export interface RunRow {
	eventId: string;
	title: string;
	startDate: string | null;
	capacity: number | null;
	costPerHead: number | null;
	syncedAt: string | null;
	totalCost: number | null;
	splitCount: number | null;
	notes: string | null;
	hostUserId: string | null;
	displayTitle: string | null;
	isHosting: number | null;
}

export interface LastRunCostRow {
	totalCost: number | null;
	splitCount: number | null;
}

export interface LastRunHostRow {
	hostUserId: string | null;
}

export interface SettingRow {
	value: string;
}

/** One row per guest of a run; guest columns are null when the run has no attendance. */
export interface RunGuestRow extends RunRow {
	userId: string | null;
	rsvpStatus: string | null;
	plus_one_of: string | null;
	name: string | null;
	displayName: string | null;
	is_anon_plus_one: number | null;
	amount: number | null;
	amountPaid: number | null;
	method: string | null;
	note: string | null;
}

/** One row per attended run of a player; run columns are null when the player has none. */
export interface PlayerProfileRow {
	userId: string;
	name: string;
	displayName: string | null;
	notes: string | null;
	eventId: string | null;
	title: string | null;
	displayTitle: string | null;
	startDate: string | null;
	totalCost: number | null;
	splitCount: number | null;
	amount: number | null;
	amountPaid: number | null;
	method: string | null;
	note: string | null;
}

export const queries = {
	upsertPlayer: db.prepare(`
    INSERT INTO players (userId, name, updatedAt)
    VALUES (@userId, @name, datetime('now'))
    ON CONFLICT(userId) DO UPDATE SET name=excluded.name, updatedAt=excluded.updatedAt
  `),

	upsertRun: db.prepare(`
    INSERT INTO runs (eventId, title, startDate, syncedAt)
    VALUES (@eventId, @title, @startDate, datetime('now'))
    ON CONFLICT(eventId) DO UPDATE SET
      title=excluded.title, startDate=excluded.startDate, syncedAt=excluded.syncedAt
  `),

	insertManualRun: db.prepare(`
    INSERT INTO runs (eventId, title, startDate) VALUES (@eventId, @title, @startDate)
  `),

	getManualRuns: db.prepare(`
    SELECT eventId, title, startDate FROM runs WHERE eventId LIKE 'manual-%' ORDER BY startDate DESC
  `),

	getRunBasic: db.prepare<[string], RunRow>(`SELECT * FROM runs WHERE eventId = ?`),

	updateRunCost: db.prepare(`
    UPDATE runs SET totalCost=@totalCost, splitCount=@splitCount WHERE eventId=@eventId
  `),

	updateRunNotes: db.prepare(`
    UPDATE runs SET notes=@notes WHERE eventId=@eventId
  `),

	getLastRunCost: db.prepare<[], LastRunCostRow>(`
    SELECT totalCost, splitCount FROM runs
    WHERE totalCost IS NOT NULL ORDER BY startDate DESC LIMIT 1
  `),

	upsertAttendance: db.prepare(`
    INSERT INTO attendance (eventId, userId, rsvpStatus)
    VALUES (@eventId, @userId, @rsvpStatus)
    ON CONFLICT(eventId, userId) DO UPDATE SET rsvpStatus=excluded.rsvpStatus
  `),

	upsertPayment: db.prepare(`
    INSERT INTO payments (eventId, userId, amount, amountPaid, paid, method, note)
    VALUES (@eventId, @userId, @amount, @amountPaid, @paid, @method, @note)
    ON CONFLICT(eventId, userId) DO UPDATE SET
      amount=excluded.amount, amountPaid=excluded.amountPaid, paid=excluded.paid,
      method=excluded.method, note=excluded.note
  `),

	upsertPaymentOwed: db.prepare(`
    INSERT INTO payments (eventId, userId, amount, paid)
    VALUES (@eventId, @userId, @amount, 0)
    ON CONFLICT(eventId, userId) DO UPDATE SET amount=excluded.amount
  `),

	deleteUnpaidPayment: db.prepare(`
    DELETE FROM payments WHERE eventId = ? AND userId = ? AND amountPaid IS NULL
  `),

	updateRunHost: db.prepare(`
    UPDATE runs SET hostUserId = @hostUserId WHERE eventId = @eventId
  `),

	updateRunHosting: db.prepare(`
    UPDATE runs SET isHosting = @isHosting WHERE eventId = @eventId
  `),

	updateRunDisplayTitle: db.prepare(`
    UPDATE runs SET displayTitle = @displayTitle WHERE eventId = @eventId
  `),

	getRunDisplayTitles: db.prepare(`
    SELECT r.eventId, r.displayTitle, r.syncedAt, r.isHosting,
      COUNT(CASE WHEN a.rsvpStatus = 'GOING' THEN 1 END) as goingCount
    FROM runs r
    LEFT JOIN attendance a ON a.eventId = r.eventId
    GROUP BY r.eventId
  `),

	getPaymentSummaries: db.prepare(`
    SELECT
      eventId,
      COUNT(CASE WHEN amountPaid IS NOT NULL THEN 1 END) as paidCount,
      COUNT(*) as totalCount
    FROM payments
    GROUP BY eventId
  `),

	getLastRunHost: db.prepare<[], LastRunHostRow>(`
    SELECT hostUserId FROM runs WHERE hostUserId IS NOT NULL ORDER BY startDate DESC LIMIT 1
  `),

	markHostPaid: db.prepare(`
    UPDATE payments SET amount = @amount, amountPaid = @amountPaid, paid = 1
    WHERE eventId = @eventId AND userId = @userId
  `),

	clearHostPayment: db.prepare(`
    UPDATE payments SET amountPaid = NULL, paid = 0
    WHERE eventId = ? AND userId = ? AND amountPaid IS NOT NULL AND amountPaid = amount
  `),

	getGoingAttendance: db.prepare(`
    SELECT userId FROM attendance WHERE eventId = ? AND rsvpStatus = 'GOING'
  `),

	getSetting: db.prepare<[string], SettingRow>(`SELECT value FROM settings WHERE key = ?`),
	upsertSetting: db.prepare(`
    INSERT INTO settings (key, value) VALUES (@key, @value)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value
  `),

	getEarliestRunDate: db.prepare(`
    SELECT MIN(startDate) AS startDate FROM runs WHERE startDate IS NOT NULL
  `),
	getGmailConnection: db.prepare(`SELECT * FROM gmail_connection WHERE id = 1`),
	upsertGmailConnection: db.prepare(`
    INSERT INTO gmail_connection (id, email, encryptedRefreshToken, connectedAt)
    VALUES (1, @email, @encryptedRefreshToken, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET email=excluded.email,
      encryptedRefreshToken=excluded.encryptedRefreshToken, connectedAt=datetime('now')
  `),
	deleteGmailConnection: db.prepare(`DELETE FROM gmail_connection WHERE id = 1`),
	insertGmailOauthState: db.prepare(`INSERT INTO gmail_oauth_states (state) VALUES (?)`),
	consumeGmailOauthState: db.prepare(`DELETE FROM gmail_oauth_states WHERE state = ?`),
	deleteExpiredGmailOauthStates: db.prepare(`
    DELETE FROM gmail_oauth_states WHERE createdAt < datetime('now', '-15 minutes')
  `),
	upsertGmailSenderMapping: db.prepare(`
    INSERT INTO gmail_sender_mappings (senderName, userId, updatedAt)
    VALUES (@senderName, @userId, datetime('now'))
    ON CONFLICT(senderName) DO UPDATE SET userId=excluded.userId, updatedAt=datetime('now')
  `),
	getGmailReceipts: db.prepare(`
    SELECT r.*, m.userId AS mappedUserId, COALESCE(p.displayName, p.name) AS mappedPlayerName
    FROM gmail_receipts r
    LEFT JOIN gmail_sender_mappings m ON m.senderName = r.senderName
    LEFT JOIN players p ON p.userId = m.userId
    ORDER BY r.transferDate DESC, r.id DESC
  `),
	getGmailReceipt: db.prepare(`SELECT * FROM gmail_receipts WHERE id = ?`),
	insertGmailReceipt: db.prepare(`
    INSERT OR IGNORE INTO gmail_receipts
      (gmailMessageId, senderName, amount, transferDate, receivedAt, subject, unallocatedAmount)
    VALUES (@gmailMessageId, @senderName, @amount, @transferDate, @receivedAt, @subject, @amount)
  `),
	insertGmailReceiptAllocation: db.prepare(`
    INSERT INTO gmail_receipt_allocations (receiptId, eventId, userId, amount)
    VALUES (@receiptId, @eventId, @userId, @amount)
  `),
	getGmailReceiptAllocatedTotal: db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM gmail_receipt_allocations WHERE receiptId = ?
  `),
	updateGmailReceiptAllocationState: db.prepare(`
    UPDATE gmail_receipts SET unallocatedAmount=@unallocatedAmount, status=@status WHERE id=@id
  `),
	getOutstandingPayment: db.prepare(`
    SELECT COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) AS amountOwed
    FROM attendance a JOIN runs r ON r.eventId = a.eventId
    LEFT JOIN payments pay ON pay.eventId = a.eventId AND pay.userId = a.userId
    WHERE a.eventId = ? AND a.userId = ? AND a.rsvpStatus = 'GOING' AND pay.amountPaid IS NULL
      AND (r.isHosting IS NULL OR r.isHosting = 1)
  `),

	getRunWithGuests: db.prepare<[string], RunGuestRow>(`
    SELECT
      r.*,
      a.userId, a.rsvpStatus, a.plus_one_of,
      p.name, p.displayName, p.is_anon_plus_one,
      pay.amount, pay.amountPaid, pay.method, pay.note
    FROM runs r
    LEFT JOIN attendance a ON a.eventId = r.eventId
    LEFT JOIN players p ON p.userId = a.userId
    LEFT JOIN payments pay ON pay.eventId = r.eventId AND pay.userId = a.userId
    WHERE r.eventId = ?
    ORDER BY a.rsvpStatus, COALESCE(p.displayName, p.name)
  `),

	getPlayerStats: db.prepare(`
    SELECT
      p.userId,
      p.name,
      p.displayName,
      COUNT(DISTINCT a.eventId) as totalRuns,
      COALESCE(SUM(CASE WHEN pay.amountPaid IS NOT NULL THEN 1 ELSE 0 END), 0) as paidRuns,
      COALESCE(SUM(CASE WHEN pay.amountPaid IS NULL AND COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) > 0 THEN 1 ELSE 0 END), 0) as owingRuns,
      COALESCE(SUM(
        CASE WHEN r.startDate IS NULL OR r.startDate <= datetime('now') THEN
          COALESCE(pay.amountPaid, 0) -
          COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END)
        ELSE 0 END
      ), 0) as balance,
      MAX(CASE WHEN r.startDate IS NOT NULL AND r.startDate <= datetime('now') THEN r.startDate END) as lastAttendedDate
    FROM players p
    LEFT JOIN attendance a ON a.userId = p.userId AND a.rsvpStatus = 'GOING'
    LEFT JOIN runs r ON r.eventId = a.eventId
    LEFT JOIN payments pay ON pay.userId = p.userId AND pay.eventId = a.eventId
    WHERE (p.is_anon_plus_one IS NULL OR p.is_anon_plus_one = 0)
      AND (r.eventId IS NULL OR r.isHosting IS NULL OR r.isHosting = 1)
    GROUP BY p.userId
    ORDER BY totalRuns DESC
  `),

	getPlayerProfile: db.prepare<[string], PlayerProfileRow>(`
    SELECT
      p.userId, p.name, p.displayName, p.notes,
      r.eventId, r.title, r.displayTitle, r.startDate, r.totalCost, r.splitCount,
      pay.amount, pay.amountPaid, pay.method, pay.note
    FROM players p
    LEFT JOIN attendance a ON a.userId = p.userId AND a.rsvpStatus = 'GOING'
    LEFT JOIN runs r ON r.eventId = a.eventId
    LEFT JOIN payments pay ON pay.userId = p.userId AND pay.eventId = a.eventId
    WHERE p.userId = ?
      AND (r.eventId IS NULL OR r.isHosting IS NULL OR r.isHosting = 1)
    ORDER BY r.startDate DESC
  `),

	getPlayerAttendanceHistory: db.prepare(`
    SELECT r.eventId, r.startDate,
      CASE WHEN a.userId IS NOT NULL THEN 1 ELSE 0 END as attended
    FROM runs r
    LEFT JOIN attendance a
      ON a.eventId = r.eventId AND a.userId = ? AND a.rsvpStatus = 'GOING'
    WHERE r.startDate IS NOT NULL
      AND (r.isHosting IS NULL OR r.isHosting = 1)
    ORDER BY r.startDate DESC
  `),

	updatePlayerProfile: db.prepare(`
    UPDATE players SET displayName=@displayName, notes=@notes, updatedAt=datetime('now')
    WHERE userId=@userId
  `),


	getPlayerBasic: db.prepare(
		`SELECT userId, name, displayName FROM players WHERE userId = ?`,
	),

	// Merge helpers — used by mergePlayerIntoTarget transaction below
	getAttendanceEventIds: db.prepare(
		`SELECT eventId FROM attendance WHERE userId = ?`,
	),
	getPaymentEventIds: db.prepare(
		`SELECT eventId FROM payments WHERE userId = ?`,
	),
	checkAttendance: db.prepare(
		`SELECT 1 FROM attendance WHERE eventId = ? AND userId = ?`,
	),
	checkPayment: db.prepare(
		`SELECT 1 FROM payments WHERE eventId = ? AND userId = ?`,
	),
	updateAttendanceUser: db.prepare(
		`UPDATE attendance SET userId = ? WHERE userId = ? AND eventId = ?`,
	),
	deleteAttendanceRow: db.prepare(
		`DELETE FROM attendance WHERE userId = ? AND eventId = ?`,
	),
	updatePaymentUser: db.prepare(
		`UPDATE payments SET userId = ? WHERE userId = ? AND eventId = ?`,
	),
	deletePaymentRow: db.prepare(
		`DELETE FROM payments WHERE userId = ? AND eventId = ?`,
	),
	updateRunHostUser: db.prepare(
		`UPDATE runs SET hostUserId = ? WHERE hostUserId = ?`,
	),
	deletePlayer: db.prepare(`DELETE FROM players WHERE userId = ?`),

	// Plus-one helpers
	countPlusOnesForHost: db.prepare(
		`SELECT COUNT(*) as count FROM attendance WHERE plus_one_of = ? AND eventId = ?`,
	),

	getGoingCount: db.prepare(
		`SELECT COUNT(*) as count FROM attendance WHERE eventId = ? AND rsvpStatus = 'GOING'`,
	),

	updateSplitCount: db.prepare(
		`UPDATE runs SET splitCount = ? WHERE eventId = ?`,
	),

	deleteAnonPlusOnePlayer: db.prepare(
		`DELETE FROM players WHERE userId = ? AND is_anon_plus_one = 1`,
	),

	upsertAnonPlusOnePlayer: db.prepare(`
    INSERT INTO players (userId, name, is_anon_plus_one, updatedAt)
    VALUES (@userId, '+1', 1, datetime('now'))
    ON CONFLICT(userId) DO UPDATE SET updatedAt=datetime('now')
  `),

	upsertAttendancePlusOne: db.prepare(`
    INSERT INTO attendance (eventId, userId, rsvpStatus, plus_one_of)
    VALUES (@eventId, @userId, @rsvpStatus, @plusOneOf)
    ON CONFLICT(eventId, userId) DO UPDATE SET rsvpStatus=excluded.rsvpStatus, plus_one_of=excluded.plus_one_of
  `),




	getPlusOnesForHost: db.prepare(
		`SELECT userId FROM attendance WHERE plus_one_of = ? AND eventId = ?`,
	),

	// All non-anon players' unpaid past run fees (for reconcile)
	getUnpaidRunsForReconcile: db.prepare(`
    SELECT
      p.userId, p.name, p.displayName,
      r.eventId, r.title, r.startDate,
      COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) AS amountOwed
    FROM players p
    JOIN attendance a ON a.userId = p.userId AND a.rsvpStatus = 'GOING'
    JOIN runs r ON r.eventId = a.eventId
    LEFT JOIN payments pay ON pay.eventId = r.eventId AND pay.userId = p.userId
    WHERE
      (p.is_anon_plus_one IS NULL OR p.is_anon_plus_one = 0)
      AND r.startDate IS NOT NULL AND r.startDate <= datetime('now')
      AND (r.isHosting IS NULL OR r.isHosting = 1)
      AND pay.amountPaid IS NULL
      AND COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) > 0
    ORDER BY p.userId, r.startDate DESC
  `),

	// Unpaid +1 fees grouped by the host player (for reconcile)
	getUnpaidPlusOnesForReconcile: db.prepare(`
    SELECT
      a_host.userId AS hostUserId,
      a_p1.userId AS plusOneUserId,
      r.eventId, r.title, r.startDate,
      COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) AS amountOwed
    FROM attendance a_host
    JOIN attendance a_p1 ON a_p1.plus_one_of = a_host.userId AND a_p1.eventId = a_host.eventId
    JOIN runs r ON r.eventId = a_host.eventId
    LEFT JOIN payments pay ON pay.eventId = a_p1.eventId AND pay.userId = a_p1.userId
    WHERE
      a_host.rsvpStatus = 'GOING' AND a_p1.rsvpStatus = 'GOING'
      AND r.startDate IS NOT NULL AND r.startDate <= datetime('now')
      AND (r.isHosting IS NULL OR r.isHosting = 1)
      AND pay.amountPaid IS NULL
      AND COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) > 0
    ORDER BY a_host.userId, r.startDate DESC
  `),

	// All +1s brought by a player, with their payment status (for player profile)
	getPlusOnesForPlayer: db.prepare(`
    SELECT
      a.eventId,
      a.userId AS plusOneUserId,
      COALESCE(pay.amount, CASE WHEN r.totalCost IS NOT NULL THEN r.totalCost / COALESCE(r.splitCount, 12) ELSE 0 END) AS amountOwed,
      pay.amountPaid
    FROM attendance a
    JOIN runs r ON r.eventId = a.eventId
    LEFT JOIN payments pay ON pay.eventId = a.eventId AND pay.userId = a.userId
    WHERE a.plus_one_of = ?
      AND (r.isHosting IS NULL OR r.isHosting = 1)
    ORDER BY r.startDate DESC
  `),

	clearAllPaymentsForRun: db.prepare(
		`UPDATE payments SET amountPaid = NULL, paid = 0 WHERE eventId = ?`,
	),


	// All players' balances across every run except the given one (excludes non-hosted runs).
	// Used to detect credit that can auto-cover a new run.
	getPlayerBalancesExcludingRun: db.prepare(`
    SELECT pay.userId, COALESCE(SUM(COALESCE(pay.amountPaid, 0) - COALESCE(pay.amount, 0)), 0) AS balance
    FROM payments pay
    JOIN runs r ON r.eventId = pay.eventId
    WHERE pay.eventId != ?
      AND (r.isHosting IS NULL OR r.isHosting = 1)
    GROUP BY pay.userId
  `),

	insertPaymentAuditLog: db.prepare(`
    INSERT INTO payment_audit_log (eventId, userId, action, amount, amountPaid)
    VALUES (@eventId, @userId, @action, @amount, @amountPaid)
  `),

	getPaymentAuditLog: db.prepare(`
    SELECT l.id, l.eventId, l.userId, l.action, l.amount, l.amountPaid, l.changedAt,
           COALESCE(p.displayName, p.name) AS playerName
    FROM payment_audit_log l
    LEFT JOIN players p ON p.userId = l.userId
    WHERE l.eventId = ?
    ORDER BY l.changedAt DESC
    LIMIT 100
  `),

	getGlobalPaymentAuditLog: db.prepare(`
    SELECT
      l.id, l.eventId, l.userId, l.action, l.amount, l.amountPaid, l.changedAt,
      COALESCE(p.displayName, p.name) AS playerName,
      COALESCE(r.displayTitle, r.title) AS eventTitle
    FROM payment_audit_log l
    LEFT JOIN players p ON p.userId = l.userId
    LEFT JOIN runs r ON r.eventId = l.eventId
    ORDER BY l.changedAt DESC
    LIMIT 500
  `),
};

// Merges sourceId (manual player) into targetId (Partiful player).
// Attendance and payment records move to target; conflicts favour target.
export const mergePlayerIntoTarget = db.transaction(
	(sourceId: string, targetId: string) => {
		const attendance = queries.getAttendanceEventIds.all(sourceId) as {
			eventId: string;
		}[];
		for (const { eventId } of attendance) {
			if (queries.checkAttendance.get(eventId, targetId)) {
				queries.deleteAttendanceRow.run(sourceId, eventId);
			} else {
				queries.updateAttendanceUser.run(targetId, sourceId, eventId);
			}
		}

		const payments = queries.getPaymentEventIds.all(sourceId) as {
			eventId: string;
		}[];
		for (const { eventId } of payments) {
			if (queries.checkPayment.get(eventId, targetId)) {
				queries.deletePaymentRow.run(sourceId, eventId);
			} else {
				queries.updatePaymentUser.run(targetId, sourceId, eventId);
			}
		}

		queries.updateRunHostUser.run(targetId, sourceId);
		queries.deletePlayer.run(sourceId);
	},
);


// Payment upsert + audit log in a single transaction.
// Ensures both operations succeed or both roll back if one fails.
export interface UpsertPaymentWithAuditParams {
	eventId: string;
	userId: string;
	amount: number;
	amountPaid: number | null;
	paid: number;
	method: string | null;
	note: string | null;
	action: PaymentAuditAction;
}

export const upsertPaymentWithAudit = db.transaction(
	({ action, ...payment }: UpsertPaymentWithAuditParams) => {
		queries.upsertPayment.run(payment);
		queries.insertPaymentAuditLog.run({ ...payment, action });
	},
);

export function priorBalances(eventId: string): Map<string, number> {
	const rows = queries.getPlayerBalancesExcludingRun.all(eventId) as { userId: string; balance: number }[];
	return new Map(rows.map((b) => [b.userId, b.balance]));
}

// Marks the host, and anyone whose credit from other runs covers `amount`, as paid for this run.
export function autoMarkPaid(eventId: string, amount: number, userIds: string[], hostUserId: string | null) {
	const balances = priorBalances(eventId);
	for (const userId of userIds) {
		if (userId === hostUserId || (balances.get(userId) ?? 0) >= amount)
			queries.markHostPaid.run({ amount, amountPaid: amount, eventId, userId });
	}
}

// Re-charges every GOING guest an equal share of the run cost.
export function chargeGoingGuests(eventId: string, amount: number) {
	const going = queries.getGoingAttendance.all(eventId) as { userId: string }[];
	for (const { userId } of going) queries.upsertPaymentOwed.run({ eventId, userId, amount });
	return going.map((a) => a.userId);
}

export interface GmailReceiptAllocation {
	eventId: string;
	userId: string;
	amountOwed: number;
}

// Applies a reviewed receipt atomically. A receipt can only pay whole, currently
// unpaid fee rows; any remainder deliberately stays visible for later handling.
export const applyGmailReceiptAllocations = db.transaction(
	(receiptId: number, allocations: GmailReceiptAllocation[]) => {
		const receipt = queries.getGmailReceipt.get(receiptId) as
			| { amount: number; status: string; unallocatedAmount: number }
			| undefined;
		if (!receipt || receipt.status === "applied")
			throw new Error("Receipt is unavailable or has already been applied");

		let allocated = 0;
		for (const allocation of allocations) {
			const outstanding = queries.getOutstandingPayment.get(
				allocation.eventId,
				allocation.userId,
			) as { amountOwed: number } | undefined;
			if (!outstanding || Math.abs(outstanding.amountOwed - allocation.amountOwed) > 0.005)
				throw new Error("One of the selected fees is no longer outstanding");
			allocated += allocation.amountOwed;
		}
		const alreadyAllocated = (queries.getGmailReceiptAllocatedTotal.get(receiptId) as { total: number }).total;
		if (allocated > receipt.amount - alreadyAllocated + 0.005)
			throw new Error("Allocations exceed the receipt amount");

		for (const allocation of allocations) {
			upsertPaymentWithAudit({
				eventId: allocation.eventId,
				userId: allocation.userId,
				amount: allocation.amountOwed,
				amountPaid: allocation.amountOwed,
				paid: 1,
				method: "etransfer_gmail",
				note: `Gmail receipt #${receiptId}`,
				action: "marked_paid",
			});
			queries.insertGmailReceiptAllocation.run({ receiptId, ...allocation, amount: allocation.amountOwed });
		}

		const totalAllocated = alreadyAllocated + allocated;
		queries.updateGmailReceiptAllocationState.run({
			id: receiptId,
			unallocatedAmount: Math.max(0, receipt.amount - totalAllocated),
			status: totalAllocated >= receipt.amount - 0.005 ? "applied" : "partial",
		});
	},
);

// Removes a single anonymous +1 by their userId.
// Cleans up payment, attendance, and player records atomically.
export const removeSinglePlusOne = db.transaction(
	(eventId: string, plusOneUserId: string) => {
		queries.deletePaymentRow.run(plusOneUserId, eventId);
		queries.deleteAttendanceRow.run(plusOneUserId, eventId);
		queries.deleteAnonPlusOnePlayer.run(plusOneUserId);
	},
);

export default db;
