import { createAuthMiddleware } from "better-auth/api"
import type { BetterAuthPlugin } from "better-auth"

/** Where the Admin's sign-in page asks for the TOTP code. */
const TOTP_STEP = "/sign-in?step=totp"

/** Endpoints that create a session from a Google sign-in (redirect callback, or an ID token). */
const SOCIAL_SIGN_IN_PATHS = new Set(["/callback/:id", "/sign-in/social"])

/** What the two-factor plugin's sign-in hook returns when called with `returnHeaders`. */
interface ChallengeResult {
  headers: Headers
  response?: { twoFactorRedirect: boolean; twoFactorMethods: Array<string> }
}

/**
 * Better Auth's two-factor plugin only challenges password sign-ins
 * (`/sign-in/email|username|phone-number`); a Google sign-in gets a full session.
 * This runs the two-factor plugin's own challenge on Google sign-ins too: for an
 * Account with TOTP enrolled, the new session is deleted and replaced by the
 * two-factor cookie, and the browser goes to the TOTP step. Verifying the code
 * then creates the session through `/two-factor/verify-totp`, so it is not mfaPending.
 *
 * Accounts without TOTP keep their session, which the Admin's default-deny
 * `mfaPending` hook already marks pending: usable only to enroll TOTP.
 *
 * Must come after `twoFactor()` in the plugin list.
 */
export function socialSecondFactor() {
  return {
    id: "kairo-social-second-factor",
    hooks: {
      after: [
        {
          matcher: (ctx) => SOCIAL_SIGN_IN_PATHS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.context.newSession?.user.twoFactorEnabled) return
            const challenge =
              ctx.context.getPlugin("two-factor")?.hooks.after[0]
            if (!challenge) {
              throw new Error(
                "socialSecondFactor() needs the twoFactor() plugin"
              )
            }
            // A nested hook call keeps its own response headers: ask for them and
            // carry its cookies (session cleared, two-factor challenge set) over.
            const { headers, response } = (await challenge.handler({
              ...ctx,
              returnHeaders: true,
            })) as unknown as ChallengeResult
            for (const cookie of headers.getSetCookie()) {
              ctx.responseHeaders.append("set-cookie", cookie)
            }
            // No challenge (a trusted device): the session stays, and it stays
            // mfaPending, so it gives no access either way.
            if (!response?.twoFactorRedirect) return
            if (ctx.path === "/callback/:id") return ctx.redirect(TOTP_STEP)
            return response
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
