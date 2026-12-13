# Catalog stack research: staff auth, test database, IDR prices

Researched 2026-12-13 for the first Kairo feature, the product catalog (Products, Variants, Stock, Categories). All claims come from primary sources: official docs, official pricing pages, package source on npm, ISO 4217 data and PostgreSQL docs. Package versions are what `npm view` reported on 2026-12-13. Terms follow [`GLOSSARY.md`](../../GLOSSARY.md). The Admin/Storefront split follows [ADR 0001](../adr/0001-admin-as-separate-app.md).

## TL;DR

| # | Question | Recommendation |
|---|---|---|
| 1 | Staff auth for the Admin | **Better Auth.** It is self-run, and Staff live in our own Postgres through Drizzle. Turn sign-up off with `disableSignUp` and add Staff with the admin plugin's `createUser` from a seed script or an Admin screen. It costs $0, and adding roles (access control) or SSO (`@better-auth/sso`) later needs no paid plan. Fallback: WorkOS AuthKit, if we'd rather not hold passwords or expect SSO soon. |
| 2 | Drizzle + PGlite for tests | **Yes.** Tests can run on in-memory PGlite without Docker, and the drizzle-kit generated SQL can be applied with `migrate()` from `drizzle-orm/pglite/migrator`. Migrate one template database, then `clone()` it for each test. **Pin PGlite to our production Postgres major version.** Keep a small suite against real Postgres for concurrency and locking, which PGlite cannot exercise. Prisma + PGlite works only through a community adapter and is weaker. |
| 3 | IDR price storage | **Whole rupiah as an integer in a `bigint` column**, with no ×100. Midtrans rejects decimal amounts and Xendit's invoice API truncates them. Only Stripe wants ×100, and that conversion belongs at the Stripe boundary. Use `bigint`, not `integer`: `integer` tops out at Rp 2,147,483,647, which order totals and reports can pass. Avoid `numeric`. |

---

## 1. Staff auth for the Admin app

Requirements: only the Admin app is involved. Staff are invite-only with no public sign-up, everyone has the same permissions, and there are about 5–20 Staff.

TanStack Start is now marked stable ("TanStack Start is stable."): https://tanstack.com/start/latest/docs/framework/react/overview

### 1.1 TanStack Start support

**Better Auth** (`better-auth` 1.7.30, 2026-12-12)
- Has an official integration guide: https://www.better-auth.com/docs/integrations/tanstack
  - A catch-all server route at `src/routes/api/auth/$.ts` passes requests to `auth.handler(request)`.
  - The `tanstackStartCookies()` plugin comes from `better-auth/tanstack-start` and must be the last plugin in the list.
  - Server functions read the session with `getRequestHeaders()` and `auth.api.getSession({ headers })`.
- The docs show no `createMiddleware` example, so the auth middleware is ours to write. It is a few lines that call `getSession` and put the user into context.
- **Flag:** a GitHub issue reports that `getSession` from a server function doesn't refresh the session cookie cache (https://github.com/better-auth/better-auth/issues/4389). It was filed against v1.3.7 and may be stale. Re-test on 1.7.x.

**WorkOS AuthKit** (`@workos/authkit-tanstack-react-start` 0.12.1, 2026-12-10)
- Has an official package: https://github.com/workos/authkit-tanstack-start
  - `authkitMiddleware()` goes in `src/start.ts`, with `createCsrfMiddleware` recommended alongside it.
  - It needs a callback route (`handleCallbackRoute()`).
  - `getAuth()` works in loaders, server functions and server routes, and returns the user, role and permissions.
  - Don't call `getAuth()` in `beforeLoad`, because it fails on the client during hydration.
- Requirements: TanStack Start ≥ 1.168.25 and Node ≥ 22.12.
- Still **pre-1.0** (0.x).
- **Flag:** the README still says "TanStack Start is in beta", which is stale.

**Clerk** (`@clerk/tanstack-react-start` 1.7.32, 2026-12-12)
- Has an official SDK: https://clerk.com/docs/tanstack-react-start/getting-started/quickstart
  - `clerkMiddleware()` comes from `@clerk/tanstack-react-start/server` and is added as `requestMiddleware: [csrfMiddleware, clerkMiddleware()]`.
  - `await auth()` is called inside `createServerFn`.
