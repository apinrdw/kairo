import { categoryCommands } from "./categories"
import { connect } from "./db"
import { imageCommands } from "./images"
import { optionCommands } from "./options"
import { productCommands } from "./products"
import { fulfilments, productStatuses } from "./schema"
import { storefrontQueries } from "./storefront"
import { variantCommands } from "./variants"

export type { Category } from "./categories"
export type {
  CategoryPage,
  CategoryPageImage,
  CategoryPageProduct,
  CategorySort,
} from "./category-page"
export type { ProductImage } from "./gallery"
export type { Option, OptionValue } from "./options"
export type { Product, ProductDetail } from "./products"
export type { ProductStatus } from "./schema"
export type { PageVariant, ProductPage } from "./storefront"
export type { Fulfilment, Variant, VariantPricing } from "./variants"
export type { DomainError, Result } from "./result"

/** Every Product status and fulfilment, e.g. for validating server input. */
export { fulfilments, productStatuses }

/**
 * The catalog domain: every command and query both apps use.
 * Create one per request from the bindings:
 * `createCatalog(env.DB, env.IMAGES_BUCKET)`. Without the R2 bucket,
 * everything works except the commands that change images.
 */
export function createCatalog(d1: D1Database, images?: R2Bucket) {
  const db = connect(d1)
  return {
    ...categoryCommands(db),
    ...imageCommands(db, images),
    ...productCommands(db, images),
    ...optionCommands(db),
    ...variantCommands(db),
    ...storefrontQueries(db),
  }
}

export type Catalog = ReturnType<typeof createCatalog>
