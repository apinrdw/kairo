import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthEndpoint,
  sessionMiddleware,
} from "better-auth/api"
import * as z from "zod"
import { staffInvitationEmail } from "@workspace/email"
import type { EmailSender } from "@workspace/email"
import type { Permission } from "./access"
import { hasFactor } from "./factor-guard"
import { createPasswordAccount } from "./new-account"
import { staffVerdict } from "./staff"
import type { StaffCheckOptions, StaffDenial } from "./staff"

const DAY = 24 * 60 * 60 * 1000
const INVITATION_LIFETIME = 7 * DAY
const STAFF_ROLES = ["owner", "manager", "support"] as const

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  )
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** 32 random bytes, base64url: the secret part of the emailed link. */
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "")
}

interface InvitationRow {
  id: string
  email: string
  role: string
  expires_at: number
  accepted_at: number | null
  revoked_at: number | null
}

type InvitationStatus = "pending" | "accepted" | "revoked" | "expired"

function statusOf(row: InvitationRow, now = Date.now()): InvitationStatus {
  if (row.accepted_at !== null) return "accepted"
  if (row.revoked_at !== null) return "revoked"
  if (row.expires_at <= now) return "expired"
  return "pending"
}

const NOT_PENDING: Record<
  Exclude<InvitationStatus, "pending">,
  { code: string; message: string }
> = {
  accepted: {
    code: "INVITATION_USED",
    message: "This invitation has already been used.",
  },
  revoked: {
    code: "INVITATION_REVOKED",
    message: "This invitation was revoked. Ask an Owner for a new one.",
  },
  expired: {
    code: "INVITATION_EXPIRED",
    message: "This invitation has expired. Ask an Owner for a new one.",
  },
}

/** The invitation behind an emailed token; 404 when there is none. */
async function findInvitation(db: D1Database, token: string) {
  const row = await db
    .prepare(
      "SELECT id, email, role, expires_at, accepted_at, revoked_at FROM staff_invitation WHERE token_hash = ?"
    )
    .bind(await sha256Hex(token))
    .first<InvitationRow>()
  if (!row) {
    throw new APIError("NOT_FOUND", {
      code: "INVITATION_NOT_FOUND",
      message: "This invitation link isn't valid.",
    })
  }
  return row
}

/** Throws the matching error unless the invitation can still be accepted. */
function assertPending(row: InvitationRow) {
  const status = statusOf(row)
  if (status !== "pending") {
    throw new APIError("GONE", NOT_PENDING[status])
  }
}

const DENIALS: Record<
  StaffDenial,
  { status: "UNAUTHORIZED" | "FORBIDDEN"; message: string }
> = {
  "signed-out": { status: "UNAUTHORIZED", message: "Sign in to the Admin." },
  "second-factor-required": {
    status: "FORBIDDEN",
    message: "Verify your second factor first.",
  },
  "no-access": { status: "FORBIDDEN", message: "You have no Admin access." },
  forbidden: { status: "FORBIDDEN", message: "Your Staff role can't do this." },
  "stale-session": {
    status: "FORBIDDEN",
    message:
      "Sign in again to do this (your sign-in is older than 10 minutes).",
  },
}

type SessionContext = Parameters<typeof staffVerdict>[0]

/** The Staff check inside an auth endpoint; throws an APIError with the denial as `code`. */
function requireStaff(
  found: SessionContext,
  permission: Permission,
  options?: StaffCheckOptions
) {
  const access = staffVerdict(found, permission, options)
  if (!access.ok) {
    const { status, message } = DENIALS[access.reason]
    throw new APIError(status, {
      code: access.reason.toUpperCase().replaceAll("-", "_"),
      message,
    })
  }
  return access
}

/**
 * Staff invitations, under /api/auth/staff/invitations (spec 0001, "Staff invitations").
 *
 * Send (Owner, fresh session) → the invitee opens /invitations/<token> → signs in or
 * signs up there → enrolls TOTP → accept, which turns the role on. Only the token's
 * SHA-256 hash is stored. Each send, accept and revoke writes one audit event.
 */
