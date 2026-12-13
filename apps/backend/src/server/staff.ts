import { env } from "cloudflare:workers"
import { createMiddleware, createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import {
  enrollmentNeeded,
  hasOwner,
  hasPermission,
  staffAccess,
} from "@workspace/auth/staff"
import type { Permission, StaffCheckOptions } from "@workspace/auth/staff"
import { getAuth } from "./auth"

const headers = () => new Headers(getRequestHeaders())

/**
 * The Staff check as server-function middleware. Every Admin server function that
 * reads or changes data is built from `staffFn` (or adds `requireStaff(permission)`),
 * so a missing session, a Storefront session, a missing second factor or an Account
 * without a Staff role never reaches the handler. The UI only hides controls.
 * Sensitive actions pass `{ fresh: true }` (a sign-in from the last 10 minutes).
 */
export const requireStaff = (
  permission?: Permission,
  options?: StaffCheckOptions
) =>
  createMiddleware({ type: "function" }).server(async ({ next }) => {
    const access = await staffAccess(getAuth(), headers(), permission, options)
    if (!access.ok) throw new Error(`Admin access denied: ${access.reason}`)
    return next({
      context: {
        staff: {
          id: access.user.id,
          name: access.user.name,
          email: access.user.email,
          role: access.role,
        },
        session: access.session,
      },
    })
  })

const staffFn = createServerFn().middleware([requireStaff()])

/** Who is signed in to the Admin, for the page header, and which pages to link. */
export const getStaffMember = staffFn.handler(({ context }) => ({
  ...context.staff,
  canReadAudit: hasPermission(context.staff.role, { audit: ["read"] }),
  canManageStaff: hasPermission(context.staff.role, { staff: ["invite"] }),
}))

/**
 * What the root route needs to route a request: whether the setup wizard is open,
 * and the Staff check's verdict. Returns no Account data.
 */
export const getAdminGate = createServerFn({ method: "GET" }).handler(
  async () => {
    if (!(await hasOwner(env.DB))) {
      return { setupOpen: true, access: "signed-out" } as const
    }
    const access = await staffAccess(getAuth(), headers())
    return {
      setupOpen: false,
      access: access.ok ? "ok" : access.reason,
    } as const
  }
)

/**
 * For the sign-in page: `{ hasPassword }` when the signed-in Staff member has no second
 * factor (new, or reset by an Owner) and must enroll one now; null otherwise.
 */
export const getEnrollment = createServerFn({ method: "GET" }).handler(() =>
  enrollmentNeeded(getAuth(), env.DB, headers())
)

/** Ends the Admin session (used when an Account without a Staff role signs in). */
export const signOutOfAdmin = createServerFn({ method: "POST" }).handler(
  async () => {
    await getAuth().api.signOut({ headers: headers() })
  }
)

/**
 * Where the signed-in person stands in the setup wizard. Only answers while no Owner
 * exists (the /setup route 404s otherwise), and returns only booleans.
 */
export const getSetupStage = createServerFn({ method: "GET" }).handler(
  async () => {
    if (await hasOwner(env.DB)) throw new Error("Setup is complete")
    const found = await getAuth().api.getSession({ headers: headers() })
    if (!found || found.session.app !== "admin") return "account" as const
    return found.user.twoFactorEnabled
      ? ("complete" as const)
      : ("enroll" as const)
  }
)
