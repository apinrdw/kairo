# Research: deploying Kairo on Cloudflare

Researched 2026-12-13 against primary sources only: Cloudflare docs, TanStack docs, official library docs and repos, and official pricing pages. Every claim has its URL beside it. Lines marked _(inference)_ are our reasoning, not documented facts. Lines marked **Stale/conflict** flag sources that are out of date or disagree with each other.

This doc covers only the Cloudflare angle. For auth-provider choice in general, Drizzle + PGlite testing, and IDR price storage, see [`catalog-stack.md`](catalog-stack.md).

## TL;DR

| # | Question | Recommendation |
|---|----------|----------------|
| 1 | TanStack Start on Workers | Deploy each app (Storefront, Admin) as its **own Worker**, each with its own `wrangler.jsonc`, using **`@cloudflare/vite-plugin`** (not Nitro). Server functions and bindings work: read bindings with `import { env } from "cloudflare:workers"`. Both Workers can bind the same database and bucket. Avoid prerendering at first, because of open bugs (one breaks Turborepo builds). |
| 2 | Database | **Postgres through Hyperdrive** (Neon as the host, `drizzle-orm/node-postgres`). Checkout will need real interactive transactions. D1 has none, and Drizzle's `db.transaction()` fails on D1. This also matches the PGlite testing plan in `catalog-stack.md`. Choose D1 only if one Cloudflare bill matters more than transactions. |
| 3 | Uploads to R2 | **Upload through the Admin Worker** with the R2 binding (`put()` on a streamed body). Product photos are far below the 100 MB request limit, and auth stays in one place, with no S3 keys or CORS to manage. **Serve from a custom domain on the bucket**, cached at the edge, and never from `r2.dev`. |
| 4 | Image sizes | **Transform on demand with caching** (Image Transformations, `/cdn-cgi/image/width=…,format=auto/…`) over the original stored in R2. This suits the goal better than making sizes at upload: `format=auto` is free, sizes can change later, and there is no pipeline to build. If sizes must be made at upload, use the **Images binding** in the Admin Worker and write each size to R2. Avoid WASM (jSquash/photon), because of the 128 MB memory limit. |
| 5 | Auth on Workers | **Better Auth** and **Clerk** both run on Workers with TanStack Start, given Node compatibility and Workers Paid (Better Auth's scrypt hashing needs more CPU than the Free plan's 10 ms). **WorkOS AuthKit** has two open Workers-specific bugs in token refresh (filed 2026-11). For the staff-only Admin, **Cloudflare Access** (free up to 50 users) can take over sign-in completely. |

Plan on **Workers Paid ($5/month)** whatever else is chosen. It removes the 10 ms CPU limit (which password hashing and image work exceed), makes Hyperdrive unlimited, and includes 10M requests ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/)).

---

## 1. TanStack Start on Cloudflare Workers

### Official deployment path

