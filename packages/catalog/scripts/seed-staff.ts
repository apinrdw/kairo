// Creates a Staff account, e.g. the first one for a brand-new Admin:
//
//   npm run seed:staff -- --email ana@kairo.id --password '…' [--name Ana] [--env staging]
//
// Without --env it writes to the shared local D1 that `npm run dev` uses; with
// --env it writes to that environment's real D1 (an env in wrangler.jsonc,
// needs `wrangler login`). Apply the migrations to that database first.
//
// The email and password may come from STAFF_SEED_EMAIL and STAFF_SEED_PASSWORD
// instead, so Infisical can supply them without a password in shell history:
//
//   infisical run --env=staging --path=/backend -- npm run seed:staff -- --env staging
import { parseArgs } from "node:util"
import { getPlatformProxy } from "wrangler"
import { createStaffAuth, seedStaff } from "../src/auth"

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

const remote = values.env !== undefined
const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: `${import.meta.dirname}/../wrangler.jsonc`,
  environment: values.env,
  persist: { path: `${import.meta.dirname}/../../../.wrangler/state/v3` },
  remoteBindings: remote,
})

try {
  const auth = createStaffAuth(proxy.env.DB, {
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
    const where = remote ? `${values.env} (remote)` : "local"
    console.log(`Created Staff ${result.value.email} in the ${where} D1.`)
  }
} finally {
  await proxy.dispose()
}
