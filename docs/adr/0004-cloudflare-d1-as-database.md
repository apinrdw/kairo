# Cloudflare D1 is the database, even though it has no interactive transactions

Kairo runs on Cloudflare Workers, and both the Storefront and the Admin bind the same Cloudflare D1 (SQLite) database through Drizzle. We picked D1 over Postgres through Hyperdrive so the whole stack stays on one platform and one bill, with native bindings and local dev in Miniflare. We accepted that D1 has no interactive transactions: it rejects `BEGIN`/`COMMIT`, and Drizzle's `db.transaction()` fails on it ([research](../research/cloudflare-deploy.md#2-database-postgres-via-hyperdrive-vs-d1)).

## Consequences

- **No `db.transaction()` anywhere.** Writes that must succeed or fail together go through a D1 batch, which commits all-or-nothing.
- **Guards inside each statement.** An `UPDATE` that matches zero rows still counts as success and doesn't roll a batch back. So the rule is written into the statement itself, for example taking Stock with `UPDATE … SET stock = stock - n WHERE stock >= n`, and the code checks the affected rows or `RETURNING` output.
- **Ids made in application code.** A batch can't pass a value from one statement into the next, so new records get their ids (UUID or ULID) before the insert. That lets an Order and its lines be written in a single batch.
- **One database for everything.** Better Auth's tables (Accounts, sessions, factors) and Kairo's Staff tables live in the same D1 database as the catalog, with one Drizzle schema and one migration chain in `packages/catalog`.
- **The binding exists only per request.** Anything that needs the database, such as each app's auth instance, is built from `env` inside a request; it can be cached per isolate, keyed by the binding.
- **Tests run in workerd** against a local D1 through `@cloudflare/vitest-plugin`, not against in-memory SQLite. Other SQLite drivers allow transactions, so code tested on them could pass and then fail on D1.

## Considered Options

- **Postgres (Neon) through Hyperdrive**: real transactions and PGlite for tests. It was the research recommendation. We turned it down because it adds a second vendor and a connection pooler for a catalog-first shop.