- The docs warn that "`clerkMiddleware()` does not protect routes by itself", so each route still needs its own check.

### 1.2 Where user data lives

- **Better Auth** runs inside our app, and users, sessions and accounts live in **our own Postgres**.
  - It uses the Drizzle adapter (`@better-auth/drizzle-adapter`, `provider: "pg"`). The schema is generated with `npx auth@latest generate` and applied with drizzle-kit. https://www.better-auth.com/docs/adapters/drizzle
  - **Flag:** older guides import `better-auth/adapters/drizzle`, which is out of date.
  - The library is free and open source. Only an optional hosted dashboard is paid. https://www.better-auth.com/pricing
- **WorkOS** is hosted. Users live in WorkOS, and sign-in happens on WorkOS's hosted AuthKit page.
- **Clerk** is hosted. Users live in Clerk.

### 1.3 Turning off public sign-up and adding Staff

**Better Auth**
- `emailAndPassword.disableSignUp: true` turns off email sign-up. Social providers have their own `disableSignUp` / `disableImplicitSignUp`. `disabledPaths: ["/sign-up/email"]` blocks the endpoint outright. https://www.better-auth.com/docs/reference/options
- The admin plugin adds Staff: https://www.better-auth.com/docs/plugins/admin
  - `auth.api.createUser` works on the server and `authClient.admin.createUser` from the client. A server-side call without request headers skips the admin check, so it suits a **seed script**.
  - `adminUserIds` marks the first admins.
  - It also has `banUser`, which revokes sessions, and `setRole`.
- Invite emails are **not built in**. We would build a small invite flow (create user, email a set-password link) or use the organization plugin's invitations.

**WorkOS**
- Turn off the "Sign up" toggle in the dashboard for each environment. AuthKit and the API then reject new accounts unless the person has a valid invitation. https://workos.com/docs/authkit/invite-only-signup
- Send invites through the Invitation API or the dashboard. https://workos.com/docs/authkit/invitations

**Clerk**
- Set the access mode to "Invite-only" (`restricted`). Users then come in only through invitations, enterprise SSO or manual creation.
- The allowlist and blocklist only work in Open mode and "require a paid plan for production use."
- Source: https://clerk.com/docs/guides/secure/restricting-access

### 1.4 Cost at 5–20 Staff

| | Cost | Source |
|---|---|---|
| Better Auth | $0, open source. The optional hosted dashboard is $0 Starter or $20/mo Pro. | https://www.better-auth.com/pricing |
| WorkOS AuthKit | $0, because the first 1M MAU are free. A custom auth domain costs $99/mo. | https://workos.com/pricing |
| Clerk | $0 on Hobby: 50,000 monthly retained users and 3 dashboard seats. Pro is $25/mo, or $20/mo billed annually. | https://clerk.com/pricing |

### 1.5 Adding SSO or roles later

**Better Auth**
- SSO comes from the `@better-auth/sso` plugin: OIDC and SAML 2.0, IdP-initiated sign-in, Single Logout and DNS domain verification. It costs nothing if we configure connections ourselves. https://www.better-auth.com/docs/plugins/sso
- Only a self-service setup page for connections is paid: 1 connection on Pro, then $50/mo per extra connection. https://www.better-auth.com/pricing
- Roles: the admin plugin has `admin` and `user` roles by default, plus custom roles and permissions through `createAccessControl`. These are app-wide roles, so no organization concept is needed. https://www.better-auth.com/docs/plugins/admin

**WorkOS**
- SSO costs $125 per connection per month for 1–15 connections. https://workos.com/pricing
- Roles: RBAC goes through organization memberships, and role and permission claims are put in the session. https://workos.com/docs/authkit/roles-and-permissions
- For us that means putting all Staff in one organization.

**Clerk**
- SSO: Pro includes 1 enterprise connection, and each extra costs $75/mo. https://clerk.com/pricing
- Roles are tied to Organizations. https://clerk.com/docs/guides/organizations/control-access/roles-and-permissions
- Custom roles in production need a paid add-on ("Enhanced B2B", $100/mo on the pricing page).
- Server-side checks need Custom Permissions, because System Permissions aren't in the session token.

### 1.6 Comparison and recommendation

