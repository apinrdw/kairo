import { env } from "cloudflare:workers"
import { createStaffAuth } from "@workspace/catalog/auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"

// BETTER_AUTH_SECRET is a Worker secret (set outside the config) and
// BETTER_AUTH_URL is set per mode in cloudflare.config.ts. In `vite dev`
// both fall back to local values; a production build without them fails.
const vars = env as unknown as {
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
}

function required(name: string, value: string | undefined, devValue: string) {
  if (value) return value
  if (import.meta.env.DEV) return devValue
  throw new Error(`${name} is not set for the Admin Worker.`)
}

/** Better Auth for this request's Worker, with TanStack Start cookie support. */
export const staffAuth = () =>
  createStaffAuth(env.DB, {
    secret: required(
      "BETTER_AUTH_SECRET",
      vars.BETTER_AUTH_SECRET,
      "kairo-local-dev-secret-never-used-in-production"
    ),
    baseURL: required(
      "BETTER_AUTH_URL",
      vars.BETTER_AUTH_URL,
      "http://localhost:3001"
    ),
    plugins: [tanstackStartCookies()],
  })
