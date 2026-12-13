import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

// The signed-in Staff member's own account. staffOnly (src/start.ts) lets a
// Staff member who still has a one-time password call only the functions in
// this file, so keep anything else out of it.

/**
 * The signed-in Staff member. Calling it without a session redirects to
 * sign-in; the root route's beforeLoad uses that to guard every Admin page.
 */
export const getSignedInStaff = createServerFn({ method: "GET" }).handler(
  ({ context }) => context.staff
)

export const changeOwnPassword = createServerFn({ method: "POST" })
  .validator(z.object({ currentPassword: z.string(), newPassword: z.string() }))
  .handler(({ context, data }) => context.staffAccounts.changeOwnPassword(data))
