import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"
import { z } from "zod"

// Thin server functions: validate the input shape, then delegate to the
// catalog package, which owns every rule (prices, Stock, status changes).
// TODO(#25): require a signed-in Staff member once sign-in exists.

const catalog = () => createCatalog(env.DB)

const status = z.enum(["draft", "published", "archived"])

const productDetails = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string(),
})

export const listProducts = createServerFn({ method: "GET" })
  .validator(z.object({ status: status.optional() }))
  .handler(({ data }) => catalog().listProducts(data))

export const getProduct = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(({ data }) => catalog().getProduct(data))

export const createProduct = createServerFn({ method: "POST" })
  .validator(productDetails)
  .handler(({ data }) => catalog().createProduct(data))

export const updateProduct = createServerFn({ method: "POST" })
  .validator(productDetails.extend({ id: z.string() }))
  .handler(({ data }) => catalog().updateProduct(data))

export const changeProductStatus = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), status }))
  .handler(({ data }) => catalog().changeProductStatus(data))

export const updateVariant = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string(),
      price: z.number(),
      compareAtPrice: z.number().nullable(),
      fulfilment: z.enum(["physical", "digital"]),
      stock: z.number().nullable(),
    })
  )
  .handler(({ data }) => catalog().updateVariant(data))
