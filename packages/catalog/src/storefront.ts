import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { isOutOfStock, isSoldOut } from "./availability"
import { listCategories } from "./categories"
import { categoryPageQueries } from "./category-page"
import { connect } from "./db"
import { findImages } from "./gallery"
import { findOptions } from "./options"
import { products, variants } from "./schema"
import { findCombinations } from "./variants"
import type { CatalogDb } from "./db"
import type { ProductImage } from "./gallery"
import type { Option } from "./options"
import type { Fulfilment } from "./variants"

/**
 * A Variant as shoppers see it: only available Variants with a price
 * (Unavailable Variants are left out).
 */
export type PageVariant = {
  id: string
  price: number
  compareAtPrice: number | null
  fulfilment: Fulfilment
  /** A Physical Variant with no Stock: shown greyed out, can't be chosen. */
  outOfStock: boolean
  /** One value id per Option of the page, in Option order. */
  optionValueIds: string[]
  /** The gallery image to show when this Variant is picked, if any. */
  imageId: string | null
}

export type ProductPage = {
  slug: string
  name: string
  description: string
  /** True for an Archived Product: its page loads but it can't be bought. */
  unavailable: boolean
  /** Published, but every Variant is Unavailable or out of Stock. */
  soldOut: boolean
  /**
   * One picker per Option, in the order Staff chose, with only the values
   * some offered Variant has. Empty for a Product with no Options.
   */
  options: Option[]
  variants: PageVariant[]
  /** The gallery, in the order Staff chose. */
  images: ProductImage[]
}

export type { Category } from "./categories"
export type {
  CategoryPage,
  CategoryPageImage,
  CategoryPageProduct,
  CategorySort,
} from "./category-page"
export type { ProductImage } from "./gallery"
export type { Option, OptionValue } from "./options"

/**
 * The Storefront's read-only catalog: only what shoppers see, so no Staff
 * command ships in (or is reachable from) the Storefront (ADR 0001).
 * Create one per request: `createStorefrontCatalog(env.DB)`.
 */
export function createStorefrontCatalog(d1: D1Database) {
  return storefrontQueries(connect(d1))
}

export function storefrontQueries(db: CatalogDb) {
  return {
    /** Every Category, by name. */
    listCategories: () => listCategories(db),
    ...categoryPageQueries(db),
    /**
     * Storefront: a Product page by slug. Published and Archived Products
     * have one (Archived marked unavailable); a Draft is never found.
     */
    async getProductPage(input: { slug: string }): Promise<ProductPage | null> {
      const [product] = await db
        .select({
          id: products.id,
          slug: products.slug,
          name: products.name,
          description: products.description,
          status: products.status,
        })
        .from(products)
        .where(
          and(
            eq(products.slug, input.slug),
            inArray(products.status, ["published", "archived"])
          )
        )
      if (!product) return null

      const rows = await db
        .select({
          id: variants.id,
          price: variants.price,
          compareAtPrice: variants.compareAtPrice,
          fulfilment: variants.fulfilment,
          imageId: variants.imageId,
          stock: variants.stock,
          available: variants.available,
        })
        .from(variants)
        .where(
          and(
            eq(variants.productId, product.id),
            eq(variants.available, true),
            isNotNull(variants.price)
          )
        )
        .orderBy(asc(variants.createdAt), asc(variants.id))
      const [allOptions, combinations, images] = await Promise.all([
        findOptions(db, product.id),
        findCombinations(db, product.id),
        findImages(db, product.id),
      ])

      const offered: PageVariant[] = rows.flatMap(
        ({ price, stock, available: _, ...variant }) =>
          price === null
            ? []
            : [
                {
                  ...variant,
                  price,
                  outOfStock: isOutOfStock({ ...variant, stock }),
                  optionValueIds: combinations.get(variant.id) ?? [],
                },
              ]
      )
      const offeredValues = new Set(offered.flatMap((v) => v.optionValueIds))

      return {
        slug: product.slug,
        name: product.name,
        description: product.description,
        unavailable: product.status === "archived",
        soldOut: product.status === "published" && isSoldOut(rows),
        options: allOptions.map((option) => ({
          ...option,
          values: option.values.filter((value) => offeredValues.has(value.id)),
        })),
        variants: offered,
        images,
      }
    },
  }
}
