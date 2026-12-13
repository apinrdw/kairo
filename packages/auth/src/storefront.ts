import { betterAuth } from "better-auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { resetPasswordEmail, verifyEmail } from "@workspace/email"
import { emailSender, sharedOptions } from "./shared"
import type { AuthDeps, AuthEnv } from "./shared"

const HOUR = 60 * 60
const DAY = 24 * HOUR

/** The Storefront's Better Auth instance: Customer sign-up and sign-in. */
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
      resetPasswordTokenExpiresIn: HOUR,
      // The reset itself runs without a session, so "other sessions" means all of them.
      // Sessions live on the shared Account, so this also signs it out of the Admin.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(resetPasswordEmail({ to: user.email, url }))
      },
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
    plugins: [tanstackStartCookies()],
  })
}
