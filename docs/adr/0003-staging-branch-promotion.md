# Changes go feature → `staging` → `main`, with a separate staging Worker per app

Each app has two Workers: production (`storefront`, `backend`) and staging (`storefront-staging`, `backend-staging`). The staging Worker comes from a `staging` env in the same `cloudflare.config.ts`. Feature branches open PRs into the long-lived `staging` branch, and Workers Builds deploys that branch to the staging Workers. Promoting to production means merging `staging` into `main`, which deploys the production Workers. PR preview builds are turned on for the staging Workers only, so previews always use staging config and secrets. We chose a promotion branch over trunk-based deploys so that production only changes through an explicit merge, after the same code has run on staging. The cost is two merges per change, plus keeping `staging` and `main` from drifting.

## Considered Options

- **`main` deploys staging, a tag or manual hook deploys production**: one merge per change, but production releases are invisible in the branch history and Workers Builds has no first-class tag trigger.
- **No staging, PR previews only**: fewer Workers, but there is no long-lived environment for testing with stable data.
