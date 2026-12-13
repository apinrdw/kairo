import { createCatalog } from "@workspace/catalog"
import type { Permission } from "./access"
import type { AdminAuth } from "./admin"
import { staffAccess } from "./staff"

/**
 * What an Admin catalog call does, which picks the permission it needs:
 * read (lists, Product pages), write (any other change) or stock (a change that
 * can set a Variant's Stock, which spec 0001 guards with `stock: write` too).
 */
export type CatalogNeed = "read" | "write" | "stock"

const permissions: Record<CatalogNeed, Permission> = {
  read: { catalog: ["read"] },
  write: { catalog: ["write"] },
  stock: { catalog: ["write"], stock: ["write"] },
}

/**
 * The catalog commands for the signed-in Staff member, handed out only after the
 * Staff check passes with the permission `need` asks for (spec 0001, "Staff roles
 * and permissions"). Every Admin catalog server function gets its catalog here.
 */
export async function staffCatalog(
  auth: AdminAuth,
  headers: Headers,
  need: CatalogNeed,
  bindings: { DB: D1Database; IMAGES_BUCKET?: R2Bucket }
) {
  const access = await staffAccess(auth, headers, permissions[need])
  if (!access.ok) return access
  const { id, name, email } = access.user
  return {
    ok: true as const,
    staff: { id, name, email, role: access.role },
    catalog: createCatalog(bindings.DB, bindings.IMAGES_BUCKET),
  }
}
