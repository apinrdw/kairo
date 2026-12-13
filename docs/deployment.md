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

`cf deploy` creates a named D1 database or R2 bucket the first time it's missing. A new database is empty, so apply the catalog migrations to it before using the app (#32). Both apps also need their Worker secrets: `BETTER_AUTH_SECRET` (the same value on all four Workers), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, plus `ADMIN_SETUP_TOKEN` on the Admin Workers. `BETTER_AUTH_URL`, `EMAIL_FROM` and the Email Service `EMAIL` binding are set per mode in each app's `cloudflare.config.ts` (`packages/email/cloudflare-bindings.ts` for the email parts; the sender address is a placeholder until the sending domain is onboarded). The first Owner is created with the Admin's setup wizard at `/setup` once the migrations are applied.

`packages/catalog/wrangler.jsonc` is the only Wrangler config left. It isn't a deployed Worker: the catalog tests and `npm run db:migrate:local` use it. It holds the database's one migration chain: catalog tables plus the Account and Staff tables of spec 0001. The apps never read it.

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

Every deploy script uses `--prebuilt`, so run the matching build first. A deploy refuses a build that was made in a different mode. `cf build --mode staging` doesn't work for TanStack Start (cf says `vite build` doesn't accept `--mode`), which is why the scripts call `vite build --mode …` directly.

## Manual deploy

Use this only in an emergency. Workers Builds is the normal path.

```bash
npx cf auth login
npm run build:staging -w storefront && npm run deploy:staging -w storefront
```

## One-time setup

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
