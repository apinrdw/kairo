import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"

export const listCategories = createServerFn({ method: "GET" }).handler(() =>
  createCatalog(env.DB).listCategories()
)
