import { redirect } from "@tanstack/react-router"
import { createMiddleware } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { env } from "cloudflare:workers"
import { authenticateStaff } from "@workspace/catalog/auth"
import { staffAuth } from "./auth"

/**
 * The only server functions a Staff member with a one-time password may
 * call: the ones in this file, which the change-password screen needs.
 */
const PASSWORD_CHANGE_FILE = "src/server/own-account.ts"

/**
 * Registered globally in `src/start.ts`, so it runs before every Admin server
 * function. Without a Staff session the call is refused with a redirect to
 * sign-in (the handler never runs); a Staff member who still has a one-time
 * password is redirected to the change-password screen. Otherwise handlers
 * get the signed-in `context.staff`, the catalog commands as
 * `context.catalog` and Staff management as `context.staffAccounts`.
 */
export const staffOnly = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    const result = await authenticateStaff(
      staffAuth(),
      env.DB,
      getRequestHeaders(),
      {
        forPasswordChange: serverFnMeta.filename.endsWith(PASSWORD_CHANGE_FILE),
        images: env.IMAGES_BUCKET,
      }
    )
    if (!result.ok) {
      throw redirect({
        to:
          result.error.code === "password-change-required"
            ? "/change-password"
            : "/sign-in",
      })
    }
    return next({ context: result.value })
  }
)
