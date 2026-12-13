import { drizzle } from "drizzle-orm/d1"

// D1 has no interactive transactions (ADR 0004): never call db.transaction().
// Use db.batch() for writes that must commit together.
export const connect = (d1: D1Database) => drizzle(d1)

export type CatalogDb = ReturnType<typeof connect>
