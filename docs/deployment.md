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

`cf deploy` creates a named D1 database or R2 bucket the first time it's missing. A new database is empty, so apply the migrations to it before using the app: `npm run db:migrate:remote -- --env staging` (or `production`, once #32 sets its database id in `packages/catalog/cloudflare-bindings.ts`). It runs `cf d1 migrations apply` with your `cf auth login`. The first Owner is created with the Admin's setup wizard at `/setup` once the migrations are applied.

`BETTER_AUTH_URL`, `EMAIL_FROM` and the Email Service `EMAIL` binding are set per mode in each app's `cloudflare.config.ts` (`packages/email/cloudflare-bindings.ts` for the email parts; the sender address is a placeholder until the sending domain is onboarded).

### Signing in on staging Previews

On staging, each app also sets `BETTER_AUTH_ALLOWED_HOSTS`: its staging Worker host and its Preview hosts (`*-backend-staging.z168.workers.dev`, `*-storefront-staging.z168.workers.dev`). Better Auth then takes its base URL from the request host when the host matches, so email + password sign-in, sign-up and TOTP work on a PR's Preview URL, and other hosts are refused. Production keeps one fixed URL. Two limits on Previews:

- **Passkeys don't work.** The WebAuthn rpID is the staging Worker's host (`backend-staging.z168.workers.dev`), and a Preview host (`<branch>-backend-staging.…`) isn't a subdomain of it, so the browser refuses. Use password + TOTP on Previews, and test passkeys on the staging Worker.
- **Google sends you back to the Preview's own host** (`https://<preview-host>/api/auth/callback/google`). Google allows no wildcard redirect URIs, so Google sign-in only works on a Preview whose callback URL you add to the OAuth client. Test it on the staging Worker otherwise.

Invitation and verification links always point at the fixed `BETTER_AUTH_URL` (the staging Worker), not at the Preview.

## Secrets (Infisical)

Secrets live in Infisical and each deploy uploads them with the Worker version ([ADR 0005](adr/0005-infisical-secrets-injected-at-deploy.md)). Don't set them in the Cloudflare dashboard, because a secret that isn't in Infisical doesn't reach the next deploy.

| Infisical folder | Used by                                                                         | Secrets                                                                                        |
| ---------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `/backend`       | the Admin: `backend`, `backend-staging` and its Previews, `vite dev`            | `BETTER_AUTH_SECRET`, `ADMIN_SETUP_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`          |
| `/storefront`    | the Storefront: `storefront`, `storefront-staging` and its Previews, `vite dev` | `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, as references to `/backend`¹ |

Each folder exists in the `dev`, `staging` and `prod` envs, with different values per env. `dev` also holds `EMAIL_DEV_CONSOLE=1` in both folders, so local emails print to the console.

¹ Both apps must sign cookies with the same `BETTER_AUTH_SECRET` and use the same Google client, so `/storefront` holds Infisical references (`${staging.backend.BETTER_AUTH_SECRET}`) that Infisical expands. Change the value once, in `/backend`.

The setup wizard asks for `ADMIN_SETUP_TOKEN`. Read it with `npx infisical secrets get ADMIN_SETUP_TOKEN --env=staging --path=/backend --plain`.

**How a deploy gets them.** Each app's deploy scripts run `scripts/infisical-run.sh <env> /<app folder> --secrets-file secrets.env -- cf deploy … --secrets-file secrets.env`. `apps/*/secrets.env` lists the Worker secrets as references (`BETTER_AUTH_SECRET=$BETTER_AUTH_SECRET`). `infisical run` puts the values in the process env and cf expands them. The wrapper fails if any listed key is empty, so a deploy fails until every secret in its `secrets.env` exists in that env. In Workers Builds, it logs in as a machine identity per environment (`kairo-ci-staging` on `backend-staging`, `storefront-staging` and their Previews; `kairo-ci-prod` on `backend` and `storefront`), from the build secrets `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID` and `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET`. Locally, it uses your `infisical login` session. Both identities have the project's Viewer role for now, so each can read every env. Narrow them to their own env with a custom role if your Infisical plan allows one. The project id is in `.infisical.yaml`.

**Local dev.** `npm run env:pull` writes both apps' `.dev.vars` (gitignored) from `dev`, and `vite dev` reads them. The secrets are declared as `secret` bindings in `development` mode only, because the Vite plugin v2 doesn't load `.dev.vars` values for undeclared bindings. Without Infisical access, copy each app's `.dev.vars.example` instead.

**Changing or adding a secret.**

1. Set it in Infisical in every env that needs it (`npx infisical secrets set NAME=… --env=staging --path=/backend`, or the dashboard).
2. A new Worker secret also goes in the app's `secrets.env`, its `src/worker-secrets.d.ts` and its `development` bindings in `cloudflare.config.ts`.
3. Redeploy: retry the latest build in Workers Builds, or push. Run `npm run env:pull` again for local dev.

`STAFF_SEED_EMAIL` and `STAFF_SEED_PASSWORD` in `staging/backend` are left over from the removed seed command. Nothing reads them, so delete them.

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
| `npm run env:pull`       | Write `.dev.vars` from Infisical `dev` for `vite dev`               |

Every deploy script uses `--prebuilt`, so run the matching build first. Every deploy script also needs Infisical access (see Secrets). A deploy refuses a build that was made in a different mode. `cf build --mode staging` doesn't work for TanStack Start (cf says `vite build` doesn't accept `--mode`), which is why the scripts call `vite build --mode …` directly.

## Manual deploy

Use this only in an emergency. Workers Builds is the normal path.

```bash
npx cf auth login
npx infisical login   # deploys read their secrets from Infisical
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
3. Generates a different `BETTER_AUTH_SECRET` and `ADMIN_SETUP_TOKEN` for each env straight into Infisical, and points the Storefront's `BETTER_AUTH_SECRET` at the Admin's.
4. Stores the Google OAuth client per env (or skips an env; its deploys then fail until you add one), and `EMAIL_DEV_CONSOLE=1` in `dev`.
5. Walks you through the two machine identities, then sets their credentials as Workers Builds build secrets on `backend-staging` and `storefront-staging` (with their Previews), and on `backend` and `storefront`.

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
