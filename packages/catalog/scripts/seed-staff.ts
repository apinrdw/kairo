// Creates a Staff account, e.g. the first one for a brand-new Admin:
//
//   npm run seed:staff -- --email ana@kairo.id --password '…' [--name Ana] [--env staging]
//
// Without --env it writes to the shared local D1 that `npm run dev` uses. With
// --env staging it writes to that environment's real D1 (the id in
// cloudflare-bindings.ts) through the cf CLI, so it needs `cf auth login`.
// Apply the migrations to that database first.
//
// The email and password may come from STAFF_SEED_EMAIL and STAFF_SEED_PASSWORD
// instead, so Infisical can supply them without a password in shell history:
//
//   infisical run --env=staging --path=/backend -- npm run seed:staff -- --env staging
import { parseArgs } from "node:util"
import { getPlatformProxy } from "wrangler"
import { catalogResources } from "../cloudflare-bindings"
import { createStaffAuth, seedStaff } from "../src/auth"
import { cfD1 } from "./cf-d1"

const { values } = parseArgs({
  options: {
    email: { type: "string", default: process.env.STAFF_SEED_EMAIL },
    password: { type: "string", default: process.env.STAFF_SEED_PASSWORD },
    name: { type: "string" },
    env: { type: "string" },
  },
})

if (!values.email || !values.password) {
  console.error(
    "Usage: npm run seed:staff -- --email <email> --password <password> [--name <name>] [--env staging]\n" +
      "(or set STAFF_SEED_EMAIL and STAFF_SEED_PASSWORD)"
  )
  process.exit(1)
}

/** The D1 to seed: the local one, or a deployed environment's through cf. */
async function database() {
  if (values.env === undefined) {
    const proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: `${import.meta.dirname}/../wrangler.jsonc`,
      persist: { path: `${import.meta.dirname}/../../../.wrangler/state/v3` },
    })
    return { db: proxy.env.DB, where: "local", dispose: () => proxy.dispose() }
  }
  const env = values.env
  const resources =
    env === "staging" || env === "production"
      ? catalogResources[env]
      : undefined
  if (!resources?.databaseId) {
    console.error(
      `No D1 id for --env ${env}. Set it in packages/catalog/cloudflare-bindings.ts.`
    )
    process.exit(1)
  }
  return {
    db: cfD1(resources.databaseId),
    where: `${env} (${resources.database})`,
    dispose: async () => {},
  }
}

const { db, where, dispose } = await database()
try {
  const auth = createStaffAuth(db, {
    // The seed only hashes a password; it never signs a session cookie.
    secret: "seed-command-does-not-sign-session-cookies",
    baseURL: "http://localhost:3001",
  })
  const result = await seedStaff(auth, {
    email: values.email,
    password: values.password,
    name: values.name ?? values.email.split("@")[0] ?? values.email,
  })
  if (!result.ok) {
    console.error(result.error.message)
    process.exitCode = 1
  } else {
    console.log(`Created Staff ${result.value.email} in the ${where} D1.`)
  }
} finally {
  await dispose()
}
