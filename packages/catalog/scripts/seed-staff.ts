// Creates a Staff account, e.g. the first one for a brand-new Admin:
//
//   npm run seed:staff -- --email ana@kairo.id --password '…' [--name Ana] [--remote]
//
// Without --remote it writes to the shared local D1 that `npm run dev` uses;
// with --remote it writes to the real D1 (needs `wrangler login`). Apply the
// migrations to that database first.
import { parseArgs } from "node:util"
import { getPlatformProxy } from "wrangler"
import { createStaffAuth, seedStaff } from "../src/auth"

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    password: { type: "string" },
    name: { type: "string" },
    remote: { type: "boolean", default: false },
  },
})

if (!values.email || !values.password) {
  console.error(
    "Usage: npm run seed:staff -- --email <email> --password <password> [--name <name>] [--remote]"
  )
  process.exit(1)
}

const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: `${import.meta.dirname}/../wrangler.jsonc`,
  // `remote` environment in wrangler.jsonc binds the real D1.
  environment: values.remote ? "remote" : undefined,
  persist: { path: `${import.meta.dirname}/../../../.wrangler/state/v3` },
  remoteBindings: values.remote,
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
    const where = values.remote ? "remote" : "local"
    console.log(`Created Staff ${result.value.email} in the ${where} D1.`)
  }
} finally {
  await proxy.dispose()
}
