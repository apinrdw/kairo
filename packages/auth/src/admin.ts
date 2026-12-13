import { betterAuth } from "better-auth"
import { twoFactor } from "better-auth/plugins/two-factor"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { verifyEmail } from "@workspace/email"
import { factorManagementGuard } from "./factor-guard"
import { invitationsPlugin } from "./invitations"
import { adminPasskey } from "./passkey"
import { setupPlugin } from "./setup"
import { socialSecondFactor } from "./social-second-factor"
import { staffMembersPlugin } from "./staff-members"
import { emailSender, sharedOptions } from "./shared"
import { FRESH_AGE_SECONDS } from "./staff"
import type { AuthDeps, AuthEnv } from "./shared"

export interface AdminAuthEnv extends AuthEnv {
  /** Worker secret the setup wizard asks for before it creates the first Owner. */
  ADMIN_SETUP_TOKEN: string
  /** The same Google OAuth client as the Storefront (see docs/google-oauth.md). */
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
}

const HOUR = 60 * 60

/**
 * Session-creating endpoints that prove a second factor. A session created anywhere else
 * (password sign-in without TOTP enrolled, email verification, OAuth callback...) is
 * `mfaPending`, and the Staff check rejects it. Default-deny: new sign-in paths are
 * pending until listed here.
 */
const SECOND_FACTOR_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  // A passkey verifies the person (userVerification "required"), so it counts alone.
  "/passkey/verify-authentication",
])

/**
 * The Admin's Better Auth instance: 12-hour absolute sessions, password + TOTP or a
 * passkey alone, the setup wizard. Staff access itself is checked by `staffAccess` (./staff).
 */
export function createAdminAuth(env: AdminAuthEnv, deps: AuthDeps = {}) {
  const shared = sharedOptions(env, "admin", deps)
  const sendEmail = emailSender(env, deps)
  return betterAuth({
    ...shared,
    // Own cookie names: browsers share cookies across ports on localhost (ADR 0006).
    advanced: { ...shared.advanced, cookiePrefix: "kairo-admin" },
    session: {
      ...shared.session,
      additionalFields: {
        ...shared.session.additionalFields,
        // true until a second factor is verified for this session (see SECOND_FACTOR_PATHS).
        mfaPending: {
          type: "boolean",
          required: false,
          defaultValue: true,
          input: false,
        },
      },
      expiresIn: 12 * HOUR,
      // Absolute lifetime: using the Admin never extends a session.
      disableSessionRefresh: true,
      // Sensitive actions need a session younger than 10 minutes (from session.createdAt).
      freshAge: FRESH_AGE_SECONDS,
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            const tagged =
              await shared.databaseHooks.session.create.before(session)
            return {
              data: {
                ...tagged.data,
                mfaPending: !SECOND_FACTOR_PATHS.has(ctx?.path ?? ""),
              },
            }
          },
          // Every Admin sign-in that proves a second factor creates a session here
          // (verify-totp, backup code, passkey), so this is the last sign-in.
          after: async (session) => {
            if ((session as { mfaPending?: unknown }).mfaPending !== false)
              return
            await env.DB.prepare(
              "UPDATE user SET admin_signed_in_at = ? WHERE id = ?"
            )
              .bind(Date.now(), session.userId)
              .run()
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      // Staff join through the setup wizard or Staff invitations, never public sign-up.
      disableSignUp: true,
      requireEmailVerification: true,
    },
    account: {
      accountLinking: {
        enabled: true,
        // Same rule as the Storefront: both sides must have proved the email.
        // Google is deliberately NOT a trusted provider (see storefront.ts).
        requireLocalEmailVerified: true,
      },
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
        // Staff join through the setup wizard or invitations, never a Google sign-in.
        disableSignUp: true,
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(verifyEmail({ to: user.email, url }))
      },
    },
    plugins: [
      twoFactor({
        issuer: "Kairo Admin",
        backupCodeOptions: { amount: 10 },
        // An Account without a password (Google only) enrolls without one. Accounts
        // with a password still confirm it; factorManagementGuard limits who may.
        allowPasswordless: true,
      }),
      // After twoFactor(): Google sign-ins get the same TOTP challenge as passwords.
      socialSecondFactor(),
      adminPasskey(env),
      factorManagementGuard(env.DB),
      setupPlugin({ db: env.DB, setupToken: env.ADMIN_SETUP_TOKEN }),
      invitationsPlugin({
        db: env.DB,
        appUrl: env.BETTER_AUTH_URL,
        sendEmail,
      }),
      staffMembersPlugin({ db: env.DB }),
      // Must stay last: lets auth.api calls in server functions set cookies.
      tanstackStartCookies(),
    ],
  })
}

export type AdminAuth = ReturnType<typeof createAdminAuth>
