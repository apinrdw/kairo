import { asc, eq } from "drizzle-orm"
import { fail, ok } from "./result"
import { variants } from "./schema"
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
}

export function findVariants(
  db: CatalogDb,
  productId: string
): Promise<Variant[]> {
  return db
    .select(variantColumns)
    .from(variants)
    .where(eq(variants.productId, productId))
    .orderBy(asc(variants.createdAt), asc(variants.id))
}

export function variantCommands(db: CatalogDb) {
  return {
    /** Staff: set a Variant's price, Compare-at price, fulfilment and Stock. */
    async updateVariant(
      input: VariantPricing & { id: string }
    ): Promise<Result<Variant>> {
      const pricing = checkPricing(input)
      if (!pricing.ok) return pricing

      const [updated] = await db
        .update(variants)
        .set(pricing.value)
        .where(eq(variants.id, input.id))
        .returning(variantColumns)
      return updated
        ? ok(updated)
        : fail({
            code: "variant-not-found",
            id: input.id,
            message: "That Variant no longer exists.",
          })
    },
  }
}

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
