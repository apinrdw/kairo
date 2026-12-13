import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

// Thin server functions: validate the input shape, then delegate to the
// catalog package, which owns every rule. Commands return a Result, so a
// domain error reaches the screen as data rather than as a thrown error.
// `context.catalog` comes from the global staffOnly middleware (src/start.ts),
// which refuses the call unless a Staff member is signed in.

export const listCategories = createServerFn({ method: "GET" }).handler(
  ({ context }) => context.catalog.listCategories()
)

export const createCategory = createServerFn({ method: "POST" })
  .validator(z.object({ name: z.string() }))
  .handler(({ context, data }) => context.catalog.createCategory(data))

export const renameCategory = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), name: z.string() }))
  .handler(({ context, data }) => context.catalog.renameCategory(data))

export const deleteCategory = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.deleteCategory(data))

export const listProductCategories = createServerFn({ method: "GET" })
  .validator(z.object({ productId: z.string() }))
  .handler(({ context, data }) => context.catalog.listProductCategories(data))

export const setProductCategories = createServerFn({ method: "POST" })
  .validator(
    z.object({ productId: z.string(), categoryIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.setProductCategories(data))
