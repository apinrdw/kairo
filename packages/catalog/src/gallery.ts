import { asc, eq } from "drizzle-orm"
import { productImages } from "./schema"
import type { CatalogDb } from "./db"

/** One image of a Product's gallery. Only the original is stored, in R2. */
export type ProductImage = {
  id: string
  /** The R2 object key; turn it into a URL with `imageUrl`. */
  key: string
  width: number
  height: number
  alt: string
}

export const imageColumns = {
  id: productImages.id,
  key: productImages.key,
  width: productImages.width,
  height: productImages.height,
  alt: productImages.alt,
}

/** A Product's images in gallery order. */
export function findImages(
  db: CatalogDb,
  productId: string
): Promise<ProductImage[]> {
  return db
    .select(imageColumns)
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .orderBy(asc(productImages.position), asc(productImages.id))
}

/** The R2 bucket, which only the commands that change images need. */
export function requireBucket(bucket: R2Bucket | undefined): R2Bucket {
  if (!bucket) {
    throw new Error("Pass the R2 bucket to createCatalog to change images.")
  }
  return bucket
}
