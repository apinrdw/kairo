import { and, eq, sql } from "drizzle-orm"
import { imageColumns, requireBucket } from "./gallery"
import { readImageFormatOf } from "./image-format"
import { nextPosition, reorder, sameMembers } from "./positions"
import { productNotFound } from "./products"
import { fail, ok } from "./result"
import { productImages, products } from "./schema"
import type { CatalogDb } from "./db"
import type { ProductImage } from "./gallery"
import type { Result } from "./result"

/** The largest upload Staff can add: 10 MB. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export function imageCommands(db: CatalogDb, bucket: R2Bucket | undefined) {
  const imagesBucket = () => requireBucket(bucket)

  return {
    /**
     * Staff: add an image to the end of a Product's gallery. Only JPEG, PNG
     * and WebP files of 10 MB or less are accepted, judged by their bytes.
     * The original goes to R2 first, so no saved image lacks its file.
     */
    async addProductImage(input: {
      productId: string
      file: Blob
      alt?: string
    }): Promise<Result<ProductImage>> {
      if (input.file.size > MAX_IMAGE_BYTES) {
        return fail({
          code: "image-too-large",
          message: "Images can be 10 MB at most.",
        })
      }
      // Only the header is read here; the rest streams straight into R2.
      const format = await readImageFormatOf(input.file)
      if (!format) {
        return fail({
          code: "unsupported-image",
          message: "Upload a JPEG, PNG or WebP image.",
        })
      }

      const id = crypto.randomUUID()
      const image: ProductImage = {
        id,
        key: `products/${input.productId}/${id}.${format.extension}`,
        width: format.width,
        height: format.height,
        alt: input.alt?.trim() ?? "",
      }
      // R2 needs the length of a streamed body up front.
      const body = new FixedLengthStream(input.file.size)
      await Promise.all([
        input.file.stream().pipeTo(body.writable),
        imagesBucket().put(image.key, body.readable, {
          httpMetadata: { contentType: format.type },
        }),
      ])

      const inserted = await db
        .insert(productImages)
        .select(
          db
            .select({
              id: sql<string>`${image.id}`.as("id"),
              productId: products.id,
              key: sql<string>`${image.key}`.as("key"),
              width: sql<number>`${image.width}`.as("width"),
              height: sql<number>`${image.height}`.as("height"),
              alt: sql<string>`${image.alt}`.as("alt"),
              position: nextPosition(
                productImages,
                productImages.position,
                productImages.productId,
                input.productId
              ).as("position"),
            })
            .from(products)
            .where(eq(products.id, input.productId))
        )
        .returning({ id: productImages.id })
      if (inserted.length === 0) {
        await imagesBucket().delete(image.key)
        return productNotFound(input.productId)
      }
      return ok(image)
    },

    /** Staff: put a Product's images in this order (all of them). */
    async reorderProductImages(input: {
      productId: string
      imageIds: string[]
    }): Promise<Result<null>> {
      const ids = input.imageIds
      const reorderable = sameMembers(
        productImages,
        productImages.productId,
        input.productId,
        productImages.id,
        ids
      )
      const updated =
        new Set(ids).size === ids.length &&
        (await reorder(
          db,
          ids.map((id, position) =>
            db
              .update(productImages)
              .set({ position })
              .where(and(eq(productImages.id, id), reorderable))
              .returning({ id: productImages.id })
          )
        ))
      if (updated) return ok(null)

      const [product] = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, input.productId))
      if (!product) return productNotFound(input.productId)
      return fail({
        code: "invalid-image-order",
        message: "The gallery changed meanwhile. Reload and try again.",
      })
    },

    /** Staff: change an image's alt text. */
    async setProductImageAlt(input: {
      id: string
      alt: string
    }): Promise<Result<ProductImage>> {
      const [updated] = await db
        .update(productImages)
        .set({ alt: input.alt.trim() })
        .where(eq(productImages.id, input.id))
        .returning(imageColumns)
      return updated ? ok(updated) : imageNotFound(input.id)
    },

    /**
     * Staff: remove an image from its gallery and its original from R2.
     * Variants that showed it go back to showing no particular image.
     */
    async removeProductImage(input: { id: string }): Promise<Result<null>> {
      const [removed] = await db
        .delete(productImages)
        .where(eq(productImages.id, input.id))
        .returning({ key: productImages.key })
      if (!removed) return imageNotFound(input.id)
      await imagesBucket().delete(removed.key)
      return ok(null)
    },
  }
}

const imageNotFound = (id: string) =>
  fail({
    code: "image-not-found",
    id,
    message: "That image no longer exists.",
  })
