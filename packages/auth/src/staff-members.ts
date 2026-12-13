import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthEndpoint,
  sessionMiddleware,
} from "better-auth/api"
import * as z from "zod"
import { isStaffRole } from "./access"
import type { StaffRole } from "./access"
import { requireStaff } from "./staff-endpoint"

const STAFF_ROLES = ["owner", "manager", "support"] as const

/**
 * SQL condition, true while an Account whose current role is bound at `param` may lose it without
 * leaving zero Owners. Checked inside the UPDATE itself, so two Owners demoting each
 * other at once can't both succeed: D1 runs the statements one after the other.
 */
const keepsAnOwner = (param: string) =>
  `(${param} <> 'owner' OR (SELECT count(*) FROM user WHERE role = 'owner') > 1)`

/** The Staff member a change targets; 404 when the Account holds no Staff role. */
async function findStaffMember(db: D1Database, userId: string) {
  const row = await db
    .prepare("SELECT email, role FROM user WHERE id = ?")
    .bind(userId)
    .first<{ email: string; role: string | null }>()
  if (!row || !isStaffRole(row.role)) {
    throw new APIError("NOT_FOUND", {
      code: "NOT_STAFF",
      message: "This person isn't a Staff member.",
    })
  }
  return { email: row.email, role: row.role }
}

/**
 * Why a guarded UPDATE changed no row: the Account is the last Owner, it stopped being
 * Staff, or its role changed since it was read.
 */
async function refusal(db: D1Database, userId: string, role: StaffRole) {
  const now = await findStaffMember(db, userId)
  if (now.role === "owner" && role === "owner") {
    return new APIError("CONFLICT", {
      code: "LAST_OWNER",
      message:
        "The last Owner can't be demoted or removed. Make someone else an Owner first.",
    })
  }
  return new APIError("CONFLICT", {
    code: "STAFF_CHANGED",
    message: "This Staff member changed in the meantime. Reload and try again.",
  })
}

/**
 * Staff management, under /api/auth/staff/members (spec 0001, "Staff management").
 * Owners only, with a session younger than 10 minutes. Neither change may leave zero
 * Owners, and each writes exactly one audit event in the same D1 batch.
 */
export function staffMembersPlugin({ db }: { db: D1Database }) {
  return {
    id: "kairo-staff-members",
    endpoints: {
      changeStaffRole: createAuthEndpoint(
        "/staff/members/change-role",
        {
          method: "POST",
          body: z.object({ userId: z.string(), role: z.enum(STAFF_ROLES) }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const owner = requireStaff(
            ctx.context.session,
            { staff: ["change-role"] },
            { fresh: true }
          )
          const { userId, role } = ctx.body
          const member = await findStaffMember(db, userId)
          // Nothing changes, so nothing is recorded.
          if (member.role === role) return ctx.json({ role })
          const now = Date.now()
          const [changed] = await db.batch([
            db
              .prepare(
                `UPDATE user SET role = ?1, updated_at = ?4
                 WHERE id = ?2 AND role = ?3 AND ${keepsAnOwner("?3")}`
              )
              .bind(role, userId, member.role, now),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?1, ?2, 'role.changed', ?3, ?4, ?5 WHERE changes() = 1`
              )
              .bind(
                crypto.randomUUID(),
                owner.user.id,
                userId,
                member.email,
                JSON.stringify({ from: member.role, to: role })
              ),
          ])
          if (changed.meta.changes !== 1) {
            throw await refusal(db, userId, member.role)
          }
          return ctx.json({ role })
        }
      ),

      /**
       * Takes the Staff role away and ends the person's Admin sessions. The Account
       * stays (a Customer), and so do its Storefront sessions.
       */
      removeStaffMember: createAuthEndpoint(
        "/staff/members/remove",
        {
          method: "POST",
          body: z.object({ userId: z.string() }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const owner = requireStaff(
            ctx.context.session,
            { staff: ["remove"] },
            { fresh: true }
          )
          const { userId } = ctx.body
          const member = await findStaffMember(db, userId)
          const [removed] = await db.batch([
            db
              .prepare(
                `UPDATE user SET role = NULL, updated_at = ?3
                 WHERE id = ?1 AND role = ?2 AND ${keepsAnOwner("?2")}`
              )
              .bind(userId, member.role, Date.now()),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?1, ?2, 'staff.removed', ?3, ?4, ?5 WHERE changes() = 1`
              )
              .bind(
                crypto.randomUUID(),
                owner.user.id,
                userId,
                member.email,
                JSON.stringify({ role: member.role })
              ),
            // The subquery runs once, so this deletes only if the event was written.
            db
              .prepare(
                `DELETE FROM session WHERE app = 'admin'
                 AND user_id = (SELECT ?1 WHERE changes() = 1)`
              )
              .bind(userId),
          ])
          if (removed.meta.changes !== 1) {
            throw await refusal(db, userId, member.role)
          }
          return ctx.json({ userId })
        }
      ),

      /**
       * Deletes another Staff member's TOTP secret, backup codes and Admin passkeys, and
       * ends their Admin sessions. With no factor left, their next Admin sign-in gives a
       * pending session that can only enroll one (factorManagementGuard).
       */
      resetStaffFactors: createAuthEndpoint(
        "/staff/members/reset-factors",
        {
          method: "POST",
          body: z.object({ userId: z.string() }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const owner = requireStaff(
            ctx.context.session,
            { staff: ["reset-factors"] },
            { fresh: true }
          )
          const { userId } = ctx.body
          if (userId === owner.user.id) {
            throw new APIError("FORBIDDEN", {
              code: "OWN_FACTORS",
              message:
                "You can't reset your own second factors. Ask another Owner.",
            })
          }
          const member = await findStaffMember(db, userId)
          const eventId = crypto.randomUUID()
          // Every deletion runs only once the event exists, so a reset is recorded
          // exactly when it happens: never if the person stopped being Staff meanwhile.
          const recorded =
            "EXISTS (SELECT 1 FROM staff_audit_event WHERE id = ?2)"
          const [cleared] = await db.batch([
            db
              .prepare(
                `UPDATE user SET two_factor_enabled = 0, updated_at = ?3
                 WHERE id = ?1 AND role = ?2`
              )
              .bind(userId, member.role, Date.now()),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?1, ?2, 'factors.reset', ?3, ?4, ?5 WHERE changes() = 1`
              )
              .bind(
                eventId,
                owner.user.id,
                userId,
                member.email,
                JSON.stringify({ role: member.role })
              ),
            ...["two_factor", "admin_passkey"].map((table) =>
              db
                .prepare(
                  `DELETE FROM ${table} WHERE user_id = ?1 AND ${recorded}`
                )
                .bind(userId, eventId)
            ),
            db
              .prepare(
                `DELETE FROM session WHERE app = 'admin' AND user_id = ?1 AND ${recorded}`
              )
              .bind(userId, eventId),
          ])
          if (cleared.meta.changes !== 1) {
            throw await refusal(db, userId, member.role)
          }
          return ctx.json({ userId })
        }
      ),
    },
  } satisfies BetterAuthPlugin
}
