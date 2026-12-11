# Servelet data

Each servelet id has one SQLite database on the phone, in Hacklet's private storage, shared by the applets that bundle a servelet of that id. The first applet to use it becomes a member. Another applet joins only when it bundles the module (the same SHA-256) that a member runs now, and a member keeps its access through its own updates; an applet that may not join gets a database of its own. Each request names the applet that sent it (`servelet.Caller`), so a servelet that several applets use records which applet owns each row and registers `servelet.OnErase` to delete one applet's rows. The database survives applet updates. Clearing or removing an applet deletes its rows, and the whole database when it was the last applet using it. There is one connection; requests run one at a time.

A newer build opens the same database and its migrations bring it up to date; an older build cannot open a database a newer one has migrated. Ship the same build of a servelet in every applet that bundles it.

Earlier Hacklet versions kept one database per applet, and the first request after the update merges an applet's old database into the shared one, table by table. The merge refuses a database with a table keyed by a single `INTEGER PRIMARY KEY` or with a virtual table (such as full-text search); that applet's old rows then stay in their old file.

## Schema

- One table per record type, with `STRICT` so SQLite refuses values of the wrong type.
- A text primary key for client-generated ids, or `INTEGER PRIMARY KEY` when the servelet assigns ids.
- `revision INTEGER NOT NULL` on records the applet edits, raised by every update.
- Timestamps as `INTEGER` milliseconds (`created_at_ms`, `updated_at_ms`). JSON fields use the same names in camel case.
- `NOT NULL`, `UNIQUE`, `CHECK` and foreign keys for rules the data must always keep. Foreign keys are off by default: run `servelet.DB().Exec("PRAGMA foreign_keys = ON")` in `init` before `Migrate`. The pragma does nothing inside a migration step, because each step runs in a transaction.
- Store a JSON value in a `TEXT` column only for data the servelet never queries by its parts.

## Migrations

```go
const schemaV1 = `CREATE TABLE notes (...) STRICT;`
const schemaV2 = `ALTER TABLE notes ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;`

func init() {
	if err := servelet.Migrate(schemaV1, schemaV2); err != nil {
		panic(err)
	}
	...
}
```

`Migrate` runs the steps the database has not run yet, each in its own transaction, and records the count in `PRAGMA user_version`. Only append steps. Never edit, reorder or remove a step that has shipped, because phones already ran it. Record each step in the schema table of the servelet's `README.md`.

A step that fails panics `init`, and every request to the servelet then fails as unavailable until a fixed module is installed. Test a new step with `hacklet servelet check` on a database made by the old version (`hacklet servelet run --database <file>` with the old build, then the new one).

## Indexes

Add an index for each column a list filters or sorts on, with the key as the last column so paging by key stays ordered:

```sql
CREATE INDEX notes_by_updated ON notes(updated_at_ms, id);
```

Do not index columns that no query uses.

## Transactions

```go
tx, err := servelet.DB().Begin()   // BEGIN IMMEDIATE
if err != nil { ... }
defer tx.Rollback()
...
if err := tx.Commit(); err != nil { ... }
```

Use a transaction when a request reads and then writes, or changes several rows that must change together. The host rolls back a transaction that is still open when a request returns, and logs it.

## Errors from SQLite

- `errors.Is(err, servelet.ErrConstraint)`: a `UNIQUE`, `CHECK`, `NOT NULL` or foreign key rule failed. Answer 409 for a duplicate and 400 for invalid data.
- `errors.Is(err, servelet.ErrBusy)`: should not happen with one connection; answer 500.
- `sql.ErrNoRows` from `QueryRow(...).Scan`: answer 404.
- Anything else: log it and answer 500.

A query returns at most 10 000 rows and 4 MiB of JSON; use `LIMIT` and paging.
