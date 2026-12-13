import { env } from "cloudflare:workers"
import { notFound } from "@tanstack/react-router"
import { createMiddleware, createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import {
  enrollmentNeeded,
  hasFactor,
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
  // The catalog pages hide or disable what the role can't do; the server
  // refuses those calls anyway (catalog-access.ts).
  canWriteCatalog: hasPermission(context.staff.role, { catalog: ["write"] }),
  canReadStock: hasPermission(context.staff.role, { stock: ["read"] }),
  canWriteStock: hasPermission(context.staff.role, {
    catalog: ["write"],
    stock: ["write"],
  }),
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

/**
 * Where the signed-in person stands in the setup wizard. Only answers while no Owner
 * exists (the /setup route 404s otherwise), and returns only the stage:
 * - account: no Admin session yet
 * - enroll: signed in, no second factor enrolled
 * - verify: a factor is enrolled, but this session didn't prove it (e.g. a passkey
 *   was just added, or the email link signed them in): sign in again with it
 * - complete: this session proved a second factor
 */
export const getSetupStage = createServerFn({ method: "GET" }).handler(
  async () => {
    if (await hasOwner(env.DB)) throw notFound()
    const found = await getAuth().api.getSession({ headers: headers() })
    if (!found || found.session.app !== "admin") return "account" as const
    if (found.session.mfaPending === false) return "complete" as const
    return (await hasFactor(env.DB, found.user.id))
      ? ("verify" as const)
      : ("enroll" as const)
  }
)