- Both the Cloudflare and TanStack guides use **`@cloudflare/vite-plugin`**. TanStack lists Cloudflare as an official hosting partner. Cloudflare says to remove any `nitro()` adapter. Sources: [Cloudflare TanStack Start guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/), [TanStack hosting guide](https://tanstack.com/start/latest/docs/framework/react/guide/hosting).
- `vite.config.ts` puts the Cloudflare plugin first: `plugins: [cloudflare({ viteEnvironment: { name: "ssr" } }), tanstackStart(), viteReact()]` ([TanStack hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)).
- `wrangler.jsonc` shape ([Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/), [TanStack hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)):

  ```jsonc
  {
    "$schema": "node_modules/wrangler/config-schema.json",
    "name": "kairo-storefront",
    "compatibility_date": "2026-12-01",
    "compatibility_flags": ["nodejs_compat"],
    "main": "@tanstack/react-start/server-entry"
  }
  ```

  Scripts: `vite dev`, `vite build`, `vite preview`, `deploy: npm run build && wrangler deploy`, and `cf-typegen: wrangler types`.
- **Stale/conflict:** TanStack's example uses `compatibility_date: 2025-09-02` with `nodejs_compat`. Cloudflare's guide leaves the flag out, because compatibility dates from 2026-08-04 turn on Node compatibility by default ([Node.js compat](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). Keeping the flag does no harm.
- **Static assets:** no `assets` block is needed. `vite build` writes an output `wrangler.json` with `assets.directory` filled in ([Vite plugin static assets](https://developers.cloudflare.com/workers/vite-plugin/reference/static-assets/)).
- **Deploy gotchas** ([TanStack hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)):
  - Don't pass `--config wrangler.jsonc` to `wrangler deploy`; the plugin points it at the generated config.
  - If build and deploy run in separate CI jobs, keep `.wrangler/deploy/config.json` between them.
  - Set `CLOUDFLARE_ENV` at **build** time; `wrangler deploy --env` won't switch environments afterwards.
- **Stale/conflict:** the Vite plugin overview mentions `cf build` / `cf deploy` ([Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/)), and the D1 local-dev page mentions `.cloudflare/state` for a "newer `cf` CLI" ([D1 local dev](https://developers.cloudflare.com/d1/best-practices/local-development/)). Every other page uses `wrangler`. Treat `cf` as new or unverified, and use `wrangler` for now.

### Server functions, middleware, rendering modes

- Server functions with bindings are documented: Cloudflare's own example reads and writes R2 inside `createServerFn` ([Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/)). Neither guide lists a Cloudflare-specific limit on server routes or middleware. We found no doc that says either way.
- Read environment variables **inside handlers or middleware**. On Workers, `process.env` is empty at module load ([TanStack env vars](https://tanstack.com/start/latest/docs/framework/react/guide/environment-variables)).
- **Prerendering:** `tanstackStart({ prerender: { enabled: true } })`. It runs at build time against local env and local binding storage, unless bindings are set to remote. In CI, set `CLOUDFLARE_INCLUDE_PROCESS_ENV=true` ([Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/)).
- **SPA mode:** `spa: { enabled: true }` produces `/_shell.html`. `/_serverFn/*` must still reach the Worker ([TanStack SPA mode](https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode)).
- **Open issues to watch:**
  - [#6330](https://github.com/TanStack/router/issues/6330): the build fails with Cloudflare + prerender **when run through turbo from the repo root**. It works with `CI=true` or when built inside the app folder. This directly affects our Turborepo setup.
  - [#7481](https://github.com/TanStack/router/issues/7481): prerendering with the Cloudflare plugin can produce 0 pages.
  - [#7527](https://github.com/TanStack/router/issues/7527): Workers run in front of the CDN, so the ISR docs don't apply on Cloudflare.
  - [#7740](https://github.com/TanStack/router/issues/7740): the SPA shell includes `/` route content.
  - [#8950](https://github.com/TanStack/router/issues/8950) and [#8951](https://github.com/TanStack/router/issues/8951): one cancelled request can break the whole isolate. Check their status before launch.
  - [#6185](https://github.com/TanStack/router/issues/6185): a `cloudflare:workers` import in middleware broke the build. This one is closed.
- Workers that serve static assets don't get `ctx.access` (the Cloudflare Access identity), and Cloudflare names TanStack Start as affected ([static assets](https://developers.cloudflare.com/workers/vite-plugin/reference/static-assets/)). This matters for §5.

### Node compatibility and limits

- **Native:** `Buffer`, `crypto`, `events`, `fs`, `http`/`https`, `net`, `stream`, `zlib` and `AsyncLocalStorage`. **Partial:** `dns`, `os`, `tls`, `module`. **Import-only stubs** whose methods don't work: `child_process`, `worker_threads`, `vm`, `http2`, `sqlite`. Unimplemented polyfills throw `[unenv] … is not implemented yet!` ([Node.js compat](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)).
- `fs` is an in-memory virtual file system: `/bundle` is read-only, and `/tmp` lasts one request and counts toward memory ([fs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/)).
- Native `.node` addons (such as `sharp` or `@node-rs/argon2`) can't run in workerd _(inference; the docs we read don't name them)_.
- Limits ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/), page modified 2026-11-25):

  | Limit | Free | Paid |
  |---|---|---|
  | CPU per request | 10 ms | 30 s default, up to 5 min |
  | Memory per isolate | 128 MB | 128 MB |
  | Worker size | 64 MiB uncompressed | 64 MiB uncompressed |
  | Subrequests | 50 | 10,000 |
  | Static asset file size | 25 MiB | 25 MiB |

  **Stale/conflict:** older material cites 3 MB / 10 MB **compressed** size limits. The current page says "there is no compressed size limit".

### Bindings and types

- `import { env } from "cloudflare:workers"` in server code, then `env.DB`, `env.IMAGES_BUCKET` and so on. TanStack calls this the canonical way ([Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/), [TanStack env vars](https://tanstack.com/start/latest/docs/framework/react/guide/environment-variables)).
- `wrangler types` writes `worker-configuration.d.ts`, with an `Env` type and runtime types that match the compatibility date. Add it to `compilerOptions.types`, and run `wrangler types --check` in CI ([TypeScript](https://developers.cloudflare.com/workers/languages/typescript/)).

### Two apps from one monorepo as two Workers

- Yes. Workers Builds connects the same repo to each Worker. Each Worker gets its own **root directory** (the folder that holds its `wrangler.jsonc`), its own build watch paths and its own build command, such as `turbo deploy -F storefront` ([Workers Builds advanced setups](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/)). The page's example uses pnpm workspaces, not npm.
- Each app has its own `wrangler.jsonc` with its own bindings. Both can bind the **same D1 database** by using the same `database_id`, and the binding names may differ ([configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)). R2 buckets (by `bucket_name`) and Hyperdrive configs (by `id`) work the same way _(inference from the config schema)_.
  - This fits [ADR 0001](../adr/0001-admin-as-separate-app.md): the Admin Worker binds the bucket read-write and holds the upload code. The Storefront needs no R2 binding at all if images are served from the bucket's custom domain.
- Custom domains are set per Worker, e.g. `routes: [{ "pattern": "admin.kairo.example", "custom_domain": true }]`. This needs a zone on Cloudflare; DNS and certificates are created for you ([custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
- If the Storefront ever needs Admin logic, use service bindings (RPC to a `WorkerEntrypoint`). Calls add no network hop ([service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)). Shared packages remain the ADR's preferred route.

### Local dev

- `vite dev` runs the app inside a local workerd started by Miniflare, with local bindings (D1, R2, KV) stored under `.wrangler/state`. A binding can be pointed at the real resource with `remote: true` ([Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/), [plugin API](https://developers.cloudflare.com/workers/vite-plugin/reference/api/)).
- `vite preview` runs the build output in the Workers runtime; run it before deploying ([Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/)).
- To share local D1/R2 state between both apps in dev, point both at the same persist path. The docs don't explicitly cover two Workers sharing one path _(open question)_.

---

## 2. Database: Postgres via Hyperdrive vs D1

### Transactions (Stock decrements once Orders exist)

**D1**
- D1 has **no interactive transactions**. It rejects `BEGIN`/`COMMIT` sent through `prepare()`, `exec()` or `batch()` ([D1 Database API](https://developers.cloudflare.com/d1/worker-api/d1-database/), [SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)).
- `batch()` runs statements in order as one SQLite transaction; if one fails, none take effect ([SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)). But an `UPDATE` that matches 0 rows counts as success and **does not roll the batch back** ([D1 Database API](https://developers.cloudflare.com/d1/worker-api/d1-database/)).
- A single Stock decrement can be atomic with one guarded statement, `UPDATE stock SET qty = qty - ? WHERE variant_id = ? AND qty >= ? RETURNING qty`, where no row returned means not enough Stock ([SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)). A multi-line Order needs guards written into each statement, or cleanup code you write yourself.
- **Drizzle's `db.transaction()` does not work on D1.** The driver sends `begin`/`commit`, which D1 rejects ([drizzle d1 session.ts](https://raw.githubusercontent.com/drizzle-team/drizzle-orm/main/drizzle-orm/src/d1/session.ts)). The issue has been open since 2024 ([drizzle-orm#2463](https://github.com/drizzle-team/drizzle-orm/issues/2463)). Use `db.batch()` instead ([Drizzle batch API](https://orm.drizzle.team/docs/sqlite/batch-api)), but a batch can't feed a value from one statement into a later one, such as a new Order id into its lines ([#2463](https://github.com/drizzle-team/drizzle-orm/issues/2463)).
- `withSession()` gives consistent reads, not transactions ([D1 Database API](https://developers.cloudflare.com/d1/worker-api/d1-database/)).

**Postgres via Hyperdrive**
- Interactive transactions work. Hyperdrive pools in **transaction mode**: a connection goes back to the pool when its transaction ends ([How Hyperdrive works](https://developers.cloudflare.com/hyperdrive/configuration/how-hyperdrive-works/)).
- Caveats from the same page:
  - `SET` lasts only for a transaction or a single query.
  - Session-level advisory locks don't work; transaction-level ones do.
  - Named prepared statements work with `pg` and postgres.js.
- **Query caching is on by default and is not cleared when you write** (same page). Use a second Hyperdrive config with caching off for Stock, checkout and all Admin reads.

### Drizzle support

- **D1:** `drizzle(env.DB)` from `drizzle-orm/d1` ([Drizzle D1](https://orm.drizzle.team/docs/connect-cloudflare-d1)). **Stale/conflict:** that page now says to install `drizzle-orm@rc` (v1 RC). The stable `latest` on npm is 0.45.x.
- **Hyperdrive:** Cloudflare's Drizzle guide uses `pg` (`new Client({ connectionString: env.HYPERDRIVE.connectionString })`) with a **new client per request** ([Hyperdrive + Drizzle](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/drizzle-orm/)).
  - **Stale/conflict:** that page says Drizzle with postgres.js over Hyperdrive "is not currently supported", while the [postgres.js page](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/postgres-js/) says postgres.js itself is supported. Use `pg`.
- **Neon without Hyperdrive:** `drizzle-orm/neon-serverless` (WebSocket) supports interactive transactions; `neon-http` doesn't ([Drizzle Neon](https://orm.drizzle.team/docs/connect-neon)).

### Migrations

- **D1:** `wrangler d1 migrations create | list | apply --local | --remote` ([D1 CLI](https://developers.cloudflare.com/d1/cli-commands/)). Applied migrations are recorded in `d1_migrations`. For drizzle-kit output, set `migrations_pattern: "migrations/*/migration.sql"` ([D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)). Drizzle Kit can also reach remote D1 with `driver: "d1-http"` and an API token ([Drizzle d1-http](https://orm.drizzle.team/docs/guides/d1-http-with-drizzle-kit)).
- **Postgres:** run `drizzle-kit generate` / `migrate` straight against the database URL. Hyperdrive is only involved at runtime.

### Latency and limits

- **D1** has a single primary; every write goes there. Read replication is still **public beta**: the last release note is 2025-04-10 and nothing marks it GA ([read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/), [release notes](https://developers.cloudflare.com/d1/platform/release-notes/)).
- **D1 limits** ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)):
  - 10 GB per database on Paid (500 MB on Free).
  - One query at a time per database.
  - 100 bound parameters and 100 KB per statement.
  - 1,000 queries per invocation on Paid.
- **Hyperdrive** keeps the connection pool near the database and caches reads ([How Hyperdrive works](https://developers.cloudflare.com/hyperdrive/configuration/how-hyperdrive-works/)). Connections: about 20 per config on Free, up to 1,500 on Paid ([Hyperdrive limits](https://developers.cloudflare.com/hyperdrive/platform/limits/)).
- **Placement:** set `placement.region` (e.g. `aws:ap-southeast-1`) or Smart Placement so the Worker runs near the database. This helps most when a request makes several queries in a row ([placement](https://developers.cloudflare.com/workers/configuration/placement/)). For an Indonesian audience, host Postgres in Singapore. Check that Neon offers it _(open question)_.

### Local dev

- **D1:** runs locally in Miniflare, in a SQLite file. `--persist-to` chooses where ([D1 local dev](https://developers.cloudflare.com/d1/best-practices/local-development/)).
- **Hyperdrive:** set `localConnectionString` in the wrangler config, or `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_<BINDING>`, which wins if both are set. Point it at a local Postgres, such as Docker ([Hyperdrive local dev](https://developers.cloudflare.com/hyperdrive/configuration/local-development/)).

### Pricing at small scale

| Item | Cost | Source |
|---|---|---|
| Workers Paid | $5/month minimum, 10M requests included | [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) |
| D1 (Paid) | 25B rows read and 50M rows written per month included, 5 GB included, then $0.75/GB-month. Effectively $0 at our scale | [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) |
| Hyperdrive | Included. Free plan: 100k queries/day. Paid: unlimited | [Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/) |
| Neon | Free: $0, 0.5 GB, sleeps after 5 min idle (a few hundred ms to wake). Launch: $0.106/CU-hour plus $0.35/GB-month | [Neon pricing](https://neon.com/pricing) |
| Supabase | Free: 500 MB, paused after 1 week of inactivity. Pro: from $25/month | [Supabase pricing](https://supabase.com/pricing) |

### Testing if D1 were chosen

- **`@cloudflare/vitest-pool-workers` is deprecated** and replaced by **`@cloudflare/vitest-plugin`**, which needs Vitest 4.1+ ([migration guide](https://developers.cloudflare.com/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin/)).
- Migrations in tests: `readD1Migrations(path)` in the config, then `applyD1Migrations(env.DB, migrations)` from `cloudflare:test` ([test APIs](https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/)). Storage is isolated **per test file**; `reset()` clears it between tests ([Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)).
- Plain Vitest with `drizzle-orm/better-sqlite3` or libSQL in memory accepts the same `sqlite-core` schema, but it is **not faithful** to D1 _(inference from the sources above)_:
  - Those drivers run `db.transaction()`, so code passes tests and then fails on D1.
  - D1's parameter and statement limits aren't enforced.
  - Use them only for fast unit tests, and run anything transactional through the Workers Vitest plugin.

### Recommendation

**Postgres through Hyperdrive, with Neon and `drizzle-orm/node-postgres`:**
- Placing an Order (insert the Order, use its id for the lines, decrement each Variant's Stock with a guard, roll back if any line falls short) is a plain transaction on Postgres. On D1 it takes guarded batches plus cleanup code you write yourself.
- It keeps the PGlite test plan in `catalog-stack.md` valid: no SQLite-vs-D1 differences to handle.
- At our scale it costs close to $0 beyond Workers Paid.

What to accept:
- Neon Free wakes slowly after idle.
- A second vendor.
- Two Hyperdrive configs (cached and uncached).
- One `pg` client per request.

Choose **D1** only if a single Cloudflare bill and no idle wake-up outweigh transactions.

---

## 3. Image uploads to R2

### Upload through the Worker vs presigned URL

- **Through the Worker (recommended):**
  - Request body limits: Free/Pro 100 MB, Business 200 MB, Enterprise up to 5 GB. **Stale/conflict:** many sources still say 500 MB for Enterprise. The limit follows the **zone's** Cloudflare plan ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
  - `env.BUCKET.put(key, request.body)` streams, but the length must be known: a request with `Content-Length`, or a `FixedLengthStream`. A chunked body or a `TransformStream` throws ([R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)).
  - With a `multipart/form-data` upload through a server function, the file arrives as a `File`/`Blob` of known size _(inference)_.
- **Presigned URL:**
  - PUT/GET/HEAD/DELETE only, no POST form uploads. Expiry from 1 s to 7 days. Works only on `<account>.r2.cloudflarestorage.com`, not on a custom domain. The R2 binding can't create presigned URLs: you need S3 API keys plus `aws4fetch` (set `allHeaders: true`) or `@aws-sdk/s3-request-presigner` ([presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)).
  - Needs a CORS policy on the bucket that allows `PUT` from the Admin origin ([R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/)).
- **Object limits:** single PUT up to 5 GiB; multipart up to 10,000 parts ([R2 limits](https://developers.cloudflare.com/r2/platform/limits/)).
- **Verdict** _(inference)_: product photos are a few MB, so uploading through the Admin Worker is simpler and keeps the auth check where the server function already is. Reconsider presigned URLs only for large Digital Variant files (downloads), which could exceed 100 MB.

### Serving images publicly

- **`r2.dev`:** for development only. It is rate-limited (429s at "hundreds of requests per second"), with no caching, WAF or Access ([R2 limits](https://developers.cloudflare.com/r2/platform/limits/), [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)).
- **Custom domain on the bucket (recommended):** served through the Cloudflare cache, with Smart Tiered Cache recommended. Some file types are cached by default; add a Cache Everything rule if needed. WAF and Access are supported, but disable `r2.dev` or the bucket stays public through it ([public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)).
- **Through a Worker (`get()`):** gives full control, but every uncached read costs Worker time plus a Class B operation _(inference)_. Not needed for public product images.
- **R2 pricing (Standard)** ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)):
  - Storage $0.015/GB-month, **rising to $0.0185** for new subscriptions from 2027-01-01 and for existing ones from 2027-03-15.
  - Class A $4.50 per million; Class B $0.36 per million.
  - Egress is free.
  - Free tier each month: 10 GB storage, 1M Class A, 10M Class B.

---

## 4. Generating several image sizes

| Option | Fits | Limits | Pricing | Local dev |
|---|---|---|---|---|
| **Cloudflare Images (stored, with variants)** | Sizes defined up front (named variants). Images are stored in Cloudflare Images, not R2 | Up to 100 named variants; upload ≤10 MB, 100 MP, 12,000 px. Flexible variants are off by default and don't work with signed URLs ([variants](https://developers.cloudflare.com/images/manage-images/create-variants/), [flexible](https://developers.cloudflare.com/images/manage-images/enable-flexible-variants/), [limits](https://developers.cloudflare.com/images/get-started/limits/)) | $5 per 100k images stored (variants free), $1 per 100k delivered ([Images pricing](https://developers.cloudflare.com/images/pricing/)) | Not covered in the docs we read |
| **Image Transformations** (URL `/cdn-cgi/image/…` or `cf.image` in `fetch`) | **On demand plus edge cache**, from originals in R2 | Input ≤100 MB, 100 MP, 12,000 px; AVIF input is Enterprise-only ([limits](https://developers.cloudflare.com/images/get-started/limits/)). `cf.image` needs a source URL, not bytes ([via Workers](https://developers.cloudflare.com/images/transform-images/transform-via-workers/)) | 5,000 unique transformations/month included, **also on the Free plan**. Over that, Free fails new ones (error 9422, no charge); Paid charges $0.50 per 1,000. `format`/`quality` don't count as unique. The count resets monthly ([Images pricing](https://developers.cloudflare.com/images/pricing/)) | `wrangler dev` has a low-fidelity mock (resize, rotate, format) ([via Workers](https://developers.cloudflare.com/images/transform-images/transform-via-workers/)) |
| **Images binding** (`env.IMAGES.input(stream).transform({ width }).output({ format })`) | **Making sizes at upload** (write each output to R2), or on demand without automatic caching | `.input()` ≤20 MB; results are **not cached** automatically ([binding](https://developers.cloudflare.com/images/transform-images/bindings/)) | Billed like unique transformations; `.info()` is free ([binding](https://developers.cloudflare.com/images/transform-images/bindings/)). The tutorial says it needs Images Paid ([tutorial](https://developers.cloudflare.com/images/tutorials/optimize-user-uploaded-image/)) | Offline low-fidelity mode (also used by Vitest), or `remote: true` for full fidelity. Known gap: the offline output can lack a length, so `R2.put` fails; buffer it with `arrayBuffer()` first ([binding](https://developers.cloudflare.com/images/transform-images/bindings/), [tutorial](https://developers.cloudflare.com/images/tutorials/optimize-user-uploaded-image/)) |
| **WASM in the Worker** ([jSquash](https://github.com/jamsinclair/jSquash), [photon](https://github.com/silvia-odwyer/photon) / `@cf-wasm/photon`) | Making sizes at upload, no Images product needed | 128 MB per isolate, **WASM memory included**; Free CPU is 10 ms ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). A decoded 12 MP photo is about 48 MB of RGBA, before copies _(inference)_. Each `.wasm` file is imported by hand and needs `init()` ([jSquash Worker example](https://github.com/jamsinclair/jSquash/tree/main/examples/cloudflare-worker-esm-format)) | Only Worker CPU time | Same as production (runs in workerd) |

Cloudflare's own docs call R2 storage plus transformations "typically the most cost-effective approach" ([Images get started](https://developers.cloudflare.com/images/get-started/)). Cloudflare has an official tutorial for resizing at upload with the binding and storing the results in R2 ([tutorial](https://developers.cloudflare.com/images/tutorials/optimize-user-uploaded-image/)).

### Recommendation: transform on demand with caching

The stated goal ("generate sizes at upload time") is a means to an end: fast, right-sized images on listings and the Product page. On-demand transforms with caching reach that end better _(inference, backed by the pricing facts cited)_:

1. The Admin Worker stores **only the original** in R2.
2. The Storefront asks for a few fixed widths (e.g. 320, 800, 1600) as `https://img.kairo.example/cdn-cgi/image/width=800,format=auto/products/<id>/<file>`. The first request transforms and caches; later ones come from the edge ([transform via URL](https://developers.cloudflare.com/images/transform-images/transform-via-url/)).
3. `format=auto` serves AVIF or WebP per browser **at no extra transformation cost**. Making sizes at upload would mean storing every size in every format.
4. Sizes can change later without reprocessing, and Admin has no pipeline to build.
5. Cost: 2,000 images × 3 widths ≈ 6,000 unique transformations a month ≈ $0.50 on Paid. Cloudflare's own worked example: 2,000 images × 5 sizes = $2.50 ([Images pricing](https://developers.cloudflare.com/images/pricing/)).
6. Guardrails:
   - Allow only the chosen widths (WAF rule, or route through a Worker), so nobody can force you to pay for arbitrary sizes.
   - Turn on Smart Tiered Cache.
   - Watch out: transformations follow redirects even to origins that are not on the allowlist ([sources](https://developers.cloudflare.com/images/optimization/transformations/sources/)).

**If sizes must be made at upload** (fixed bytes, or no monthly re-billing for every size still requested): use the **Images binding** in the Admin upload server function, write `thumb` and `large` objects to R2, and serve them as plain cached R2 objects. Choose the output format at upload (WebP is the safe default). Don't use WASM: it risks running out of memory on phone-camera photos, and it's the most fragile of the four.

**Stale/conflict:** the Images docs moved from `/images/transform-images/…` to `/images/optimization/transformations/…`, and "Image Resizing" is now "Transformations". Old URLs still load, but `/images/reference/limits/` returns 404 ([limits](https://developers.cloudflare.com/images/get-started/limits/)).

---

## 5. Auth on Workers with TanStack Start

None of the three vendors documents "TanStack Start **on Workers**" as a combination. The fit below comes from each vendor's Workers guide, their source code and their issue trackers.

### Better Auth

- Has a TanStack Start guide: mount `auth.handler` at `src/routes/api/auth/$.ts`, and put the `tanstackStartCookies` plugin last ([Better Auth TanStack](https://www.better-auth.com/docs/integrations/tanstack)). Has a Cloudflare guide too: it uses `node:crypto` and `AsyncLocalStorage`, so it needs Node compatibility, which is on by default from compatibility date 2026-08-04 ([Better Auth Cloudflare](https://www.better-auth.com/docs/guides/cloudflare)).
- Secrets come through `process.env`, which Workers fill with vars and secrets from compatibility date 2025-04-01 ([process](https://developers.cloudflare.com/workers/runtime-apis/nodejs/process/)).
- **Password hashing CPU:**
  - The default is scrypt ([email & password](https://www.better-auth.com/docs/authentication/email-password)).
  - An issue where sign-up blew the Workers CPU limit with pure-JS scrypt was fixed by switching to native `node:crypto` scrypt ([#8860](https://github.com/better-auth/better-auth/issues/8860), [PR #8685](https://github.com/better-auth/better-auth/pull/8685)). The release that shipped the fix isn't named.
  - Even native scrypt likely takes more than the Free plan's 10 ms _(inference)_, so plan on Workers Paid.
  - A custom `password: { hash, verify }` is supported, but the docs' Argon2 example (`@node-rs/argon2`) is a native addon and won't run on Workers _(inference)_.
- **Database:**
  - The Drizzle adapter takes `provider: "pg" | "sqlite"` ([Drizzle adapter](https://www.better-auth.com/docs/adapters/drizzle)).
  - Better Auth's docs say D1 doesn't support transactions, so operations such as revoking sessions on password reset aren't atomic on D1 ([email & password](https://www.better-auth.com/docs/authentication/email-password)). This is one more reason to choose Postgres.
  - The Better Auth CLI can't reach D1 for migrations ([database](https://www.better-auth.com/docs/concepts/database)).
- **Per-request instance:** with `pg` over Hyperdrive, build the auth instance (and its `pg` client) per request. A module-scope instance can't hold an open pool ([Better Auth Cloudflare](https://www.better-auth.com/docs/guides/cloudflare), [Hyperdrive + Drizzle](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/drizzle-orm/)).
- **Sessions:** don't use Workers KV as `secondaryStorage`. It is eventually consistent, can't expire keys sooner than 60 s, and has no atomic operations. Keep sessions in the database ([Better Auth Cloudflare](https://www.better-auth.com/docs/guides/cloudflare)).

### WorkOS AuthKit

- Package: `@workos/authkit-tanstack-react-start` (TanStack Start ≥1.168.25), set up as `authkitMiddleware()` in `src/start.ts` ([WorkOS TanStack Start](https://workos.com/docs/authkit/tanstack-start), [repo](https://github.com/workos/authkit-tanstack-start)).
- The session is a sealed `wos-session` cookie made with `iron-webcrypto` (WebCrypto), and JWTs are verified with `jose`. There is no Node crypto in that layer, so it should run on Workers ([authkit-session](https://github.com/workos/authkit-session)). The README declares Node 22.12+, and the docs don't mention Workers.
- **Open Workers bugs (filed 2026-11-16):** the token-refresh dedupe shares one promise across requests.
  - [#73](https://github.com/workos/authkit-session/issues/73): requests throw under workerd's cross-request promise rule.
  - [#68](https://github.com/workos/authkit-session/issues/68): a cancelled request leaves later refreshes hanging.

  Treat these as a blocker risk until they are fixed.

### Clerk

- Package: `@clerk/tanstack-react-start`, set up as `clerkMiddleware()` in `src/start.ts`. It replaces TanStack Start's default CSRF middleware, so you add `createCsrfMiddleware` yourself ([Clerk middleware](https://clerk.com/docs/reference/tanstack-react-start/clerk-middleware)).
- Verification without a network call: set `jwtKey` / `CLERK_JWT_KEY`. Without it, the SDK fetches JWKS when its cache is empty or expired ([manual JWT verification](https://clerk.com/docs/guides/sessions/manual-jwt-verification)).
- Env vars on Workers: the SDK reads `process.env` first, then a Cloudflare context ([getEnvVariable.ts](https://github.com/clerk/javascript/blob/main/packages/shared/src/getEnvVariable.ts)). That works with compatibility date 2025-04-01 or later. Workers support is inferred from the source; Clerk's docs don't state it.
- Clerk stores users and sessions itself, so there is no D1-vs-Postgres adapter question.

### Cloudflare Access for the Admin

- The Zero Trust Free plan covers **50 users at $0** ([Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md)). Once seats run out, new users are blocked ([seat management](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/)).
- Access can be turned on for a Worker in a few clicks ([changelog](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/)). The Worker verifies the `Cf-Access-Jwt-Assertion` header with `jose`, against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` plus the AUD tag ([validate JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)).
- Verify the header yourself, because `ctx.access` isn't available on Workers that serve static assets, and TanStack Start is one of them ([static assets](https://developers.cloudflare.com/workers/vite-plugin/reference/static-assets/)).
- This matches ADR 0001's "Admin behind a VPN or SSO". Staff sign-in then needs no auth library in the Admin; the Storefront still needs one once customers have accounts.

---

## Open questions

1. **Staff sign-in:** Cloudflare Access only, or an auth library in the Admin too? With Access, the Staff concept (glossary) maps to the Access identity email. Does the app need its own `staff` table for audit trails (e.g. who edited a Product)?
2. **Database region:** does Neon (or another host) offer Singapore / Jakarta? Measure Worker→Hyperdrive→Postgres latency with `placement.region` set.
3. **Neon Free's 5-minute sleep:** is a cold first request acceptable, or go straight to Launch?
4. **Image widths:** which exact widths and aspect ratios do listings and the Product page need? This sets the transformation count and the WAF allowlist.
5. **Digital Variant downloads:** where are those files stored, and are they private? They probably need private R2 plus presigned GET URLs, or a Worker that checks the purchase. That is a separate design from public product images.
6. **TanStack issues [#6330](https://github.com/TanStack/router/issues/6330), [#8950](https://github.com/TanStack/router/issues/8950) and [#8951](https://github.com/TanStack/router/issues/8951):** re-check status before the first deploy. #6330 affects `turbo build` with prerendering.
7. **Local dev:** confirm that two Workers in `vite dev` can share one local persist path (for D1/R2), or decide that only the Admin binds R2 locally.
8. **`cf` CLI:** two Cloudflare pages mention a new `cf build`/`cf deploy` CLI and a `.cloudflare/state` path. Confirm whether it replaces `wrangler` for this setup.
9. **Better Auth version:** if chosen, pin a version that includes PR #8685 (native scrypt) and measure sign-in CPU with `wrangler tail`.
