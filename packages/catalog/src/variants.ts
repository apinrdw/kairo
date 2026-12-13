import {
  and,
  asc,
  countDistinct,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/sqlite-core"
import { fail, ok } from "./result"
import {
  optionValues,
  productImages,
  options,
  products,
  variantOptionValues,
  variants,
} from "./schema"
import type { CatalogDb } from "./db"
import type { Result } from "./result"

export type Fulfilment = (typeof variants.$inferSelect)["fulfilment"]

export type Variant = {
  id: string
  /** Whole rupiah. Null only on a new Variant whose price Staff haven't set. */
  price: number | null
  /** Whole rupiah, always higher than the price. */
  compareAtPrice: number | null
  fulfilment: Fulfilment
  /** Physical Variants only; null for Digital ones. */
  stock: number | null
  available: boolean
  /** One Option value id per Option of its Product, in Option order. */
  optionValueIds: string[]
  /** The Product image shown when this Variant is picked, if any. */
  imageId: string | null
}

export type VariantPricing = {
  price: number
  compareAtPrice: number | null
  fulfilment: Fulfilment
  stock: number | null
}

const variantColumns = {
  id: variants.id,
  price: variants.price,
  compareAtPrice: variants.compareAtPrice,
  fulfilment: variants.fulfilment,
  stock: variants.stock,
  available: variants.available,
  imageId: variants.imageId,
}

export async function findVariants(
  db: CatalogDb,
  productId: string
): Promise<Variant[]> {
  const [rows, combinations] = await Promise.all([
    db
      .select(variantColumns)
      .from(variants)
      .where(eq(variants.productId, productId))
      .orderBy(asc(variants.createdAt), asc(variants.id)),
    findCombinations(db, productId),
  ])
  return rows.map((row) => ({
    ...row,
    optionValueIds: combinations.get(row.id) ?? [],
  }))
}

/** Each Variant's Option value ids of one Product, in Option order. */
export async function findCombinations(
  db: CatalogDb,
  productId: string
): Promise<Map<string, string[]>> {
  const rows = await db
    .select({
      variantId: variantOptionValues.variantId,
      optionValueId: variantOptionValues.optionValueId,
    })
    .from(variantOptionValues)
    .innerJoin(options, eq(options.id, variantOptionValues.optionId))
    .where(eq(options.productId, productId))
    .orderBy(asc(options.position), asc(options.id))

  const combinations = new Map<string, string[]>()
  for (const row of rows) {
    const ids = combinations.get(row.variantId) ?? []
    ids.push(row.optionValueId)
    combinations.set(row.variantId, ids)
  }
  return combinations
}

/** A Variant's combination as stored: its value ids sorted, comma-joined. */
const optionKey = (optionValueIds: string[]) =>
  [...optionValueIds].sort().join(",")

export function variantCommands(db: CatalogDb) {
  return {
    /**
     * Staff: create a Variant for one combination of Option values, exactly
     * one value per Option of its Product, unless a Variant already has that
     * combination. It starts Physical, with no price yet and no Stock.
     */
    async createVariant(input: {
      productId: string
      optionValueIds: string[]
    }): Promise<Result<Variant>> {
      const ids = [...new Set(input.optionValueIds)]
      const variantId = crypto.randomUUID()
      const key = optionKey(ids)

      // Both rules sit inside the statements (ADR 0002): the values must
      // cover every Option of the Product once, and the unique
      // (productId, optionKey) index refuses a taken combination.
      const optionCount = db
        .select({ count: sql<number>`count(*)` })
        .from(options)
        .where(eq(options.productId, products.id))
      const coveredOptions = db
        .select({ count: countDistinct(optionValues.optionId) })
        .from(optionValues)
        .innerJoin(options, eq(options.id, optionValues.optionId))
        .where(
          and(eq(options.productId, products.id), inArray(optionValues.id, ids))
        )
      const [inserted] = await db.batch([
        db
          .insert(variants)
          .select(
            db
              .select({
                id: sql<string>`${variantId}`.as("id"),
                productId: products.id,
                stock: sql<number>`0`.as("stock"),
                optionKey: sql<string>`${key}`.as("optionKey"),
                createdAt: sql<number>`${Date.now()}`.as("createdAt"),
              })
              .from(products)
              .where(
                and(
                  eq(products.id, input.productId),
                  sql`(${optionCount}) = ${ids.length}`,
                  sql`(${coveredOptions}) = ${ids.length}`
                )
              )
          )
          .onConflictDoNothing()
          .returning({ id: variants.id }),
        db.insert(variantOptionValues).select(
          db
            .select({
              variantId: variants.id,
              optionId: optionValues.optionId,
              optionValueId: optionValues.id,
            })
            .from(optionValues)
            .innerJoin(variants, eq(variants.id, variantId))
            .where(inArray(optionValues.id, ids))
        ),
      ])
      if (inserted.length > 0) {
        const created = (await findVariants(db, input.productId)).find(
          (variant) => variant.id === variantId
        )
        if (created) return ok(created)
      }

      const [existing] = await db
        .select({ id: products.id, taken: variants.id })
        .from(products)
        .leftJoin(
          variants,
          and(eq(variants.productId, products.id), eq(variants.optionKey, key))
        )
        .where(eq(products.id, input.productId))
      if (!existing) {
        return fail({
          code: "product-not-found",
          id: input.productId,
          message: "That Product no longer exists.",
        })
      }
      if (existing.taken) {
        return fail({
          code: "combination-taken",
          message: "Another Variant already has that combination.",
        })
      }
      return fail({
        code: "invalid-combination",
        message: "Choose exactly one value for each Option of the Product.",
      })
    },

    /**
     * Staff: remove a Variant from a Product that is Draft and has never
     * been Published. A Product always keeps at least one Variant.
     */
    async removeVariant(input: { id: string }): Promise<Result<null>> {
      const other = alias(variants, "other")
      const [deleted] = await db
        .delete(variants)
        .where(
          and(
            eq(variants.id, input.id),
            exists(
              db
                .select({ id: products.id })
                .from(products)
                .where(
                  and(
                    eq(products.id, variants.productId),
                    eq(products.status, "draft"),
                    isNull(products.publishedAt)
                  )
                )
            ),
            exists(
              db
                .select({ id: other.id })
                .from(other)
                .where(
                  and(
                    eq(other.productId, variants.productId),
                    ne(other.id, variants.id)
                  )
                )
            )
          )
        )
        .returning({ id: variants.id })
      if (deleted) return ok(null)

      const [found] = await db
        .select({
          productId: products.id,
          status: products.status,
          publishedAt: products.publishedAt,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(eq(variants.id, input.id))
      if (!found) return variantNotFound(input.id)
      if (found.status !== "draft" || found.publishedAt) {
        return fail({
          code: "variants-locked",
          productId: found.productId,
          message:
            "Variants can't be removed once the Product has been Published.",
        })
      }
      return fail({
        code: "last-variant",
        message: "That would remove the Product's last Variant.",
      })
    },

    /** Staff: set a Variant's price, Compare-at price, fulfilment and Stock. */
    async updateVariant(
      input: VariantPricing & { id: string }
    ): Promise<Result<Variant>> {
      const pricing = checkPricing(input)
      if (!pricing.ok) return pricing
      return setVariant(input.id, pricing.value)
    },

    /**
     * Staff: show one of the Product's images when this Variant is picked,
     * or none (`imageId: null`). An image of another Product is refused.
     */
    async setVariantImage(input: {
      id: string
      imageId: string | null
    }): Promise<Result<Variant>> {
      const { imageId } = input
      const [updated] = await db
        .update(variants)
        .set({ imageId })
        .where(
          and(
            eq(variants.id, input.id),
            imageId === null
              ? undefined
              : exists(
                  db
                    .select({ id: productImages.id })
                    .from(productImages)
                    .where(
                      and(
                        eq(productImages.id, imageId),
                        eq(productImages.productId, variants.productId)
                      )
                    )
                )
          )
        )
        .returning({ ...variantColumns, productId: variants.productId })
      if (updated) return withCombination(updated)

      const [found] = await db
        .select({ id: variants.id })
        .from(variants)
        .where(eq(variants.id, input.id))
      if (!found) return variantNotFound(input.id)
      return fail({
        code: "image-not-of-product",
        message: "Choose one of this Product's images.",
      })
    },

    /**
     * Staff: make a Variant Unavailable, or available again, without
     * touching its Product's status. Making the last buyable Variant of a
     * Published Product Unavailable is allowed: the Product is then Sold out.
     */
    setVariantAvailability(input: {
      id: string
      available: boolean
    }): Promise<Result<Variant>> {
      return setVariant(input.id, { available: input.available })
    },
  }

  async function setVariant(
    id: string,
    values: Partial<typeof variants.$inferInsert>
  ): Promise<Result<Variant>> {
    const [updated] = await db
      .update(variants)
      .set(values)
      .where(eq(variants.id, id))
      .returning({ ...variantColumns, productId: variants.productId })
    return updated ? withCombination(updated) : variantNotFound(id)
  }

  async function withCombination({
    productId,
    ...variant
  }: Omit<Variant, "optionValueIds"> & { productId: string }): Promise<
    Result<Variant>
  > {
    const combinations = await findCombinations(db, productId)
    return ok({
      ...variant,
      optionValueIds: combinations.get(variant.id) ?? [],
    })
  }
}

const variantNotFound = (id: string) =>
  fail({
    code: "variant-not-found",
    id,
    message: "That Variant no longer exists.",
  })

const isWholeAmount = (n: number) => Number.isSafeInteger(n) && n >= 0

function checkPricing(input: VariantPricing): Result<VariantPricing> {
  const { price, compareAtPrice, fulfilment, stock } = input
  if (
    !isWholeAmount(price) ||
    (compareAtPrice !== null && !isWholeAmount(compareAtPrice))
  ) {
    return fail({
      code: "invalid-price",
      message: "Prices are whole rupiah, zero or more.",
    })
  }
  if (compareAtPrice !== null && compareAtPrice <= price) {
    return fail({
      code: "compare-at-price-not-higher",
      message: "The Compare-at price must be higher than the price.",
    })
  }
  if (fulfilment === "digital" && stock !== null) {
    return fail({
      code: "stock-not-allowed",
      message: "A Digital Variant has no Stock.",
    })
  }
  if (fulfilment === "physical" && stock === null) {
    return fail({
      code: "stock-required",
      message: "A Physical Variant needs its Stock.",
    })
  }
  if (stock !== null && !isWholeAmount(stock)) {
    return fail({
      code: "invalid-stock",
      message: "Stock is a whole number, zero or more.",
    })
  }
  return ok({ price, compareAtPrice, fulfilment, stock })
}
