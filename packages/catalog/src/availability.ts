import type { Variant } from "./variants"

/** What decides whether a Variant can be bought now. */
export type VariantForSale = Pick<
  Variant,
  "available" | "price" | "fulfilment" | "stock"
>

/** A Physical Variant whose Stock has run out. Digital Variants never are. */
export const isOutOfStock = (variant: Pick<Variant, "fulfilment" | "stock">) =>
  variant.fulfilment === "physical" && (variant.stock ?? 0) <= 0

/** A shopper could buy it now: available, priced and not out of Stock. */
export const isBuyable = (variant: VariantForSale) =>
  variant.available && variant.price !== null && !isOutOfStock(variant)

/**
 * The Sold out calculation: none of a Product's Variants can be bought,
 * because each is Unavailable or out of Stock.
 */
export const isSoldOut = (variants: VariantForSale[]) =>
  !variants.some(isBuyable)
