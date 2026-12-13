import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"

export const getProductPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string }) => input)
  .handler(({ data }) => createCatalog(env.DB).getProductPage(data))
