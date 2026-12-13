import { passkey } from "@better-auth/passkey"
import type { AuthEnv } from "./shared"

/**
 * Storefront passkeys: tied to the Storefront's own hostname (the WebAuthn rpID)
 * and stored in the `passkey` table. The Admin gets its own config with the
 * `adminPasskey` model (#16), so neither app lists or accepts the other's
 * passkeys, even on localhost where both share the rpID.
 */
export function storefrontPasskey(env: AuthEnv) {
  return passkey({
    rpID: new URL(env.BETTER_AUTH_URL).hostname,
    rpName: "Kairo",
  })
}
