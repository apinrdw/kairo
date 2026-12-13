import { env } from "cloudflare:workers"
import { createStorefrontAuth } from "@workspace/auth/storefront"

let cache:
  { db: D1Database; auth: ReturnType<typeof createStorefrontAuth> } | undefined

/**
 * The Storefront's auth instance. D1 bindings exist only inside a request, so it is
 * built on first use and cached per isolate, keyed by the binding.
 */
export function getAuth() {
  if (cache?.db !== env.DB) {
    cache = { db: env.DB, auth: createStorefrontAuth(env) }
  }
  return cache.auth
}
