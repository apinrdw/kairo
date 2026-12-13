import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthEndpoint,
  sessionMiddleware,
} from "better-auth/api"
import * as z from "zod"
import { staffInvitationEmail } from "@workspace/email"
import type { EmailSender } from "@workspace/email"
import { hasFactor } from "./factor-guard"
import { createPasswordAccount } from "./new-account"
import { STAFF_ROLES } from "./access"
import { auditStatement } from "./audit"
import { DENIALS, assertStaffEndpoint } from "./staff-endpoint"

const DAY = 24 * 60 * 60 * 1000
const INVITATION_LIFETIME = 7 * DAY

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
          const owner = assertStaffEndpoint(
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
          // The event comes first so it can name the invitation it replaces.
          await db.batch([
            auditStatement(
              db,
              {
                action: "invitation.sent",
                actorUserId: owner.user.id,
                subjectUserId: null,
                subjectEmail: email,
                details: { invitationId: id, role },
              },
              {
                computedDetails: {
                  supersededInvitationId: `SELECT id FROM staff_invitation
                    WHERE email = ?5 AND accepted_at IS NULL AND revoked_at IS NULL
                      AND expires_at > ${Math.trunc(now)}`,
                },
              }
            ),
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
            auditStatement(
              db,
              {
                action: "invitation.accepted",
                actorUserId: user.id,
                subjectUserId: user.id,
                subjectEmail: row.email,
                details: { invitationId: row.id, role: row.role },
              },
              { when: "changes() = 1" }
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
          const owner = assertStaffEndpoint(
            ctx.context.session,
            { staff: ["invite"] },
            { fresh: true }
          )
          const notPending = new APIError("GONE", {
            code: "INVITATION_NOT_PENDING",
            message: "This invitation is no longer pending.",
          })
          const invitation = await db
            .prepare("SELECT email, role FROM staff_invitation WHERE id = ?")
            .bind(ctx.body.id)
            .first<{ email: string; role: string }>()
          if (!invitation) throw notPending
          const now = Date.now()
          const [revoked] = await db.batch([
            db
              .prepare(
                `UPDATE staff_invitation SET revoked_at = ?1, revoked_by = ?2
                 WHERE id = ?3 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?1`
              )
              .bind(now, owner.user.id, ctx.body.id),
            auditStatement(
              db,
              {
                action: "invitation.revoked",
                actorUserId: owner.user.id,
                subjectUserId: null,
                subjectEmail: invitation.email,
                details: { invitationId: ctx.body.id, role: invitation.role },
              },
              { when: "changes() = 1" }
            ),
          ])
          if (revoked.meta.changes !== 1) throw notPending
          return ctx.json({ id: ctx.body.id })
        }
      ),
    },
  } satisfies BetterAuthPlugin
}
