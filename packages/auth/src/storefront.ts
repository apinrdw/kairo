import { betterAuth } from "better-auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { verifyEmail } from "@workspace/email"
import { storefrontPasskey } from "./passkey"
import { emailSender, sharedOptions } from "./shared"
import type { AuthDeps, AuthEnv } from "./shared"

const DAY = 60 * 60 * 24

/** The Storefront's Better Auth instance: Customer sign-up and sign-in, by password or passkey. */
export function createStorefrontAuth(env: AuthEnv, deps: AuthDeps = {}) {
  const shared = sharedOptions(env, "storefront")
  const sendEmail = emailSender(env, deps)
  return betterAuth({
    ...shared,
    // Own cookie names: browsers share cookies across ports on localhost (ADR 0002).
    advanced: { ...shared.advanced, cookiePrefix: "kairo-shop" },
    session: {
      ...shared.session,
      expiresIn: 30 * DAY,
      // Rolling: a session used more than a day after its last refresh gets 30 more days.
      updateAge: DAY,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(verifyEmail({ to: user.email, url }))
      },
    },
    // Must stay last: lets auth.api calls in server functions set cookies.
    plugins: [storefrontPasskey(env), tanstackStartCookies()],
  })
}
