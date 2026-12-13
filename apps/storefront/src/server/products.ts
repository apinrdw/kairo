import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createStorefrontCatalog } from "@workspace/catalog/storefront"
import { imageDelivery } from "./image-delivery"

export const getProductPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string }) => input)
  .handler(async ({ data }) => {
    const page = await createStorefrontCatalog(env.DB).getProductPage(data)
    return page && { ...page, imageDelivery: imageDelivery() }
  })
