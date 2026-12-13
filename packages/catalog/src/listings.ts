import { and, asc, eq, exists, inArray, isNotNull, sql } from "drizzle-orm"
import { isBuyable, isSoldOut } from "./availability"
import { productNotFound } from "./products"
import { ok } from "./result"
import { imageColumns } from "./gallery"
import {
  categories,
  productCategories,
  productImages,
  products,
  variants,
} from "./schema"
import type { Category } from "./categories"
import type { CatalogDb } from "./db"
import type { ProductImage } from "./gallery"
import type { Result } from "./result"

export function listingCommands(db: CatalogDb) {
  function findProductCategories(productId: string): Promise<Category[]> {
    return db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
      })
      .from(productCategories)
      .innerJoin(categories, eq(categories.id, productCategories.categoryId))
      .where(eq(productCategories.productId, productId))
      .orderBy(asc(categories.name))
  }

  /** The first gallery image of each Published Product in a Category. */
  async function firstImages(categoryId: string) {
    const rows = await db
      .select({ productId: productImages.productId, ...imageColumns })
      .from(productImages)
      .innerJoin(
        productCategories,
        eq(productCategories.productId, productImages.productId)
      )
      .innerJoin(products, eq(products.id, productImages.productId))
      .where(
        and(
          eq(productCategories.categoryId, categoryId),
          eq(products.status, "published")
        )
      )
      .orderBy(asc(productImages.position), asc(productImages.id))
    const first = new Map<string, ListingImage>()
    for (const { productId, id: _, ...image } of rows) {
      if (!first.has(productId)) first.set(productId, image)
    }
    return first
  }

  return {
    /**
     * Staff: set the Categories a Product is in, replacing the old set.
     * Unknown Category ids are skipped.
     */
    async setProductCategories(input: {
      productId: string
      categoryIds: string[]
    }): Promise<Result<Category[]>> {
      const product = db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, input.productId))

      // One batch (ADR 0002): the new set is inserted only while the
      // Product exists, so a deleted Product leaves no rows behind.
      const [found] = await db.batch([
        product,
        db
          .delete(productCategories)
          .where(eq(productCategories.productId, input.productId)),
        db
          .insert(productCategories)
          .select(
            db
              .select({
                productId: sql<string>`${input.productId}`.as("productId"),
                categoryId: categories.id,
              })
              .from(categories)
              .where(
                and(inArray(categories.id, input.categoryIds), exists(product))
              )
          )
          .onConflictDoNothing(),
      ])
      if (found.length === 0) return productNotFound(input.productId)
      return ok(await findProductCategories(input.productId))
    },

    /** Admin: the Categories a Product is in, by name. */
    listProductCategories(input: { productId: string }): Promise<Category[]> {
      return findProductCategories(input.productId)
    },

    /**
     * Storefront: a Category with its Published Products, sorted. Draft and
     * Archived Products are left out. Null for an unknown Category.
     */
    async getCategoryPage(input: {
      slug: string
      sort?: CategorySort
    }): Promise<CategoryPage | null> {
      const [category] = await db
        .select({
          id: categories.id,
          slug: categories.slug,
          name: categories.name,
        })
        .from(categories)
        .where(eq(categories.slug, input.slug))
      if (!category) return null

      // One row per priced Variant of each Published Product in the
      // Category, Unavailable ones included (they count towards Sold out).
      const rows = await db
        .select({
          productId: products.id,
          slug: products.slug,
          name: products.name,
          publishedAt: products.publishedAt,
          price: variants.price,
          compareAtPrice: variants.compareAtPrice,
          fulfilment: variants.fulfilment,
          stock: variants.stock,
          available: variants.available,
        })
        .from(productCategories)
        .innerJoin(products, eq(products.id, productCategories.productId))
        .innerJoin(variants, eq(variants.productId, products.id))
        .where(
          and(
            eq(productCategories.categoryId, category.id),
            eq(products.status, "published"),
            isNotNull(variants.price)
          )
        )
        .orderBy(asc(variants.createdAt), asc(variants.id))

      const entries = groupBy(rows, (row) => row.productId).flatMap(
        (priced) => {
          const lowest = lowestBuyable(priced)
          const first = priced.at(0)
          return lowest && first
            ? [
                {
                  productId: first.productId,
                  slug: first.slug,
                  name: first.name,
                  publishedAt: first.publishedAt?.getTime() ?? 0,
                  ...lowest,
                  soldOut: isSoldOut(priced),
                },
              ]
            : []
        }
      )
      const compare = compareBy[input.sort ?? "newest"]
      // Sold out entries come last in every sort order.
      entries.sort(
        (a, b) => Number(a.soldOut) - Number(b.soldOut) || compare(a, b)
      )
      const thumbnails = await firstImages(category.id)

      return {
        category,
        products: entries.map(({ publishedAt: _, productId, ...entry }) => ({
          ...entry,
          image: thumbnails.get(productId) ?? null,
        })),
      }
    },
  }
}

export type CategorySort = "newest" | "price-asc" | "price-desc"

/** One Product as a Category page lists it. */
export type ListingEntry = {
  slug: string
  name: string
  /** The lowest price the Product can be bought at, in whole rupiah. */
  price: number
  /** The Compare-at price of the Variant with that price, if it has one. */
  compareAtPrice: number | null
  /** The first gallery image, shown as a thumbnail; null without images. */
  image: ListingImage | null
  /** Every Variant is Unavailable or out of Stock. Sold out entries come last. */
  soldOut: boolean
}

export type ListingImage = Omit<ProductImage, "id">

export type CategoryPage = { category: Category; products: ListingEntry[] }

type PricedVariant = {
  price: number | null
  compareAtPrice: number | null
  fulfilment: "physical" | "digital"
  stock: number | null
  available: boolean
}

/**
 * The cheapest Variant a shopper can buy now (available, priced, not out of
 * Stock). For a Sold out Product the cheapest available Variant stands in,
 * else the cheapest of all, so the entry still shows a price. Ties keep the
 * earliest Variant.
 */
function lowestBuyable(
  priced: PricedVariant[]
): { price: number; compareAtPrice: number | null } | undefined {
  const buyable = priced.filter(isBuyable)
  const available = priced.filter((variant) => variant.available)
  const candidates = [buyable, available, priced].find((set) => set.length)
  let lowest: { price: number; compareAtPrice: number | null } | undefined
  for (const { price, compareAtPrice } of candidates ?? []) {
    if (price !== null && (!lowest || price < lowest.price)) {
      lowest = { price, compareAtPrice }
    }
  }
  return lowest
}

type Sortable = { name: string; price: number; publishedAt: number }

const byName = (a: Sortable, b: Sortable) => a.name.localeCompare(b.name)

const compareBy: Record<CategorySort, (a: Sortable, b: Sortable) => number> = {
  newest: (a, b) => b.publishedAt - a.publishedAt || byName(a, b),
  "price-asc": (a, b) => a.price - b.price || byName(a, b),
  "price-desc": (a, b) => b.price - a.price || byName(a, b),
}

function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return [...groups.values()]
}
