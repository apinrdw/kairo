import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api"

/** twoFactor endpoints that enroll, read or remove the Account's TOTP and backup codes. */
const TOTP_MANAGEMENT_PATHS = [
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
]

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
 * first one. Otherwise a password alone could replace or read an enrolled factor.
 *
 * Returns a `hooks.before` entry for the given paths.
 */
function factorManagementGuard(db: D1Database, paths: Iterable<string>) {
  const guarded = new Set(paths)
  return {
    matcher: (ctx: { path?: string }) => guarded.has(ctx.path ?? ""),
    handler: createAuthMiddleware(async (ctx) => {
      const found = await getSessionFromCtx(ctx)
      if (!found) return // the endpoint's own session check answers 401
      const session = found.session as { app?: unknown; mfaPending?: unknown }
      const cleared = session.app === "admin" && session.mfaPending === false
      const firstFactor =
        session.app === "admin" && !(await hasFactor(db, found.user.id))
      if (!cleared && !firstFactor) {
        throw new APIError("FORBIDDEN", {
          code: "SECOND_FACTOR_REQUIRED",
          message: "Verify your second factor first.",
        })
      }
    }),
  }
}

/** Applies `factorManagementGuard` to the twoFactor plugin's management endpoints. */
export function totpManagementGuard(db: D1Database) {
  return {
    id: "kairo-totp-management-guard",
    hooks: { before: [factorManagementGuard(db, TOTP_MANAGEMENT_PATHS)] },
  } satisfies BetterAuthPlugin
}
