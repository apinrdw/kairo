import { createServerFn } from "@tanstack/react-start"
import { imageDelivery } from "@workspace/catalog/image-delivery"
import { env } from "cloudflare:workers"
import { createStorefrontCatalog } from "@workspace/catalog/storefront"
import type { CategorySort } from "@workspace/catalog/storefront"

export const listCategories = createServerFn({ method: "GET" }).handler(() =>
  createStorefrontCatalog(env.DB).listCategories()
)

export const getCategoryPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string; sort: CategorySort }) => input)
  .handler(async ({ data }) => {
    const page = await createStorefrontCatalog(env.DB).getCategoryPage(data)
    return (
      page && {
        ...page,
        imageDelivery: imageDelivery(env, { local: import.meta.env.DEV }),
      }
    )
  })
