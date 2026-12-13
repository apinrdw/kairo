import { hasPermission, isStaffRole } from "./access"
import type { Permission, StaffRole } from "./access"
import type { AdminAuth } from "./admin"
import { hasFactor } from "./factor-guard"

/** Sensitive Staff actions need a session younger than this (spec 0001, "Fresh session"). */
export const FRESH_AGE_SECONDS = 10 * 60

/** A signed-in Admin session and its Account, as Better Auth returns them. */
export type Session = NonNullable<
  Awaited<ReturnType<AdminAuth["api"]["getSession"]>>
>

/**
 * signed-out: no Admin session (none, expired, or one the Storefront created).
 * second-factor-required: signed in, but no second factor verified for this session.
 * no-access: the Account holds no Staff role.
 * forbidden: the Staff role lacks the permission.
 * stale-session: a sensitive action, and the session is older than 10 minutes.
 */
export type StaffDenial =
  | "signed-out"
  | "second-factor-required"
  | "no-access"
  | "forbidden"
  | "stale-session"

/** The parts of a loaded session the Staff check reads. */
export type SignedIn = {
  session: { app?: unknown; mfaPending?: unknown; createdAt: Date | string }
  user: { id: string; role?: unknown }
}

export type StaffVerdict<TSession extends SignedIn> =
  | {
      ok: true
      role: StaffRole
      user: TSession["user"]
      session: TSession["session"]
    }
  | { ok: false; reason: StaffDenial }

export type StaffAccess = StaffVerdict<Session>

export interface StaffCheckOptions {
  /** Also require a session younger than 10 minutes (invite, change role, remove...). */
  fresh?: boolean
}

/**
 * The Staff rules applied to a session Better Auth already loaded. `staffAccess` uses
 * it for requests; Admin auth endpoints use it on `ctx.context.session`.
 */
export function staffVerdict<TSession extends SignedIn>(
  found: TSession | null | undefined,
  permission?: Permission,
  options: StaffCheckOptions = {}
): StaffVerdict<TSession> {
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
  const age = Date.now() - new Date(session.createdAt).getTime()
  if (options.fresh && !(age < FRESH_AGE_SECONDS * 1000)) {
    return { ok: false, reason: "stale-session" }
  }
  return { ok: true, role: user.role, user, session }
}

/**
 * The one Staff check every Admin request goes through (spec 0001, "Enforcement").
 * Pass the request headers; `permission` is checked against the Staff role.
 */
export async function staffAccess(
  auth: AdminAuth,
  headers: Headers,
  permission?: Permission,
  options?: StaffCheckOptions
): Promise<StaffAccess> {
  const found = await auth.api.getSession({ headers })
  return staffVerdict(found, permission, options)
}

/**
 * Whether the signed-in Staff member must enroll a second factor before the Admin lets
 * them in: an Admin session that proved no factor, for an Account that has none (new
 * Staff, or after an Owner reset their factors). `hasPassword` says whether enrolling
 * TOTP asks for the password (Google-only Accounts have none). Null otherwise.
 */
export async function enrollmentNeeded(
  auth: AdminAuth,
  db: D1Database,
  headers: Headers
) {
  const found = await auth.api.getSession({ headers })
  const verdict = staffVerdict(found)
  if (!found || verdict.ok || verdict.reason !== "second-factor-required") {
    return null
  }
  if (await hasFactor(db, found.user.id)) return null
  const accounts = await auth.api.listUserAccounts({ headers })
  return { hasPassword: accounts.some((a) => a.providerId === "credential") }
}

export { hasFactor } from "./factor-guard"
export { hasOwner } from "./setup"
export { hasPermission } from "./access"
export { listAuditEvents } from "./audit"
export { listPendingInvitations } from "./pending-invitations"
export { listStaffMembers } from "./staff-list"
export type { StaffMember } from "./staff-list"
export type { PendingInvitation } from "./pending-invitations"
export type {
  AuditAction,
  AuditEvent,
  AuditPage,
  AuditPerson,
  Json,
} from "./audit"
export type { Permission, StaffRole } from "./access"
