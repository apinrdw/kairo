import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

// Thin server functions for Options, Option values and Variants: the catalog
// package owns every rule (Draft-only Options, never deleting a Published
// Option value, one Variant per combination). `context.catalog` comes from
// the global staffOnly middleware (src/start.ts).

const byId = z.object({ id: z.string() })

export const addOption = createServerFn({ method: "POST" })
  .validator(
    z.object({
      productId: z.string(),
      name: z.string(),
      values: z.array(z.string()),
    })
  )
  .handler(({ context, data }) => context.catalog.addOption(data))

export const removeOption = createServerFn({ method: "POST" })
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeOption(data))

export const reorderOptions = createServerFn({ method: "POST" })
  .validator(
    z.object({ productId: z.string(), optionIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.reorderOptions(data))

export const addOptionValue = createServerFn({ method: "POST" })
  .validator(z.object({ optionId: z.string(), label: z.string() }))
  .handler(({ context, data }) => context.catalog.addOptionValue(data))

export const removeOptionValue = createServerFn({ method: "POST" })
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeOptionValue(data))

export const reorderOptionValues = createServerFn({ method: "POST" })
  .validator(z.object({ optionId: z.string(), valueIds: z.array(z.string()) }))
  .handler(({ context, data }) => context.catalog.reorderOptionValues(data))

export const createVariant = createServerFn({ method: "POST" })
  .validator(
    z.object({ productId: z.string(), optionValueIds: z.array(z.string()) })
  )
  .handler(({ context, data }) => context.catalog.createVariant(data))

export const removeVariant = createServerFn({ method: "POST" })
  .validator(byId)
  .handler(({ context, data }) => context.catalog.removeVariant(data))
