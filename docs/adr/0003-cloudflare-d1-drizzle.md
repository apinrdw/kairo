# Cloudflare Workers with D1 and Drizzle for data

Both apps deploy to Cloudflare Workers, so the database is Cloudflare D1 (SQLite) accessed through Drizzle ORM, with the schema in a shared `packages/db` workspace. Better Auth's tables live in the same D1 database as the rest of the domain. We chose D1 because it is native to the deployment target: a binding instead of a connection string, no pooling, no extra vendor. The cost is SQLite semantics (limited concurrent writes, no Postgres features such as row-level locking or rich JSON operators) and a D1 binding that exists only per request, which shapes how anything needing the database is constructed.

## Considered Options

- **Postgres (via Hyperdrive) with Drizzle**: more headroom for an ecommerce write model, but another vendor and connection management from Workers.
