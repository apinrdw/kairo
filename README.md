# Kairo

Kairo is an ecommerce website. This repo is a TanStack Start monorepo using npm workspaces, Turborepo and shadcn/ui.

## Layout

| Folder             | Package              | What it is                                               | Dev port |
| ------------------ | -------------------- | -------------------------------------------------------- | -------- |
| `apps/storefront`  | `storefront`         | The **Storefront**: the customer-facing shop             | 3000     |
| `apps/backend`     | `backend`            | The **Admin**: the staff-only back-office                | 3001     |
| `packages/ui`      | `@workspace/ui`      | Shared components and theme used by both apps            | n/a      |
| `packages/catalog` | `@workspace/catalog` | Catalog rules, Drizzle schema and the D1 migration chain | n/a      |
| `packages/auth`    | `@workspace/auth`    | Shared Better Auth config and each app's auth factory    | n/a      |
| `packages/email`   | `@workspace/email`   | Email sender and templates                               | n/a      |

The folder name `backend` refers to the Admin app, not to an API server. See [`GLOSSARY.md`](GLOSSARY.md) for the domain terms and [ADR 0001](docs/adr/0001-admin-as-separate-app.md) for why the Admin is a separate app.

## Getting started

Both apps run as Cloudflare Workers (Cloudflare Vite plugin v2, one `cloudflare.config.ts` per app) and bind the same D1 database. Locally they share one D1 state folder, `.wrangler/state` at the repo root.

The apps' secrets come from Infisical. Before the first `npm run dev`, log in and pull them into each app's `.dev.vars`:

```bash
npm install
npx infisical login
npm run env:pull            # writes apps/storefront/.dev.vars and apps/backend/.dev.vars
npm run db:migrate:local    # apply migrations to the local D1
npm run dev          # start every app
npm run dev -w storefront   # start only the Storefront
npm run dev -w backend      # start only the Admin
```

Without Infisical access, copy each app's `.dev.vars.example` to `.dev.vars` instead and use the same `BETTER_AUTH_SECRET` in both.

With `EMAIL_DEV_CONSOLE=1` in `.dev.vars`, emails (such as the verification link or a Staff invitation) are printed to the dev server's console instead of being sent.

"Sign in with Google" needs a Google OAuth client in each app's `.dev.vars` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`). See [docs/google-oauth.md](docs/google-oauth.md) for how to create one. Everything else works without it.

The first time you open the Admin, its setup wizard creates the first Owner. It asks for `ADMIN_SETUP_TOKEN` from `apps/backend/.dev.vars`. After that, Owners add Staff members with Staff invitations from the Staff page.

Deployed Workers get their secrets from Infisical at deploy time: `BETTER_AUTH_SECRET` (the same value in both apps), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, plus `ADMIN_SETUP_TOKEN` for the Admin. See [Secrets in `docs/deployment.md`](docs/deployment.md#secrets-infisical). `BETTER_AUTH_URL`, `EMAIL_FROM` and the `EMAIL` binding are set per mode in each app's `cloudflare.config.ts`.

## Database changes

The whole D1 database has one migration chain, in `packages/catalog/migrations`. Edit `packages/catalog/src/schema.ts` (catalog) or `packages/catalog/src/auth/schema.ts` (Accounts and Staff), then generate a migration and apply it:

```bash
npm run db:generate -- --name <what-changed>
npm run db:migrate:local
```

Never edit a migration that has been applied. Apply the chain to a deployed database with `npm run db:migrate:remote -- --env staging` (or `production`), which uses your `cf auth login`. After changing a `cloudflare.config.ts`, regenerate its binding types with `npm run cf-typegen -w <app>`.

## Checks and builds

```bash
npm run typecheck
npm run lint
npm run build
npm test             # catalog, auth and email tests in the Workers runtime against a local D1
```

## Deployment

Both apps deploy to Cloudflare Workers through Workers Builds: `staging` goes to the staging Workers and `main` to production. See [`docs/deployment.md`](docs/deployment.md).

## Adding components

Run `shadcn add` from the repo root and point it at either app:

```bash
npx shadcn@latest add button -c apps/storefront  # Storefront
npx shadcn@latest add button -c apps/backend     # or Admin
```

This places the components in `packages/ui/src/components`, where both apps can use them.

## Using components

Import components from the `ui` package:

```tsx
import { Button } from "@workspace/ui/components/button"
```
