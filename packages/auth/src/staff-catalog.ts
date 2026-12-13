import { createCatalog } from "@workspace/catalog"
import type { ProductDetail, Result, Variant } from "@workspace/catalog"
import { hasPermission } from "./access"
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

/** A Variant as the Admin shows it: no `stock` key unless the role has `stock: read`. */
export type StaffVariant = Omit<Variant, "stock"> &
  Partial<Pick<Variant, "stock">>

/** A Product page in the Admin, with Stock left out for roles without `stock: read`. */
export type StaffProductDetail = Omit<ProductDetail, "variants"> & {
  variants: StaffVariant[]
}

const withoutStock = ({ stock: _hidden, ...variant }: Variant): StaffVariant =>
  variant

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
  const catalog = createCatalog(bindings.DB, bindings.IMAGES_BUCKET)
  const seesStock = hasPermission(access.role, { stock: ["read"] })
  return {
    ok: true as const,
    staff: { id, name, email, role: access.role },
    catalog: {
      ...catalog,
      // Stock is stripped here, server-side, for roles without `stock: read`
      // (Support). getProduct is the only `read` call that returns Variants;
      // the commands that return one need `catalog: write`, and every role
      // with that also has `stock: read` (access.ts).
      async getProduct(input: {
        id: string
      }): Promise<Result<StaffProductDetail>> {
        const product = await catalog.getProduct(input)
        if (!product.ok || seesStock) return product
        const value: StaffProductDetail = {
          ...product.value,
          variants: product.value.variants.map(withoutStock),
        }
        return { ...product, value }
      },
    },
  }
}
