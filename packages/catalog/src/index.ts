import { categoryCommands } from "./categories"
import { connect } from "./db"
import { productCommands } from "./products"

export type { Category } from "./categories"
export type {
  Fulfilment,
  Product,
  ProductDetail,
  ProductStatus,
  Variant,
} from "./products"
export type { DomainError, Result } from "./result"

/**
 * The catalog domain: every command and query both apps use.
 * Create one per request from the D1 binding: `createCatalog(env.DB)`.
 */
export function createCatalog(d1: D1Database) {
  const db = connect(d1)
  return {
    ...categoryCommands(db),
    ...productCommands(db),
  }
}

export type Catalog = ReturnType<typeof createCatalog>
