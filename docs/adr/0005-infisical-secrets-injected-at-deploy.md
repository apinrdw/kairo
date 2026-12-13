# Infisical holds the secrets, and each deploy uploads them with the Worker version

Infisical (project `kairo`, environments `dev`, `staging` and `prod`, one folder per app) is the single source of truth for secrets. The deploy scripts don't rely on secrets already stored on the Worker. They run `cf deploy` or `cf previews deploy` inside `infisical run` with `--secrets-file secrets.env`, so every version, Preview versions included, ships with the secrets current in Infisical at deploy time. Workers Builds logs in as a machine identity per environment, whose credentials are its only build secrets. We chose this because Previews don't inherit the parent Worker's secrets: a secret set once on `backend-staging` never reaches the PR Previews (ADR 0003) that we sign in to for review. Local dev reads the same values from a generated `.dev.vars` (`npm run env:pull`). Non-secret per-mode config (URLs, D1 ids, bucket names) stays in `cloudflare.config.ts`.

## Considered Options

- **Infisical's Cloudflare Workers Secret Sync**: pushes to a named Worker as soon as a value changes. But it needs one sync per Preview, so it can't cover throwaway PR Previews, and Infisical would hold a Cloudflare API token.
- **A local push script (`cf workers secrets bulk-edit`)**: simple, but every change needs a manual push. Previews would still need their own copy in Workers Builds, so there would be two copies to keep in step.

## Consequences

- **Don't set Worker secrets in the Cloudflare dashboard.** Change them in Infisical, then redeploy (retry the latest build). A secret set only on the Worker is not in Infisical, and the next deploy doesn't carry it.
- **Rotation takes a redeploy**, and deploys depend on Infisical being up.
- **A new secret is three edits**: add it to Infisical in every environment, list it in the app's `secrets.env`, and read it in the code. `scripts/infisical-run.sh` fails the deploy if a key in `secrets.env` has no value, so it can't ship empty.
- `@infisical/cli` is a pinned devDependency (like `cf`, ADR 0002), so local and Workers Builds deploys use the same CLI.
