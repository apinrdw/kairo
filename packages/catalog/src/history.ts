import { and, eq, isNull } from "drizzle-orm"
import { products } from "./schema"

/**
 * Inside a statement that joins `products`: the Product is Draft and has
 * never been Published, so nothing about it can be in anyone's history yet.
 */
export const neverPublishedDraft = and(
  eq(products.status, "draft"),
  isNull(products.publishedAt)
)
