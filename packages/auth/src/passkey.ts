import { passkey } from "@better-auth/passkey"
import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api"
import type { AuthEnv } from "./shared"

/**
 * Storefront passkeys: tied to the Storefront's own hostname (the WebAuthn rpID)
 * and stored in the `passkey` table. The Admin's passkeys live in `admin_passkey`
 * (see adminPasskeys), so neither app lists or accepts the other's passkeys, even
 * on localhost where both share the rpID.
 */
export function storefrontPasskey(env: AuthEnv) {
  return passkey({
    rpID: new URL(env.BETTER_AUTH_URL).hostname,
    rpName: "Kairo",
  })
}

/** Passkey endpoints that read or change an Account's passkeys (not the sign-in ones). */
const MANAGEMENT_PATHS = new Set([
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/list-user-passkeys",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
])

/**
 * Admin passkeys: tied to the Admin hostname, stored in `admin_passkey`, and they
 * must verify the person (biometrics or screen lock), because a passkey alone signs a
 * Staff member in. Managing them needs an Admin session that proved a second factor:
 * otherwise a password alone could enroll a passkey and then skip TOTP for good.
 */
export function adminPasskeys(env: AuthEnv) {
  const guard = {
    id: "kairo-admin-passkey-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => MANAGEMENT_PATHS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const found = await getSessionFromCtx(ctx)
            if (!found) return // the endpoint's own session check answers 401
            const { session } = found as {
              session: { app?: unknown; mfaPending?: unknown }
            }
            if (session.app !== "admin" || session.mfaPending !== false) {
              throw new APIError("FORBIDDEN", {
                code: "SECOND_FACTOR_REQUIRED",
                message: "Verify your second factor first.",
              })
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin

  return [
    passkey({
      rpID: new URL(env.BETTER_AUTH_URL).hostname,
      rpName: "Kairo Admin",
      authenticatorSelection: { userVerification: "required" },
      schema: { passkey: { modelName: "adminPasskey" } },
    }),
    guard,
  ] as const
}
