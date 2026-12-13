import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { isOutOfStock, isSoldOut } from "./availability"
import { findOptions } from "./options"
import { products, variants } from "./schema"
import { findCombinations } from "./variants"
import type { CatalogDb } from "./db"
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
}

export function storefrontQueries(db: CatalogDb) {
  return {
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
      const [allOptions, combinations] = await Promise.all([
        findOptions(db, product.id),
        findCombinations(db, product.id),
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
      }
    },
  }
}
