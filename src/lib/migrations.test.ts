// VBALL-14: schema changes are numbered migrations recorded in schema_version, applied once each.
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import Database from "better-sqlite3";
import { migrate, migrations, type Migration } from "@/lib/migrations";

const SNAPSHOT = readFileSync(
	path.resolve(__dirname, "../../test/fixtures/pre-migrations-snapshot.sql"),
	"utf8",
);
const ALL_VERSIONS = migrations.map((m) => m.version);
const NEXT_VERSION = Math.max(...ALL_VERSIONS) + 1;

interface NameRow {
	name: string;
}

interface ColumnRow extends NameRow {
	type: string;
	dflt_value: string | null;
}

function openSnapshot(): Database.Database {
	const db = new Database(":memory:");
	db.exec(SNAPSHOT);
	return db;
}

const columnNames = (db: Database.Database, table: string): string[] =>
	(db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as NameRow[]).map((c) => c.name);

/** Every user table's columns (name, type, default) plus index names. */
function schemaOf(db: Database.Database): { columns: Record<string, string[]>; indexes: string[] } {
	const tables = db
		.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
		.all() as NameRow[];
	const columns = Object.fromEntries(
		tables.map(({ name }) => [
			name,
			(db.prepare(`SELECT name, type, dflt_value FROM pragma_table_info(?)`).all(name) as ColumnRow[])
				.map((c) => `${c.name} ${c.type} ${c.dflt_value}`)
				.sort(),
		]),
	);
	const indexes = (
		db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name`).all() as NameRow[]
	).map((r) => r.name);
	return { columns, indexes };
}

describe("migrate", () => {
	it("VBALL-14: migrates a pre-versioning snapshot DB to the fresh schema, keeping its data", () => {
		const db = openSnapshot();
		expect(migrate(db)).toEqual(ALL_VERSIONS);

		const fresh = new Database(":memory:");
		migrate(fresh);
		expect(schemaOf(db)).toEqual(schemaOf(fresh));

		expect(
			db.prepare(`SELECT totalCost, splitCount, isHosting, displayTitle FROM runs WHERE eventId = 'e1'`).get(),
		).toEqual({ totalCost: 120, splitCount: 10, isHosting: 1, displayTitle: null });
		expect(db.prepare(`SELECT userId, displayName, is_anon_plus_one FROM players ORDER BY userId`).all()).toEqual([
			{ userId: "u1", displayName: "Al", is_anon_plus_one: 0 },
			{ userId: "u2", displayName: null, is_anon_plus_one: 0 },
		]);
		expect(db.prepare(`SELECT userId, amountPaid FROM payments ORDER BY userId`).all()).toEqual([
			{ userId: "u1", amountPaid: 12 },
			{ userId: "u2", amountPaid: null },
		]);
	});

	it("VBALL-14: runs each migration once; later startups apply only new migrations", () => {
		const db = openSnapshot();
		migrate(db);
		expect(migrate(db)).toEqual([]);

		let calls = 0;
		const next: Migration = {
			version: NEXT_VERSION,
			name: "probe column",
			up: (d) => {
				calls++;
				d.exec(`ALTER TABLE runs ADD COLUMN probe TEXT`);
			},
		};
		expect(migrate(db, [...migrations, next])).toEqual([NEXT_VERSION]);
		expect(migrate(db, [...migrations, next])).toEqual([]);
		expect(calls).toBe(1);
		expect(
			db.prepare(`SELECT version FROM schema_version ORDER BY version`).pluck().all(),
		).toEqual([...ALL_VERSIONS, NEXT_VERSION]);
	});

	it("VBALL-14: rolls back a failing migration and leaves it unrecorded", () => {
		const db = openSnapshot();
		migrate(db);
		const broken: Migration = {
			version: NEXT_VERSION,
			name: "broken",
			up: (d) => {
				d.exec(`ALTER TABLE runs ADD COLUMN half TEXT`);
				d.exec(`SELECT * FROM no_such_table`);
			},
		};
		expect(() => migrate(db, [...migrations, broken])).toThrow(/no such table/);
		expect(db.prepare(`SELECT version FROM schema_version WHERE version = ?`).get(NEXT_VERSION)).toBeUndefined();
		expect(columnNames(db, "runs")).not.toContain("half");
	});
});