| | Better Auth | WorkOS AuthKit | Clerk |
|---|---|---|---|
| TanStack Start | Official guide and cookie plugin, 1.x | Official package, **0.x** | Official SDK, 1.x |
| Server functions / middleware | `auth.api.getSession`; we write the middleware | `authkitMiddleware` + `getAuth()` | `clerkMiddleware` + `auth()` |
| Hosting / data | Self-run, our Postgres | WorkOS-hosted | Clerk-hosted |
| Invite-only | `disableSignUp` + `createUser` (we build the invite email) | Sign-up toggle + Invitations | Invite-only mode + invitations |
| Cost at 5–20 Staff | $0 | $0 | $0 |
| SSO later | Free plugin | $125/connection/mo | 1 on Pro, then $75/mo each |
| Roles later | Free, app-wide | Organization-based RBAC | Organization-based; custom roles need a $100/mo add-on |

**Recommendation: Better Auth.**

1. **One data store.** Staff sit in the same Postgres and Drizzle schema as the catalog, with no third-party user store to sync or join against. That also means our existing PGlite test setup covers auth tables (see Q2).
2. **Invite-only is simple config.** `disableSignUp` plus `createUser` fits a small, fixed group of Staff.
3. **The upgrade path is free.** App-wide roles map directly to "Staff" today and finer roles tomorrow, without an organization abstraction. SSO is a plugin rather than a per-connection fee. ADR 0001 already mentions putting the Admin behind SSO someday.
4. **Mature with TanStack Start.** It is 1.x with an official integration, compared with WorkOS's 0.x package.

What we give up: we must send password-reset and invite emails ourselves, write the route-protecting middleware, store password hashes, and keep the library patched.

**When to choose WorkOS instead:** we'd rather not hold credentials, or we expect enterprise SSO or an IdP mandate soon. It is free at our size and has proper invite-only support.

Clerk is the weakest fit, because roles are tied to organizations and custom roles are a paid add-on.

---

## 2. Drizzle ORM + PGlite for tests

Package versions on 2026-12-13: `@electric-sql/pglite` 0.6.3; `drizzle-orm` 0.45.4 / `drizzle-kit` 0.31.11 on `latest`, and 1.0.0-rc.6 on `rc`; `vitest` 5.1.2.

### 2.1 In-memory Postgres without Docker: yes

- **Drizzle** has a PGlite driver.
  - `drizzle()` with no arguments gives an in-memory database, or we pass our own client with `drizzle({ client: new PGlite() })`. https://orm.drizzle.team/docs/connect-pglite
  - **Note:** this page installs `drizzle-orm@rc` (1.0.0-rc), while `latest` is still 0.45.x. Pick one line deliberately.
- **PGlite** is Postgres compiled to WASM.
  - It runs in Node, Bun and Deno "with no need to install any other dependencies" and can be "an ephemeral in-memory database" (`dataDir: "memory://"`).
  - Docker is needed only to build PGlite itself.
  - Sources: https://github.com/electric-sql/pglite, https://pglite.dev/docs/api
- PGlite lists Drizzle as supported: https://pglite.dev/docs/orm-support

### 2.2 Applying drizzle-kit migrations in code: yes

- `migrate(db, { migrationsFolder })` from `drizzle-orm/pglite/migrator` exists in both 0.45.4 and 1.0.0-rc.6. It reads the generated SQL files and applies them through the dialect's migrator.
  - Sources: package source (`pglite/migrator.js`, `.d.ts`) and the general migrations docs at https://orm.drizzle.team/docs/migrations.
  - That docs page shows only the node-postgres variant.
- The drizzle-kit CLI supports `driver: "pglite"` with `dbCredentials.url: ":memory:"` or a folder, for `push`, `migrate`, `pull` and `studio`. https://orm.drizzle.team/docs/drizzle-config-file
- Programmatic `pushSchema`:
  - In 0.31 it comes from `drizzle-kit/api`; in 1.0-rc it comes from `drizzle-kit/api-postgres`, with a different signature.
  - It has no docs page and changed shape between versions, so **treat it as unstable**.
- **Use `migrate()` in tests**, so tests run the same SQL production runs.

### 2.3 Caveats compared with node-postgres / postgres-js in production

