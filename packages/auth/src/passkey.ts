import { passkey } from "@better-auth/passkey"
import type { AuthEnv } from "./shared"

/**
 * Storefront passkeys: tied to the Storefront's own hostname (the WebAuthn rpID)
 * and stored in the `passkey` table. The Admin's passkeys live in `admin_passkey`
 * (see adminPasskey), so neither app lists or accepts the other's passkeys, even
 * on localhost where both share the rpID.
 */
export function storefrontPasskey(env: AuthEnv) {
  return passkey({
    rpID: new URL(env.BETTER_AUTH_URL).hostname,
    rpName: "Kairo",
  })
}

/**
 * Admin passkeys: tied to the Admin hostname, stored in `admin_passkey`, and they
 * must verify the person (biometrics or screen lock), because a passkey alone signs a
 * Staff member in. Who may manage them is decided by `factorManagementGuard`.
 */
export function adminPasskey(env: AuthEnv) {
  return passkey({
    rpID: new URL(env.BETTER_AUTH_URL).hostname,
    rpName: "Kairo Admin",
    authenticatorSelection: { userVerification: "required" },
    schema: { passkey: { modelName: "adminPasskey" } },
  })
}
