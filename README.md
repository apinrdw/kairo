# Kairo

Kairo is an ecommerce website. This repo is a TanStack Start monorepo using npm workspaces, Turborepo and shadcn/ui.

## Layout

| Folder            | Package            | What it is                                               | Dev port |
| ----------------- | ------------------ | -------------------------------------------------------- | -------- |
| `apps/storefront` | `storefront`       | The **Storefront**: the customer-facing shop             | 3000     |
| `apps/backend`    | `backend`          | The **Admin**: the staff-only back-office                | 3001     |
| `packages/ui`     | `@workspace/ui`    | Shared components and theme used by both apps            | n/a      |
| `packages/db`     | `@workspace/db`    | Drizzle schema and migrations for the shared D1 database | n/a      |
| `packages/auth`   | `@workspace/auth`  | Shared Better Auth config and each app's auth factory    | n/a      |
| `packages/email`  | `@workspace/email` | Email sender and templates                               | n/a      |

The folder name `backend` refers to the Admin app, not to an API server. See [`GLOSSARY.md`](GLOSSARY.md) for the domain terms and [ADR 0001](docs/adr/0001-admin-as-separate-app.md) for why the Admin is a separate app.

## Getting started

Both apps run as Cloudflare Workers (Cloudflare Vite plugin, one `wrangler.jsonc` per app) and bind the same D1 database. Locally they share one D1 state folder, `.wrangler/state` at the repo root.

```bash
npm install
cp apps/storefront/.dev.vars.example apps/storefront/.dev.vars   # use the same BETTER_AUTH_SECRET
cp apps/backend/.dev.vars.example apps/backend/.dev.vars         # in both files
npm run db:migrate:local    # apply migrations to the local D1
npm run dev          # start every app
npm run dev -w storefront   # start only the Storefront
npm run dev -w backend      # start only the Admin
```

With `EMAIL_DEV_CONSOLE=1` in `.dev.vars`, emails (such as the verification link) are printed to the dev server's console instead of being sent.

"Sign in with Google" needs a Google OAuth client in `apps/storefront/.dev.vars` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`). See [docs/google-oauth.md](docs/google-oauth.md) for how to create one. Everything else works without it.

## Database changes

Edit `packages/db/src/schema.ts`, then generate a migration and apply it:

```bash
npm run db:generate -- --name <what-changed>
npm run db:migrate:local
```

After changing a `wrangler.jsonc`, regenerate its binding types with `npm run cf-typegen -w <app>`.

## Checks and builds

```bash
npm run typecheck
npm run lint
npm run build
npm test             # auth integration tests in the Workers runtime against a local D1
```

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
