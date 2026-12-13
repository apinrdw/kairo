import { redirect } from "@tanstack/react-router"
import { createMiddleware } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { env } from "cloudflare:workers"
import { authenticateStaff } from "@workspace/catalog/auth"
import { staffAuth } from "./auth"

/**
 * Registered globally in `src/start.ts`, so it runs before every Admin server
 * function. Without a Staff session the call is refused with a redirect to
 * sign-in (the handler never runs); with one, handlers get the signed-in
 * `context.staff` and the catalog commands as `context.catalog`.
 */
export const staffOnly = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const result = await authenticateStaff(
      staffAuth(),
      env.DB,
      getRequestHeaders()
    )
    if (!result.ok) throw redirect({ to: "/sign-in" })
    return next({ context: result.value })
  }
)
