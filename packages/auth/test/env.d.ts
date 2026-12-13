import type { D1Migration } from "cloudflare:test"

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database
      BETTER_AUTH_SECRET: string
      GOOGLE_CLIENT_ID: string
      GOOGLE_CLIENT_SECRET: string
      TEST_MIGRATIONS: Array<D1Migration>
    }
  }
}