**Postgres version (the biggest risk)**
- PGlite 0.6.3 is **PostgreSQL 19.0**.
- Version history: 0.3 was PG 17.4, 0.5.0 was 18.3, 0.5.17 was 18.7, and 0.6.0 was 19.0. https://github.com/electric-sql/pglite/blob/main/packages/pglite/CHANGELOG.md
- If production runs an older major, tests can pass with newer features and then fail in production. `uuidv7()`, core since PG 18, is an example.
- **Pin the PGlite minor whose Postgres major matches production.**
- `gen_random_uuid()` has been core since PG 13, so it needs no extension.

**Extensions**
- These are bundled, then enabled by passing them in `extensions` and running `CREATE EXTENSION`: `pgcrypto`, `uuid-ossp`, `citext`, `pg_trgm`, `hstore`, `ltree`, `btree_gist`, `unaccent` and about 40 other contrib modules. https://pglite.dev/extensions/
- `pgvector` and PostGIS are separate packages since 0.5.0.
- Any extension outside that set can't be tested on PGlite.

**Concurrency**
- PGlite has a "single exclusive connection to the database" and runs Postgres in single-user mode. https://pglite.dev/docs/
- What tests therefore cannot exercise:
  - row-lock contention, deadlocks or isolation anomalies
  - `SELECT … FOR UPDATE [SKIP LOCKED]` races, or advisory locks across sessions
  - pool exhaustion
- This matters for **Stock** decrements at checkout. Test those against real Postgres.
- The `pg` adapter `createPgConfig()` (0.5.13+) has a fixed pool size of 1.
- `pglite-socket` multiplexes clients over the one connection, but the docs warn "not all use cases are guaranteed to work". https://pglite.dev/docs/pglite-socket

**Transactions**
- `pg.transaction(cb)` is interactive and rolls back if the callback rejects. https://pglite.dev/docs/api
- Drizzle's nested `tx.transaction()` uses savepoints, the same way it does on other pg drivers (`pglite/session.js` in the package).
- **Deadlock trap, from reading the source:** `transaction()` holds an exclusive mutex. Any query on the root client or root `db` *inside* the callback, instead of on `tx`, waits on that mutex forever. Real Postgres would just use another pool connection there. Production code must thread `tx` through.

**Other differences**
- Since 0.5.12, initdb runs with `TZ=UTC` (changelog), so a production server in another timezone will handle `timestamptz` and `now()::date` differently.
- No SSL, roles or `pg_hba`, replication, or cross-connection `LISTEN`.
- PGlite uses its own JS type parsers, not `pg` / `postgres-js`. `bigint`, `numeric`, dates and arrays may come back as different JS values than in production. Relevant to Q3: the production driver returns `int8` as a string by default.

**Speed**
- The official benchmark, PGlite in memory on an M2 Air: insert a small row in 0.058 ms, select one in 0.088 ms. It gives no version or date, so treat it as indicative. https://pglite.dev/benchmarks
- There is no official cold-start number. The changelog notes that 0.5.14 sped up in-memory init and 0.6.1 sped up `clone()` and data-dir loading.

### 2.4 Vitest isolation patterns

- **`clone()`**: "useful for running repeated tests against the same database without recreating it each time."
  - Signature in 0.6.3: `clone(doCheckpoint = true)`.
  - Added in 0.2.17. 0.6.1 made it faster by sharing the data dir, and 0.6.2 added a checkpoint so sequences don't jump.
  - https://pglite.dev/docs/api
- **`dumpDataDir()` / `loadDataDir`**: these move a gzipped tarball of a database between instances. They are useful for running migrations once in Vitest `globalSetup`.
  - `globalSetup` can only pass serializable values via `provide` / `inject`, so pass a file path, not an instance. https://vitest.dev/config/globalsetup
- **Vitest defaults**: `pool: 'forks'` and `isolate: true`. Each worker has its own in-memory PGlite, so files run in parallel safely. https://vitest.dev/config/pool, https://vitest.dev/config/isolate
- **Per-test transaction rollback**: possible, but fragile on PGlite.
  - App code must receive the outer `tx`, or the mutex deadlocks.
  - App code that opens its own transactions runs nested inside the outer one.
  - **Cloning per test is cleaner.**

Recommended pattern, sketched from the APIs above. It is not yet run in this repo.

