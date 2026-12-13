import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { createCatalog } from "@workspace/catalog"
import { z } from "zod"

// Thin server functions: validate the input shape, then delegate to the
// catalog package, which owns every rule. Commands return a Result, so a
// domain error reaches the screen as data rather than as a thrown error.
// TODO(#25): require a signed-in Staff member once sign-in exists.

const catalog = () => createCatalog(env.DB)

export const listCategories = createServerFn({ method: "GET" }).handler(() =>
  catalog().listCategories()
)

export const createCategory = createServerFn({ method: "POST" })
  .validator(z.object({ name: z.string() }))
  .handler(({ data }) => catalog().createCategory(data))

export const renameCategory = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), name: z.string() }))
  .handler(({ data }) => catalog().renameCategory(data))

export const deleteCategory = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(({ data }) => catalog().deleteCategory(data))
