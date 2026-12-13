import type { Variant } from "./variants"

/** A Physical Variant whose Stock has run out. Digital Variants never are. */
export const isOutOfStock = (variant: Pick<Variant, "fulfilment" | "stock">) =>
  variant.fulfilment === "physical" && (variant.stock ?? 0) <= 0

/** A shopper could buy it now: available, priced and not out of Stock. */
export const isBuyable = (
  variant: Pick<Variant, "available" | "price" | "fulfilment" | "stock">
) => variant.available && variant.price !== null && !isOutOfStock(variant)

/**
 * The Sold out calculation: none of a Product's Variants can be bought,
 * because each is Unavailable or out of Stock.
 */
export const isSoldOut = (
  variants: Pick<Variant, "available" | "price" | "fulfilment" | "stock">[]
) => !variants.some(isBuyable)