export function invitationsPlugin({
  db,
  appUrl,
  sendEmail,
}: {
  db: D1Database
  /** The Admin's origin, for the emailed link. */
  appUrl: string
  sendEmail: EmailSender
}) {
  return {
    id: "kairo-invitations",
    endpoints: {
      sendInvitation: createAuthEndpoint(
        "/staff/invitations/send",
        {
          method: "POST",
          body: z.object({ email: z.email(), role: z.enum(STAFF_ROLES) }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const owner = requireStaff(
            ctx.context.session,
            { staff: ["invite"] },
            { fresh: true }
          )
          const email = ctx.body.email.toLowerCase()
          const { role } = ctx.body
          const existing = await db
            .prepare("SELECT role FROM user WHERE email = ?")
            .bind(email)
            .first<{ role: string | null }>()
          if (existing?.role) {
            throw new APIError("CONFLICT", {
              code: "ALREADY_STAFF",
              message: "This person is already a Staff member.",
            })
          }
          const id = crypto.randomUUID()
          const token = newToken()
          const now = Date.now()
          const expiresAt = now + INVITATION_LIFETIME
          // One batch: inviting the same email again revokes its pending invitation.
          await db.batch([
            db
              .prepare(
                `UPDATE staff_invitation SET revoked_at = ?1, revoked_by = ?2
                 WHERE email = ?3 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?1`
              )
              .bind(now, owner.user.id, email),
            db
              .prepare(
                `INSERT INTO staff_invitation (id, email, role, invited_by, token_hash, expires_at, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
              )
              .bind(
                id,
                email,
                role,
                owner.user.id,
                await sha256Hex(token),
                expiresAt,
                now
              ),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 VALUES (?1, ?2, 'invitation.sent', NULL, ?3, ?4)`
              )
              .bind(
                crypto.randomUUID(),
                owner.user.id,
                email,
                JSON.stringify({ invitationId: id, role })
              ),
          ])
          await sendEmail(
            staffInvitationEmail({
              to: email,
              url: `${appUrl}/invitations/${token}`,
              role,
            })
          )
          return ctx.json({ id, email, role, expiresAt: new Date(expiresAt) })
        }
      ),
      /** What the /invitations/<token> page shows. Public: the token is the secret. */
      lookupInvitation: createAuthEndpoint(
        "/staff/invitations/lookup",
        { method: "GET", query: z.object({ token: z.string() }) },
        async (ctx) => {
          const row = await findInvitation(db, ctx.query.token)
          return ctx.json({
            email: row.email,
            role: row.role,
            status: statusOf(row),
          })
        }
      ),

      /**
       * Creates the invitee's Account (the only Admin sign-up). The email is the
       * invitation's, and it counts as verified: the token arrived in that inbox.
       */
      invitationSignUp: createAuthEndpoint(
        "/staff/invitations/sign-up",
        {
          method: "POST",
          body: z.object({
            token: z.string(),
            name: z.string().min(1),
            password: z.string(),
          }),
        },
        async (ctx) => {
          const row = await findInvitation(db, ctx.body.token)
          assertPending(row)
          await createPasswordAccount(ctx, {
            email: row.email,
            name: ctx.body.name,
            password: ctx.body.password,
            emailVerified: true,
          })
          return ctx.json({ email: row.email })
        }
      ),

      /**
       * Turns the role on. Needs an Admin session whose Account has the invited,
       * verified email and a second factor verified for this session. One batch marks
       * the invitation accepted (only if still pending), sets the role and writes the
       * audit event, each step only if the one before changed a row.
       */
      acceptInvitation: createAuthEndpoint(
        "/staff/invitations/accept",
        {
          method: "POST",
          body: z.object({ token: z.string() }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const { session, user } = ctx.context.session
          if ((session as { app?: string }).app !== "admin") {
            throw new APIError("UNAUTHORIZED", {
              code: "SIGNED_OUT",
              message: DENIALS["signed-out"].message,
            })
          }
          const row = await findInvitation(db, ctx.body.token)
          assertPending(row)
          if (!user.emailVerified || user.email.toLowerCase() !== row.email) {
            throw new APIError("FORBIDDEN", {
              code: "EMAIL_MISMATCH",
              message: `This invitation is for ${row.email}. Sign in with that email.`,
            })
          }
          const secondFactor =
            (session as { mfaPending?: boolean }).mfaPending === false &&
            (await hasFactor(db, user.id))
          if (!secondFactor) {
            throw new APIError("FORBIDDEN", {
              code: "SECOND_FACTOR_REQUIRED",
              message: "Enroll a second factor first.",
            })
          }
          const now = Date.now()
          const [accepted] = await db.batch([
            db
              .prepare(
                `UPDATE staff_invitation SET accepted_at = ?1, accepted_by = ?2
                 WHERE id = ?3 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?1`
              )
              .bind(now, user.id, row.id),
            db
              .prepare(
                "UPDATE user SET role = ?1 WHERE id = ?2 AND changes() = 1"
              )
              .bind(row.role, user.id),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?1, ?2, 'invitation.accepted', ?2, ?3, ?4 WHERE changes() = 1`
              )
              .bind(
                crypto.randomUUID(),
                user.id,
                row.email,
                JSON.stringify({ invitationId: row.id, role: row.role })
              ),
          ])
          if (accepted.meta.changes !== 1) {
            // Lost a race with another accept or a revoke: report what happened.
            assertPending(await findInvitation(db, ctx.body.token))
            throw new APIError("CONFLICT")
          }
          return ctx.json({ role: row.role })
        }
      ),
      /** Any Owner (fresh session) revokes a pending invitation. */
      revokeInvitation: createAuthEndpoint(
        "/staff/invitations/revoke",
        {
          method: "POST",
          body: z.object({ id: z.string() }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const owner = requireStaff(
            ctx.context.session,
            { staff: ["invite"] },
            { fresh: true }
          )
          const now = Date.now()
          const [revoked] = await db.batch([
            db
              .prepare(
                `UPDATE staff_invitation SET revoked_at = ?1, revoked_by = ?2
                 WHERE id = ?3 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?1`
              )
              .bind(now, owner.user.id, ctx.body.id),
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?1, ?2, 'invitation.revoked', NULL, email, json_object('invitationId', id, 'role', role)
                 FROM staff_invitation WHERE id = ?3 AND changes() = 1`
              )
              .bind(crypto.randomUUID(), owner.user.id, ctx.body.id),
          ])
          if (revoked.meta.changes !== 1) {
            throw new APIError("GONE", {
              code: "INVITATION_NOT_PENDING",
              message: "This invitation is no longer pending.",
            })
          }
          return ctx.json({ id: ctx.body.id })
        }
      ),
    },
  } satisfies BetterAuthPlugin
}
