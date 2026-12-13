import { betterAuth } from "better-auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { sharedOptions } from "./shared"
import type { AuthEnv } from "./shared"

/**
 * The Admin's Better Auth instance. Slice 1 only mounts it: the Staff gate, 12-hour
 * sessions, TOTP and passkeys come in later tickets (#15–#17).
 */
export function createAdminAuth(env: AuthEnv) {
  const shared = sharedOptions(env, "admin")
  return betterAuth({
    ...shared,
    // Own cookie names: browsers share cookies across ports on localhost (ADR 0002).
    advanced: { ...shared.advanced, cookiePrefix: "kairo-admin" },
    emailAndPassword: {
      enabled: true,
      // Staff join through the setup wizard or Staff invitations, never public sign-up.
      disableSignUp: true,
      requireEmailVerification: true,
    },
    // Must stay last: lets auth.api calls in server functions set cookies.
    plugins: [tanstackStartCookies()],
  })
}
