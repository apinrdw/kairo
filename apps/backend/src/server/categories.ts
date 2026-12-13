import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { catalogAccess } from "./catalog-access"

// Thin server functions: validate the input shape, then delegate to the
// catalog package, which owns every rule. Commands return a Result, so a
// domain error reaches the screen as data rather than as a thrown error.
// `context.catalog` comes from catalogAccess, which refuses the call unless
// the signed-in Staff member's role allows it (spec 0001).

export const listCategories = createServerFn({ method: "GET" })
  .middleware([catalogAccess("read")])
  .handler(({ context }) => context.catalog.listCategories())

export const createCategory = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ name: z.string() }))
  .handler(({ context, data }) => context.catalog.createCategory(data))

export const renameCategory = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string(), name: z.string() }))
  .handler(({ context, data }) => context.catalog.renameCategory(data))

export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.catalog.deleteCategory(data))

export const listProductCategories = createServerFn({ method: "GET" })
  .middleware([catalogAccess("read")])
  .validator(z.object({ productId: z.string() }))
  .handler(({ context, data }) => context.catalog.listProductCategories(data))

export const setProductCategories = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(
    z.object({ productId: z.string(), categoryIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.setProductCategories(data))
