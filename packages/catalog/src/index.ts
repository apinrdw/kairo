import { categoryCommands } from "./categories"
import { connect } from "./db"
import { listingCommands } from "./listings"
import { optionCommands } from "./options"
import { productCommands } from "./products"
import { storefrontQueries } from "./storefront"
import { variantCommands } from "./variants"

export type { Category } from "./categories"
export type { CategoryPage, CategorySort, ListingEntry } from "./listings"
export type { Option, OptionValue } from "./options"
export type { Product, ProductDetail } from "./products"
export type { ProductStatus } from "./schema"
export type { PageVariant, ProductPage } from "./storefront"
export type { Fulfilment, Variant, VariantPricing } from "./variants"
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
    ...optionCommands(db),
    ...variantCommands(db),
    ...storefrontQueries(db),
    ...listingCommands(db),
  }
}

export type Catalog = ReturnType<typeof createCatalog>
