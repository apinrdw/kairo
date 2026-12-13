import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"
import type { CategorySort } from "@workspace/catalog"

export const listCategories = createServerFn({ method: "GET" }).handler(() =>
  createCatalog(env.DB).listCategories()
)

export const getCategoryPage = createServerFn({ method: "GET" })
  .validator((input: { slug: string; sort: CategorySort }) => input)
  .handler(({ data }) => createCatalog(env.DB).getCategoryPage(data))
