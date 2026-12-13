import { drizzle } from "drizzle-orm/d1"
import * as schema from "./schema"

export { schema }

/** Drizzle client for the shared Kairo D1 database. Build it per request: D1 bindings exist only inside one. */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema })
}
