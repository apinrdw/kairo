# Kairo

Kairo is an ecommerce website. This repo is a TanStack Start monorepo using npm workspaces, Turborepo and shadcn/ui.

## Layout

| Folder            | Package         | What it is                                    | Dev port |
| ----------------- | --------------- | --------------------------------------------- | -------- |
| `apps/storefront` | `storefront`    | The **Storefront**: the customer-facing shop  | 3000     |
| `apps/backend`    | `backend`       | The **Admin**: the staff-only back-office     | 3001     |
| `packages/ui`     | `@workspace/ui` | Shared components and theme used by both apps | n/a      |

The folder name `backend` refers to the Admin app, not to an API server. See [`GLOSSARY.md`](GLOSSARY.md) for the domain terms and [ADR 0001](docs/adr/0001-admin-as-separate-app.md) for why the Admin is a separate app.

## Getting started

```bash
npm install
npm run dev          # start every app
npm run dev -w storefront   # start only the Storefront
npm run dev -w backend      # start only the Admin
```

The Admin requires a Staff sign-in. Create the first Staff account in the local D1 (`npm run dev` applies the migrations first; otherwise run `npm run db:migrate:local`):

```bash
npm run seed:staff -- --email you@example.com --password 'at least 8 chars' --name You
```

The Admin's secrets come from Infisical. Before the first `npm run dev`, log in and pull them into `apps/backend/.dev.vars`:

```bash
infisical login
npm run env:pull
```

Deployed Workers get their secrets at deploy time. See [Secrets in `docs/deployment.md`](docs/deployment.md#secrets-infisical).

## Checks and builds

```bash
npm run typecheck
npm run lint
npm run build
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
