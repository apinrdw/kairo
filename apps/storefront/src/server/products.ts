import { createServerFn } from "@tanstack/react-start"
import { imageDelivery } from "@workspace/catalog/image-delivery"
import { env } from "cloudflare:workers"
import { createStorefrontCatalog } from "@workspace/catalog/storefront"

export const getProductPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string }) => input)
  .handler(async ({ data }) => {
    const page = await createStorefrontCatalog(env.DB).getProductPage(data)
    return (
      page && {
        ...page,
        imageDelivery: imageDelivery(env, { local: import.meta.env.DEV }),
      }
    )
  })
