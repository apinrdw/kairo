import { env } from "cloudflare:workers"
import { createStaffAuth } from "@workspace/catalog/auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"

// BETTER_AUTH_SECRET comes from Infisical: deploys upload it with each version
// and `vite dev` reads it from .dev.vars (`npm run env:pull`). BETTER_AUTH_URL
// and BETTER_AUTH_ALLOWED_HOSTS are set per mode in cloudflare.config.ts.
const vars = env as unknown as {
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
  BETTER_AUTH_ALLOWED_HOSTS?: string
}

function required(name: string, value: string | undefined) {
  if (value) return value
  const hint = import.meta.env.DEV ? " Run `npm run env:pull`." : ""
  throw new Error(`${name} is not set for the Admin Worker.${hint}`)
}

/**
 * One fixed URL, or, where Previews serve the Admin from other hosts
 * (staging), the request's host if it is on the allowlist.
 */
function baseURL() {
  const url = required("BETTER_AUTH_URL", vars.BETTER_AUTH_URL)
  const allowedHosts = vars.BETTER_AUTH_ALLOWED_HOSTS?.split(",")
    .map((host) => host.trim())
    .filter(Boolean)
  if (!allowedHosts?.length) return url
  return { allowedHosts, protocol: "https" as const, fallback: url }
}

/** Better Auth for this request's Worker, with TanStack Start cookie support. */
export const staffAuth = () =>
  createStaffAuth(env.DB, {
    secret: required("BETTER_AUTH_SECRET", vars.BETTER_AUTH_SECRET),
    baseURL: baseURL(),
    plugins: [tanstackStartCookies()],
  })
