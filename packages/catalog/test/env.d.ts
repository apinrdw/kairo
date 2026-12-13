import type { D1Migration } from "cloudflare:test"

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database
      IMAGES_BUCKET: R2Bucket
      TEST_MIGRATIONS: D1Migration[]
    }
  }
}
