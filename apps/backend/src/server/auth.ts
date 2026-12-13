import { env } from "cloudflare:workers"
import { createAdminAuth } from "@workspace/auth/admin"

let cache:
  { db: D1Database; auth: ReturnType<typeof createAdminAuth> } | undefined

/**
 * The Admin's auth instance. D1 bindings exist only inside a request, so it is
 * built on first use and cached per isolate, keyed by the binding.
 */
export function getAuth() {
  if (cache?.db !== env.DB) {
    cache = { db: env.DB, auth: createAdminAuth(env) }
  }
  return cache.auth
}
