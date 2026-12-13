import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { catalogAccess } from "./catalog-access"
import { fulfilments, productStatuses } from "@workspace/catalog"

// Thin server functions: validate the input shape, then delegate to the
// catalog package, which owns every rule (prices, Stock, status changes).
// `context.catalog` comes from catalogAccess, which refuses the call unless
// the signed-in Staff member's role allows it (spec 0001).

const status = z.enum(productStatuses)

const productDetails = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string(),
})

export const listProducts = createServerFn({ method: "GET" })
  .middleware([catalogAccess("read")])
  .validator(z.object({ status: status.optional() }))
  .handler(({ context, data }) => context.catalog.listProducts(data))

export const getProduct = createServerFn({ method: "GET" })
  .middleware([catalogAccess("read")])
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.getProduct(data))

export const createProduct = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(productDetails)
  .handler(({ context, data }) => context.catalog.createProduct(data))

export const updateProduct = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(productDetails.extend({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.updateProduct(data))

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.deleteProduct(data))

export const changeProductStatus = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string(), status }))
  .handler(({ context, data }) => context.catalog.changeProductStatus(data))

export const updateVariant = createServerFn({ method: "POST" })
  .middleware([catalogAccess("stock")])
  .validator(
    z.object({
      id: z.string(),
      price: z.number(),
      compareAtPrice: z.number().nullable(),
      fulfilment: z.enum(fulfilments),
      stock: z.number().nullable(),
    })
  )
  .handler(({ context, data }) => context.catalog.updateVariant(data))

export const setVariantAvailability = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string(), available: z.boolean() }))
  .handler(({ context, data }) => context.catalog.setVariantAvailability(data))
