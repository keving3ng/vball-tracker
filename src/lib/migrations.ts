import type BetterSqlite3 from "better-sqlite3";

type Db = BetterSqlite3.Database;

export interface Migration {
	/** Strictly increasing; recorded in `schema_version` once applied. Never renumber or edit a shipped migration. */
	version: number;
	name: string;
	up: (db: Db) => void;
}

interface ColumnInfoRow {
	name: string;
}

const hasColumn = (db: Db, table: string, column: string): boolean =>
	(db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as ColumnInfoRow[]).some(
		(c) => c.name === column,
	);

/**
 * Adds a column unless it is already there. Only needed by the legacy migration below:
 * databases created before `schema_version` existed may have any subset of these columns,
 * because they were added by an unversioned ALTER TABLE list on every startup.
 */
const addColumnIfMissing = (db: Db, table: string, column: string, definition: string): void => {
	if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};

const LEGACY_COLUMNS: ReadonlyArray<readonly [table: string, column: string, definition: string]> = [
	["runs", "totalCost", "REAL"],
	["runs", "splitCount", "INTEGER DEFAULT 12"],
	["runs", "notes", "TEXT"],
	["players", "displayName", "TEXT"],
	["players", "notes", "TEXT"],
	["payments", "amountPaid", "REAL"],
	["runs", "hostUserId", "TEXT"],
	["attendance", "plus_one_of", "TEXT"],
	["players", "is_anon_plus_one", "INTEGER DEFAULT 0"],
	["runs", "displayTitle", "TEXT"],
	["runs", "isHosting", "INTEGER DEFAULT 1"],
];

/**
 * Ordered schema migrations. Add new ones at the end with the next version number; each runs
 * exactly once per database, inside a transaction, and is recorded in `schema_version`.
 * Migrations 1-3 reproduce the pre-versioning schema, so they tolerate (via IF NOT EXISTS /
 * column checks) databases that already have some or all of it.
 */
export const migrations: readonly Migration[] = [
	{
		version: 1,
		name: "base tables",
		up: (db) =>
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
`),
	},
	{
		version: 2,
		name: "legacy additive columns",
		up: (db: Db): void => {
			for (const [table, column, definition] of LEGACY_COLUMNS) addColumnIfMissing(db, table, column, definition);
		},
	},
	{
		version: 3,
		name: "indexes",
		up: (db) =>
			db.exec(`
  CREATE INDEX IF NOT EXISTS idx_attendance_userId ON attendance(userId);
  CREATE INDEX IF NOT EXISTS idx_payments_userId ON payments(userId);
  CREATE INDEX IF NOT EXISTS idx_payments_eventId ON payments(eventId);
  CREATE INDEX IF NOT EXISTS idx_runs_startDate ON runs(startDate);
  CREATE INDEX IF NOT EXISTS idx_audit_log_changedAt ON payment_audit_log(changedAt);
  CREATE INDEX IF NOT EXISTS idx_audit_log_eventId ON payment_audit_log(eventId);
  CREATE INDEX IF NOT EXISTS idx_gmail_receipts_status ON gmail_receipts(status);
  CREATE INDEX IF NOT EXISTS idx_gmail_allocations_receipt ON gmail_receipt_allocations(receiptId);
`),
	},
];

/**
 * Applies every migration newer than the database's recorded version, each in its own
 * transaction. Returns the versions applied (empty when already up to date).
 */
export function migrate(db: Db, list: readonly Migration[] = migrations): number[] {
	db.exec(`
  CREATE TABLE IF NOT EXISTS schema_version (
    version   INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    appliedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
	const isApplied = db.prepare(`SELECT 1 FROM schema_version WHERE version = ?`);
	const record = db.prepare(`INSERT INTO schema_version (version, name) VALUES (?, ?)`);
	// IMMEDIATE takes the write lock before the check, so a second process starting at the same
	// time waits and then sees the version as applied instead of running it twice.
	const apply = db.transaction((m: Migration): boolean => {
		if (isApplied.get(m.version)) return false;
		m.up(db);
		record.run(m.version, m.name);
		return true;
	});
	const ran: number[] = [];
	for (const m of [...list].sort((a, b) => a.version - b.version)) {
		if (apply.immediate(m)) ran.push(m.version);
	}
	return ran;
}
