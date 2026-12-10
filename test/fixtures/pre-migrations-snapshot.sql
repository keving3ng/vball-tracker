-- Schema + data of a database created before versioned migrations (VBALL-14): no schema_version
-- table, and only some of the columns/indexes the old startup ALTER TABLE list used to add.
CREATE TABLE players (
  userId      TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  updatedAt   TEXT NOT NULL DEFAULT (datetime('now')),
  displayName TEXT
);
CREATE TABLE runs (
  eventId     TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  startDate   TEXT,
  capacity    INTEGER,
  costPerHead REAL,
  syncedAt    TEXT,
  totalCost   REAL,
  splitCount  INTEGER DEFAULT 12,
  notes       TEXT
);
CREATE TABLE attendance (
  eventId    TEXT NOT NULL REFERENCES runs(eventId),
  userId     TEXT NOT NULL REFERENCES players(userId),
  rsvpStatus TEXT NOT NULL DEFAULT 'GOING',
  PRIMARY KEY (eventId, userId)
);
CREATE TABLE payments (
  eventId  TEXT NOT NULL REFERENCES runs(eventId),
  userId   TEXT NOT NULL REFERENCES players(userId),
  amount   REAL NOT NULL DEFAULT 0,
  paid     INTEGER NOT NULL DEFAULT 0,
  method   TEXT,
  note     TEXT,
  amountPaid REAL,
  PRIMARY KEY (eventId, userId)
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX idx_payments_userId ON payments(userId);

INSERT INTO players (userId, name, displayName) VALUES ('u1', 'Alex', 'Al'), ('u2', 'Sam', NULL);
INSERT INTO runs (eventId, title, startDate, totalCost, splitCount)
  VALUES ('e1', 'WE (V)BALL', '2026-01-10T19:00:00.000Z', 120, 10);
INSERT INTO attendance (eventId, userId) VALUES ('e1', 'u1'), ('e1', 'u2');
INSERT INTO payments (eventId, userId, amount, paid, amountPaid) VALUES ('e1', 'u1', 12, 1, 12), ('e1', 'u2', 12, 0, NULL);
INSERT INTO settings (key, value) VALUES ('lastHost', 'u1');
