import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthEndpoint,
  sendVerificationEmailFn,
  sessionMiddleware,
} from "better-auth/api"
import * as z from "zod"
import { auditStatement } from "./audit"
import { hasFactor } from "./factor-guard"
import { createPasswordAccount } from "./new-account"
import { timingSafeEqual } from "node:crypto"

/** Whether any Account holds the Owner role. While none does, the setup wizard is open. */
export async function hasOwner(db: D1Database) {
  const row = await db
    .prepare("SELECT 1 FROM user WHERE role = 'owner' LIMIT 1")
    .first()
  return row !== null
}

async function sameSecret(given: string, expected: string) {
  const digest = async (value: string) =>
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    )
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  // Equal-length digests, compared in constant time (spec: setup token).
  return expected.length > 0 && timingSafeEqual(a, b)
}

/**
 * The first-run setup wizard's endpoints, under /api/auth/staff/setup. They exist only
 * while no Owner does (404 afterwards) and each needs the ADMIN_SETUP_TOKEN secret.
 *
 * Flow: sign-up (or sign in to an existing Account) → verify the email → enroll TOTP
 * through the twoFactor plugin → complete, which grants Owner and writes the audit event.
 */
export function setupPlugin({
  db,
  setupToken,
}: {
  db: D1Database
  setupToken: string
}) {
  async function guard(given: string) {
    if (await hasOwner(db)) throw new APIError("NOT_FOUND")
    if (!(await sameSecret(given, setupToken))) {
      throw new APIError("FORBIDDEN", {
        code: "INVALID_SETUP_TOKEN",
        message: "That setup token is wrong.",
      })
    }
  }

  return {
    id: "kairo-setup",
    endpoints: {
      setupStatus: createAuthEndpoint(
        "/staff/setup",
        { method: "GET" },
        async (ctx) => {
          if (await hasOwner(db)) throw new APIError("NOT_FOUND")
          return ctx.json({ open: true })
        }
      ),

      setupSignUp: createAuthEndpoint(
        "/staff/setup/sign-up",
        {
          method: "POST",
          body: z.object({
            setupToken: z.string(),
            name: z.string().min(1),
            email: z.email(),
            password: z.string(),
          }),
        },
        async (ctx) => {
          await guard(ctx.body.setupToken)
          const user = await createPasswordAccount(ctx, {
            ...ctx.body,
            emailVerified: false,
          })
          await sendVerificationEmailFn(
            { ...ctx, body: { callbackURL: "/setup" } },
            user
          )
          return ctx.json({ status: true })
        }
      ),

      setupComplete: createAuthEndpoint(
        "/staff/setup/complete",
        {
          method: "POST",
          body: z.object({ setupToken: z.string() }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          await guard(ctx.body.setupToken)
          const { session, user } = ctx.context.session
          // The first factor is TOTP or a passkey (spec 0001), and this session
          // must have proved it (a passkey enrollee signs in with the passkey).
          const ready =
            (session as { app?: string }).app === "admin" &&
            (session as { mfaPending?: boolean }).mfaPending === false &&
            user.emailVerified &&
            (await hasFactor(db, user.id))
          if (!ready) {
            throw new APIError("FORBIDDEN", {
              code: "SECOND_FACTOR_REQUIRED",
              message: "Verify your email and enroll TOTP or a passkey first.",
            })
          }
          // One batch (atomic on D1): grant Owner only if still no Owner exists, and write
          // the audit event only if this Account is now the one Owner. Two people racing
          // the wizard serialize here; the loser changes nothing.
          const [grant] = await db.batch([
            db
              .prepare(
                `UPDATE user SET role = 'owner'
                 WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM user WHERE role = 'owner')`
              )
              .bind(user.id),
            auditStatement(
              db,
              {
                action: "setup.completed",
                actorUserId: null,
                subjectUserId: user.id,
                subjectEmail: user.email,
                details: {},
              },
              {
                when: `(SELECT count(*) FROM user WHERE role = 'owner') = 1
                  AND EXISTS (SELECT 1 FROM user WHERE id = ?4 AND role = 'owner')
                  AND NOT EXISTS (SELECT 1 FROM staff_audit_event WHERE action = 'setup.completed')`,
              }
            ),
          ])
          if (grant.meta.changes !== 1) throw new APIError("NOT_FOUND")
          return ctx.json({ role: "owner" })
        }
      ),
    },
    rateLimit: [
      {
        pathMatcher: (path) => path.startsWith("/staff/setup/"),
        window: 60,
        max: 5,
      },
    ],
  } satisfies BetterAuthPlugin
}
