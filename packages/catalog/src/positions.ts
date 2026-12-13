import { and, inArray, sql } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core"
import type { CatalogDb } from "./db"

// Shared by everything Staff put in order: Options, Option values, images.

/** Inside a statement: one past the last position of the rows under `parentId`. */
export const nextPosition = (
  table: SQLiteTable,
  position: SQLiteColumn,
  parent: SQLiteColumn,
  parentId: string
) =>
  sql<number>`(select coalesce(max(${position}), -1) + 1 from ${table} where ${parent} = ${parentId})`

/**
 * Inside a statement: the rows of `table` under `parentId` are exactly
 * `ids`. Every reorder statement carries it, so a stale or partial order
 * changes nothing at all (ADR 0002).
 */
export function sameMembers(
  table: SQLiteTable,
  parent: SQLiteColumn,
  parentId: string,
  id: SQLiteColumn,
  ids: string[]
) {
  return and(
    sql`(select count(*) from ${table} where ${parent} = ${parentId}) = ${ids.length}`,
    sql`(select count(*) from ${table} where ${parent} = ${parentId} and ${inArray(id, ids)}) = ${ids.length}`
  )
}

/** Runs the guarded position updates in one batch; true if they all went through. */
export async function reorder<TStatement extends BatchItem<"sqlite">>(
  db: CatalogDb,
  statements: TStatement[]
): Promise<boolean> {
  const [first, ...rest] = statements
  if (!first) return false
  const results: unknown[] = await db.batch([first, ...rest])
  return results.every((rows) => Array.isArray(rows) && rows.length > 0)
}
