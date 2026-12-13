import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

// Staff management. `context.staffAccounts` comes from the global staffOnly
// middleware and acts as the signed-in Staff member through Better Auth's
// admin plugin; it returns Results like the catalog commands.

export const listStaff = createServerFn({ method: "GET" }).handler(
  ({ context }) => context.staffAccounts.listStaff()
)

export const addStaff = createServerFn({ method: "POST" })
  .validator(
    z.object({ name: z.string(), email: z.string(), password: z.string() })
  )
  .handler(({ context, data }) => context.staffAccounts.addStaff(data))

export const removeStaff = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(({ context, data }) => context.staffAccounts.removeStaff(data))
