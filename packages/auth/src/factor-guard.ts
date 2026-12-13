import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api"

/** Endpoints that enroll, read or remove an Account's TOTP, backup codes or passkeys. */
const MANAGEMENT_PATHS = new Set([
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/list-user-passkeys",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
])

/** Whether the Account has enrolled TOTP or an Admin passkey. */
export async function hasFactor(db: D1Database, userId: string) {
  const row = await db
    .prepare(
      `SELECT 1 FROM user WHERE id = ?1 AND two_factor_enabled = 1
       UNION ALL SELECT 1 FROM admin_passkey WHERE user_id = ?1 LIMIT 1`
    )
    .bind(userId)
    .first()
  return row !== null
}

/**
 * Who may manage second factors on the Admin. A session that proved a second factor
 * may. A pending session (password only, email link...) may only while the Account has
 * no factor at all: that is how the setup wizard and Staff invitations enroll the
 * first one. Otherwise a password alone could replace or read an enrolled factor, or
 * add a passkey and skip TOTP for good.
 */
export function factorManagementGuard(db: D1Database) {
  return {
    id: "kairo-factor-management-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => MANAGEMENT_PATHS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const found = await getSessionFromCtx(ctx)
            if (!found) return // the endpoint's own session check answers 401
            const session = found.session as {
              app?: unknown
              mfaPending?: unknown
            }
            if (session.app !== "admin") throw secondFactorRequired()
            if (session.mfaPending === false) return
            if (await hasFactor(db, found.user.id)) throw secondFactorRequired()
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

const secondFactorRequired = () =>
  new APIError("FORBIDDEN", {
    code: "SECOND_FACTOR_REQUIRED",
    message: "Verify your second factor first.",
  })
