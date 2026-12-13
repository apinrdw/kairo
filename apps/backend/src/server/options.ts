import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { catalogAccess } from "./catalog-access"

// Thin server functions for Options, Option values and Variants: the catalog
// package owns every rule (Draft-only Options, never deleting a Published
// Option value, one Variant per combination). `context.catalog` comes from
// catalogAccess, which checks the Staff role's permission (spec 0001).

const byId = z.object({ id: z.string() })

export const addOption = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(
    z.object({
      productId: z.string(),
      name: z.string(),
      values: z.array(z.string()),
    })
  )
  .handler(({ context, data }) => context.catalog.addOption(data))

export const removeOption = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeOption(data))

export const reorderOptions = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(
    z.object({ productId: z.string(), optionIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.reorderOptions(data))

export const addOptionValue = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ optionId: z.string(), label: z.string() }))
  .handler(({ context, data }) => context.catalog.addOptionValue(data))

export const removeOptionValue = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeOptionValue(data))

export const reorderOptionValues = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(z.object({ optionId: z.string(), valueIds: z.array(z.string()) }))
  .handler(({ context, data }) => context.catalog.reorderOptionValues(data))

export const createVariant = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(
    z.object({ productId: z.string(), optionValueIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.createVariant(data))

export const removeVariant = createServerFn({ method: "POST" })
  .middleware([catalogAccess("write")])
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeVariant(data))
