// Applies the migration chain to a deployed environment's D1:
//
//   npm run db:migrate:remote -- --env staging
//
// It takes the database id from cloudflare-bindings.ts and runs
// `cf d1 migrations apply`, so it uses your `cf auth login`. Pass --dry-run to
// see the command without running it.
import { execFileSync } from "node:child_process"
import { parseArgs } from "node:util"
import { catalogResources } from "../cloudflare-bindings.ts"

const { values } = parseArgs({
  options: {
    env: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
})

const env = values.env
if (env !== "staging" && env !== "production") {
  console.error("Usage: npm run db:migrate:remote -- --env staging|production")
  process.exit(1)
}
const { database, databaseId } = catalogResources[env]
if (!databaseId) {
  console.error(
    `No D1 id for ${env} (${database}). Set it in packages/catalog/cloudflare-bindings.ts.`
  )
  process.exit(1)
}

const packageRoot = `${import.meta.dirname}/..`
execFileSync(
  `${packageRoot}/../../node_modules/.bin/cf`,
  [
    "d1",
    "migrations",
    "apply",
    databaseId,
    "--dir",
    "migrations",
    "--pattern",
    "migrations/*/migration.sql",
    ...(values["dry-run"] ? ["--dry-run"] : []),
  ],
  { cwd: packageRoot, stdio: "inherit" }
)
