import { hasPermission, isStaffRole } from "./access"
import type { Permission, StaffRole } from "./access"
import type { AdminAuth } from "./admin"

/** A signed-in Admin session and its Account, as Better Auth returns them. */
export type Session = NonNullable<
  Awaited<ReturnType<AdminAuth["api"]["getSession"]>>
>

export type StaffAccess =
  | {
      ok: true
      role: StaffRole
      user: Session["user"]
      session: Session["session"]
    }
  | {
      ok: false
      /**
       * signed-out: no Admin session (none, expired, or one the Storefront created).
       * second-factor-required: signed in, but no TOTP code verified for this session.
       * no-access: the Account holds no Staff role.
       * forbidden: the Staff role lacks the permission.
       */
      reason:
        "signed-out" | "second-factor-required" | "no-access" | "forbidden"
    }

/**
 * The one Staff check every Admin request goes through (spec 0001, "Enforcement").
 * Pass the request headers; `permission` is checked against the Staff role.
 */
export async function staffAccess(
  auth: AdminAuth,
  headers: Headers,
  permission?: Permission
): Promise<StaffAccess> {
  const found = await auth.api.getSession({ headers })
  // Both apps sign cookies with the same secret, so a Storefront token replayed under
  // the Admin cookie name verifies; the session's app tag is what rejects it.
  if (!found || found.session.app !== "admin") {
    return { ok: false, reason: "signed-out" }
  }
  const { session, user } = found
  if (!isStaffRole(user.role)) return { ok: false, reason: "no-access" }
  if (session.mfaPending !== false) {
    return { ok: false, reason: "second-factor-required" }
  }
  if (permission && !hasPermission(user.role, permission)) {
    return { ok: false, reason: "forbidden" }
  }
  return { ok: true, role: user.role, user, session }
}

export { hasOwner } from "./setup"
export { hasPermission } from "./access"
export { listAuditEvents } from "./audit"
export type { AuditEvent, AuditPage, AuditPerson, Json } from "./audit"
export type { Permission, StaffRole } from "./access"
