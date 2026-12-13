import { betterAuth } from "better-auth"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { resetPasswordEmail, verifyEmail } from "@workspace/email"
import { storefrontPasskey } from "./passkey"
import { emailSender, sharedOptions } from "./shared"
import type { AuthDeps, AuthEnv } from "./shared"

/** The Storefront also needs a Google OAuth client (see docs/google-oauth.md). */
export interface StorefrontAuthEnv extends AuthEnv {
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
}

const HOUR = 60 * 60
const DAY = 24 * HOUR

/** The Storefront's Better Auth instance: Customer sign-up and sign-in, by password, Google or passkey. */
export function createStorefrontAuth(
  env: StorefrontAuthEnv,
  deps: AuthDeps = {}
) {
  const shared = sharedOptions(env, "storefront", deps)
  const sendEmail = emailSender(env, deps)
  return betterAuth({
    ...shared,
    // Own cookie names: browsers share cookies across ports on localhost (ADR 0005).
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
    account: {
      accountLinking: {
        enabled: true,
        // A Google sign-in joins the Account with the same email only when both
        // sides proved the email: Google's email_verified claim, and the local
        // Account's own verification. Google is deliberately NOT a trusted
        // provider: trusting it would let an unverified Google email join.
        requireLocalEmailVerified: true,
      },
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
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
    plugins: [storefrontPasskey(env), tanstackStartCookies()],
  })
}