```ts
// test/db.ts
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import * as schema from "../src/db/schema"

let template: PGlite | undefined
async function getTemplate() {
  if (!template) {
    template = await PGlite.create()
    await migrate(drizzle({ client: template }), { migrationsFolder: "./drizzle" })
  }
  return template // once per test file (worker module scope)
}

export async function freshDb() {
  const client = (await (await getTemplate()).clone()) as PGlite
  return { db: drizzle({ client, schema }), close: () => client.close() }
}
```

Production code should take `db` (or `tx`) as a parameter, not import a module-level `db`, so tests can pass in the clone. That suits shared domain packages anyway (ADR 0001).

### 2.5 Prisma + PGlite, briefly

- There is no official Prisma adapter. The community package `pglite-prisma-adapter` is 0.7.2, published 2026-01-17 (https://github.com/lucasthevenet/pglite-utils).
  - It has peer dependencies `@prisma/client >= 7.1` and `@electric-sql/pglite >= 0.2`, but was developed against pglite 0.2.x, so it is untested on 0.5 and 0.6.
  - Its README is outdated: it still mentions the `driverAdapters` preview flag.
  - Prisma's docs list it as a community adapter: https://www.prisma.io/docs/orm/overview/databases/database-drivers
- `prisma dev` (since 6.8) runs a local Prisma Postgres "powered by PGlite" without Docker. https://www.prisma.io/docs/local-development/postgres, https://www.prisma.io/blog/prisma-6-8-0-release
  - For tests, the docs point to `startPrismaDevServer()` from `@prisma/dev`, which they call "undocumented, unstable APIs".
  - In Prisma 8, `prisma dev` changes behaviour. npm `latest` is already `8.0.0-rc.43`.
- **Verdict:** Drizzle has a first-party PGlite driver and migrator. Prisma relies on a community adapter or unstable APIs. That favours Drizzle for this test strategy.

---

## 3. IDR price representation

### 3.1 The standard compared with practice

- **ISO 4217** lists IDR (numeric 360, Rupiah) with **minor unit 2**. Source: the SIX list-one XML, published 2026-09-17. https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
- In practice, Indonesian payment gateways work in **whole rupiah**, as the provider table below shows.
- Bank Indonesia's currency gallery lists Rp 100 coins (2016 emission) as current coinage. https://www.bi.go.id/id/rupiah/gambar-uang/Detail-Uang.aspx?Bahan=Logam&ID=4
- I found no BI page that says outright "sen are not in circulation". The point is practical, not formally sourced.

### 3.2 How the gateways handle IDR amounts

| Provider / API | Unit on the wire | Decimals | Convert from stored whole rupiah `r` | Source |
|---|---|---|---|---|
| Midtrans `transaction_details.gross_amount` | rupiah, Long | **Not allowed** ("Do not add decimal"); the system "will also do a validation if it detects any decimal amount" | `r` | https://docs.midtrans.com/reference/transaction-details-object, https://docs.midtrans.com/docs/can-midtrans-process-transaction-amount-with-decimals |
| Midtrans `item_details.price` | rupiah, Integer | Not allowed; the sum of price × quantity must **exactly** equal `gross_amount` | `r` | https://docs.midtrans.com/reference/item-details-object |
| Xendit Invoice `amount` | rupiah | **Silently truncated** (IDR 4550.50 becomes 4550) | `r` | https://archive.developers.xendit.co/api-reference/ (archive, see flag below) |
| Xendit Payouts `amount` | rupiah | "For IDR currency, number should be integer" | `r` | same archive |
| Xendit Payment Requests v3 `request_amount` | rupiah, `number` | Not specified (the example is `10000`) | `r`, sent as an integer | https://docs.xendit.co/apidocs/create-payment-request |
| Xendit BI-SNAP VA `totalAmount.value` | string | Exactly 2 decimals (`"10000.00"`) | `` `${r}.00` `` | archive above |
| Stripe `amount` | **minor units (×100)** | IDR is a two-decimal currency: not in the zero-decimal list or the special-cases table | `r * 100` | https://docs.stripe.com/currencies |

More Stripe details (https://docs.stripe.com/currencies):
- Maximum for non-card payments: 12 digits, which is `999999999999`, or Rp 9,999,999,999.99.
- American Express cards allow only 9 digits, about Rp 9,999,999.99. That could matter for high-value orders.
- The listed IDR minimum is "0.50 IDR", which looks like a documentation error. Don't rely on it.
- Indonesia is "Preview" for Stripe accounts (https://stripe.com/global), so Stripe is the least likely gateway for Kairo.

Midtrans response and notification payloads appear to show amounts as decimal strings such as `"44000.00"`. I saw this in search snippets only, without opening the pages. Parse incoming amounts numerically; never compare them as raw strings.

### 3.3 PostgreSQL column ranges

From https://www.postgresql.org/docs/current/datatype-numeric.html (the current docs are PostgreSQL 19):

- `integer` (int4) holds −2,147,483,648 to **2,147,483,647**.
  - In whole rupiah that caps at about Rp 2.1 billion.
  - In sen (×100) it caps at about **Rp 21.4 million**. Rp 50,000,000 × 100 = 5,000,000,000 overflows.
- `bigint` (int8) holds up to about 9.22 × 10¹⁸.
- `numeric` is exact and recommended "for storing monetary amounts… where exactness is required", but it is "much slower" than the integer types.

### 3.4 Recommendation

**Store prices (Variant price and Compare-at price), and later order totals, as integer whole rupiah in `bigint` columns.**

- **Whole rupiah, not ×100 minor units.** Neither Indonesian gateway accepts sub-rupiah amounts: Midtrans rejects them and Xendit invoices silently truncate them. Storing sen allows values that can never be charged. Stripe's ×100 belongs in the Stripe adapter.
- **`bigint`, not `integer`.** A single Rp 50,000,000 price fits in int4. Order totals, refunds and sales reports can pass Rp 2,147,483,647, though, and widening a column later costs a migration. The extra 4 bytes per row are negligible.
- **Not `numeric`.** Every amount is whole, so exact decimals buy nothing, and they are slower and awkward in JS.
- **JS mapping.** A JS `number` is exact up to 2⁵³ (about 9 × 10¹⁵ rupiah), far above any realistic amount.
  - node-postgres returns `int8` as a **string** by default, so configure a parser or use Drizzle's `bigint("price", { mode: "number" })`.
  - Check with `Number.isSafeInteger` at the edges.
  - Test that the PGlite (Q2) and production drivers map `int8` to the same JS type.
- **Rounding.** Round discounts, tax and pro-rating to whole rupiah at one defined point, before charging. Make line items sum exactly to the total, because Midtrans requires it.
- **Constraints.** Add `CHECK (price >= 0)`. Compare-at price is nullable, with `CHECK (compare_at_price > price)` if that rule is wanted.
- **If multiple currencies arrive later,** move to "integer ISO 4217 minor units plus a currency column", with conversion kept at the provider boundary.

---

## Open questions and uncertainties

**Auth**
- Is Clerk's Invite-only mode on the free Hobby plan? The pricing page doesn't say.
- Is WorkOS RBAC included in AuthKit's free tier? The pricing page doesn't mention it.
- Does the Better Auth session-cookie refresh from server functions (issue #4389, filed on v1.3.7) still misbehave on 1.7.x? Spike it.
- How will we send invite and reset emails with Better Auth? We need an email provider, which is not decided.

**Test database**
- What Postgres major will production run? That decides the PGlite version to pin (0.5.x is PG 18, 0.6.x is PG 19).
- Cold-start, `clone()` and memory costs aren't measured. Benchmark locally before choosing per-test or per-file cloning.
- Drizzle 0.45 (`latest`) or 1.0 (`rc`)? The docs already target 1.0-rc, and the migration folder and journal format and the `pushSchema` API differ between them.
- `pglite-prisma-adapter` compatibility with PGlite 0.6 and Prisma 7.10 is unverified (only relevant if Prisma is reconsidered).

**IDR**
- Xendit's truncation and integer rules come from the archived API reference. The current v3 spec says nothing about decimals for IDR. Verify in the Xendit sandbox.
- Midtrans types `item_details.price` as "Integer" but `gross_amount` as "Long". Does that cap one line item near Rp 2.1 billion? The docs don't say.
- Stripe's "0.50 IDR" minimum looks like a documentation error, and Indonesia is "Preview". Stripe is unlikely to be the primary gateway.
- Which payment gateway will Kairo use? It is not in scope for this slice, but it confirms which of the conversions above we need.

**Method note:** three research agents gathered these findings in parallel on 2026-12-13, reading the cited pages and npm package source. I did not run any package code, so there are no measured numbers. The code sketch in §2.4 has not been run in this repo.
