import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"
import { imageDelivery } from "./image-delivery"

export const getProductPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string }) => input)
  .handler(async ({ data }) => {
    const page = await createCatalog(env.DB).getProductPage(data)
    return page && { ...page, imageDelivery: imageDelivery() }
  })
