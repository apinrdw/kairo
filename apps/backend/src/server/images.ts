import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { imageDelivery } from "@workspace/catalog/image-delivery"
import { z } from "zod"
import { catalogAccess } from "./catalog-access"

// Thin server functions for Product images: the catalog package checks the
// file (JPEG, PNG or WebP, 10 MB at most), writes it to R2 through the
// binding and owns the rules. `context.catalog` comes from catalogAccess.

/** Where Admin pages load images from (local R2 in dev). */
export const getImageDelivery = createServerFn({ method: "GET" })
  .middleware([catalogAccess("read")])
  .handler(() => imageDelivery(env, { local: import.meta.env.DEV }))

export const addProductImage = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator((form: FormData) => {
    if (!(form instanceof FormData)) throw new Error("Expected a form.")
    const productId = form.get("productId")
    const file = form.get("file")
    const alt = form.get("alt")
    if (typeof productId !== "string" || !(file instanceof File)) {
      throw new Error("Choose an image to upload.")
    }
    return { productId, file, alt: typeof alt === "string" ? alt : "" }
  })
  .handler(({ context, data }) => context.catalog.addProductImage(data))

export const reorderProductImages = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ productId: z.string(), imageIds: z.array(z.string()) }))
  .handler(({ context, data }) => context.catalog.reorderProductImages(data))

export const setProductImageAlt = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string(), alt: z.string() }))
  .handler(({ context, data }) => context.catalog.setProductImageAlt(data))

export const removeProductImage = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.removeProductImage(data))

export const setVariantImage = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string(), imageId: z.string().nullable() }))
  .handler(({ context, data }) => context.catalog.setVariantImage(data))
