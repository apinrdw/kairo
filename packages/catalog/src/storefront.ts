import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { products, variants } from "./schema"
import type { CatalogDb } from "./db"
import type { Fulfilment } from "./variants"

/** A Variant as shoppers see it: only available Variants with a price. */
export type PageVariant = {
  id: string
  price: number
  compareAtPrice: number | null
  fulfilment: Fulfilment
}

export type ProductPage = {
  slug: string
  name: string
  description: string
  /** True for an Archived Product: its page loads but it can't be bought. */
  unavailable: boolean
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

      const offered = await db
        .select({
          id: variants.id,
          price: variants.price,
          compareAtPrice: variants.compareAtPrice,
          fulfilment: variants.fulfilment,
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

      return {
        slug: product.slug,
        name: product.name,
        description: product.description,
        unavailable: product.status === "archived",
        variants: offered.flatMap(({ price, ...variant }) =>
          price === null ? [] : [{ ...variant, price }]
        ),
      }
    },
  }
}
