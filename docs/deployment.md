# Deployment

Both apps run on Cloudflare Workers. They're built with the Cloudflare Vite plugin v2 and deployed with the `cf` CLI ([ADR 0002](adr/0002-cf-cli-and-vite-plugin-v2.md)). Workers Builds deploys them from Git ([ADR 0003](adr/0003-staging-branch-promotion.md)).

## Workers

| App        | Worker               | Deployed from          | URL                                                  |
| ---------- | -------------------- | ---------------------- | ---------------------------------------------------- |
| Storefront | `storefront`         | `main`                 | `https://storefront.<subdomain>.workers.dev`         |
| Storefront | `storefront-staging` | `staging`, PR previews | `https://storefront-staging.<subdomain>.workers.dev` |
| Admin      | `backend`            | `main`                 | `https://backend.<subdomain>.workers.dev`            |
| Admin      | `backend-staging`    | `staging`, PR previews | `https://backend-staging.<subdomain>.workers.dev`    |

Each app's `cloudflare.config.ts` picks the Worker from the build mode. A build without `--mode` uses `production`, and `--mode staging` targets the `-staging` Worker.

## Bindings per mode

Both apps bind the same catalog resources, defined once in `packages/catalog/cloudflare-bindings.ts`:

| Mode          | D1 database                | R2 bucket              | `IMAGES_BASE_URL`                  |
| ------------- | -------------------------- | ---------------------- | ---------------------------------- |
| `production`  | `kairo`                    | `kairo-images`         | placeholder until #32              |
| `staging`     | `kairo-staging`            | `kairo-images-staging` | placeholder until #32              |
| `development` | local, shared by both apps | local `kairo-images`   | ignored (originals from `/images`) |

`cf deploy` creates a named D1 database or R2 bucket the first time it's missing. A new database is empty, so apply the catalog migrations to it before using the app (#32).

`BETTER_AUTH_URL` is set per mode in `apps/backend/cloudflare.config.ts`. On staging, Better Auth also accepts the Preview hosts (`*-backend-staging.z168.workers.dev`, see `BETTER_AUTH_ALLOWED_HOSTS`), so you can sign in on a PR's Preview URL.

## Secrets (Infisical)

Secrets live in Infisical and each deploy uploads them with the Worker version ([ADR 0005](adr/0005-infisical-secrets-injected-at-deploy.md)). Don't set them in the Cloudflare dashboard, because a secret that isn't in Infisical doesn't reach the next deploy.

| Infisical env | Folder     | Used by                                        | Secrets                                                           |
| ------------- | ---------- | ---------------------------------------------- | ----------------------------------------------------------------- |
| `dev`         | `/backend` | `vite dev` via `apps/backend/.dev.vars`        | `BETTER_AUTH_SECRET`                                              |
| `staging`     | `/backend` | `backend-staging` and its Previews, staff seed | `BETTER_AUTH_SECRET`, `STAFF_SEED_EMAIL`¹, `STAFF_SEED_PASSWORD`¹ |
| `prod`        | `/backend` | `backend`                                      | `BETTER_AUTH_SECRET`                                              |

¹ Only the seed command reads these. They aren't listed in `secrets.env`, so they never reach the Worker.

`/storefront` exists in every env but is empty. The Storefront has no secrets yet.

**How a deploy gets them.** The Admin's deploy scripts run `scripts/infisical-run.sh <env> /backend --secrets-file secrets.env -- cf deploy … --secrets-file secrets.env`. `apps/backend/secrets.env` lists the Worker secrets as references (`BETTER_AUTH_SECRET=$BETTER_AUTH_SECRET`). `infisical run` puts the values in the process env and cf expands them. The wrapper fails if any listed key is empty. In Workers Builds, it logs in as a machine identity per environment (`kairo-ci-staging` on `backend-staging` and its Previews, `kairo-ci-prod` on `backend`), from the build secrets `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID` and `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET`. Locally, it uses your `infisical login` session. Both identities have the project's Viewer role for now, so each can read every env. Narrow them to their own env with a custom role if your Infisical plan allows one. The project id is in `.infisical.yaml`.

**Local dev.** `npm run env:pull` writes `apps/backend/.dev.vars` (gitignored) from `dev`, and `vite dev` reads it. Without it the Admin throws `BETTER_AUTH_SECRET is not set`.

**Changing or adding a secret.**

