import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthEndpoint,
  sendVerificationEmailFn,
  sessionMiddleware,
} from "better-auth/api"
import * as z from "zod"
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
          const email = ctx.body.email.toLowerCase()
          const { minPasswordLength, maxPasswordLength } =
            ctx.context.password.config
          const { password } = ctx.body
          if (
            password.length < minPasswordLength ||
            password.length > maxPasswordLength
          ) {
            throw new APIError("BAD_REQUEST", {
              code: "INVALID_PASSWORD_LENGTH",
              message: `Use a password of ${minPasswordLength} to ${maxPasswordLength} characters.`,
            })
          }
          if (await ctx.context.internalAdapter.findUserByEmail(email)) {
            // The person signs in to their existing Account instead (spec, setup step 2).
            throw new APIError("CONFLICT", {
              code: "ACCOUNT_EXISTS",
              message:
                "An Account with this email exists. Sign in to it instead.",
            })
          }
          const user = await ctx.context.internalAdapter.createUser(
            {
              email,
              name: ctx.body.name,
              emailVerified: false,
            },
            { method: "email-password" }
          )
          await ctx.context.internalAdapter.linkAccount({
            userId: user.id,
            providerId: "credential",
            accountId: user.id,
            password: await ctx.context.password.hash(password),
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
          const ready =
            (session as { app?: string }).app === "admin" &&
            !(session as { mfaPending?: boolean }).mfaPending &&
            user.emailVerified &&
            (user as { twoFactorEnabled?: boolean }).twoFactorEnabled
          if (!ready) {
            throw new APIError("FORBIDDEN", {
              code: "SECOND_FACTOR_REQUIRED",
              message: "Verify your email and enroll TOTP first.",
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
            db
              .prepare(
                `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
                 SELECT ?2, NULL, 'setup.completed', ?1, ?3, '{}'
                 WHERE (SELECT count(*) FROM user WHERE role = 'owner') = 1
                   AND EXISTS (SELECT 1 FROM user WHERE id = ?1 AND role = 'owner')
                   AND NOT EXISTS (SELECT 1 FROM staff_audit_event WHERE action = 'setup.completed')`
              )
              .bind(user.id, crypto.randomUUID(), user.email),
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