1. Set it in Infisical in every env that needs it (`infisical secrets set NAME=… --env=staging --path=/backend`, or the dashboard).
2. A new Worker secret also goes in the app's `secrets.env`.
3. Redeploy: retry the latest build in Workers Builds, or push. Run `npm run env:pull` again for local dev.

To give the Storefront its first secret, copy the Admin's setup: a `secrets.env`, the `infisical-run.sh` prefix on its three deploy scripts, an `env:pull` script, and the identities' build secrets on `storefront` and `storefront-staging`.

**Seeding the first Staff account.** On staging, the email and password come from Infisical:

```bash
infisical run --env=staging --path=/backend -- npm run seed:staff -- --env staging
```

`--env staging` writes to the D1 whose id `packages/catalog/cloudflare-bindings.ts` pins for staging. It goes through `cf d1 raw` with your `cf auth login`, so no Wrangler login is needed. `--env production` works once #32 sets the production database id.

`packages/catalog/wrangler.jsonc` is the only Wrangler config left. It isn't a deployed Worker: the catalog tests, `npm run db:migrate:local` and the local staff seed use it. The apps never read it.

## Release flow

1. Open a PR from your feature branch into `staging`. Workers Builds posts a preview URL on the PR.
2. Merge it. Workers Builds deploys the staging Workers.
3. To release, merge `staging` into `main`. Workers Builds deploys the production Workers.

## Scripts (per app)

| Script                   | What it does                                                        |
| ------------------------ | ------------------------------------------------------------------- |
| `npm run build`          | Production build into `.cloudflare/output`                          |
| `npm run build:staging`  | Staging build                                                       |
| `npm run build:preview`  | Staging build marked as a Preview (`CLOUDFLARE_PREVIEW_BUILD=true`) |
| `npm run deploy`         | Deploy the existing build to the production Worker                  |
| `npm run deploy:staging` | Deploy the existing build to the staging Worker                     |
| `npm run deploy:preview` | Deploy the existing build as a Preview of the staging Worker        |
| `npm run env:pull`       | Admin only: write `.dev.vars` from Infisical `dev` for `vite dev`   |

Every deploy script uses `--prebuilt`, so run the matching build first. The Admin's deploy scripts also need Infisical access (see Secrets). A deploy refuses a build that was made in a different mode. `cf build --mode staging` doesn't work for TanStack Start (cf says `vite build` doesn't accept `--mode`), which is why the scripts call `vite build --mode …` directly.

## Manual deploy

Use this only in an emergency. Workers Builds is the normal path.

```bash
npx cf auth login
infisical login   # the Admin's deploys read their secrets from Infisical
npm run build:staging -w storefront && npm run deploy:staging -w storefront
```

## One-time setup

### Infisical

```bash
./scripts/setup-infisical.sh
```

The wizard logs you in to Infisical and cf, then:

1. Writes the project id to `.infisical.yaml`.
2. Creates the per-app folders.
3. Generates a different `BETTER_AUTH_SECRET` for each env straight into Infisical.
4. Stores the staging seed credentials.
5. Walks you through the two machine identities, then sets their credentials as Workers Builds build secrets on `backend-staging` (with its Previews) and `backend`.

You can re-run it: it keeps values that already exist.

### Workers Builds

Run the wizard after the Cloudflare setup is merged to `main`:

```bash
./scripts/setup-cloudflare-builds.sh
```

It checks that cf is logged in, that the `staging` branch exists and that all four Workers exist, and creates whichever are missing. Then it walks you through connecting each Worker to GitHub in the dashboard (Workers & Pages → Worker → Settings → Builds → Connect) with these settings:

| Setting           | Production Workers                                                | Staging Workers                                            |
| ----------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| Branch            | `main`                                                            | `staging`                                                  |
| Root directory    | `apps/storefront` or `apps/backend`                               | same                                                       |
| Build command     | `npm run build`                                                   | `npm run build:staging`                                    |
| Deploy command    | `npm run deploy`                                                  | `npm run deploy:staging`                                   |
| Preview builds    | off                                                               | on: `npm run build:preview`, then `npm run deploy:preview` |
| Build watch paths | `apps/<app>/*`, `packages/*`, `package.json`, `package-lock.json` | same                                                       |

If the first build fails at dependency install because the root `package-lock.json` isn't found from `apps/<app>`, set the build variable `SKIP_DEPENDENCY_INSTALL=1` and prefix the build command with `cd ../.. && npm ci && cd - &&`.
