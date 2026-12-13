import { env } from "cloudflare:workers"
import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { listPendingInvitations } from "@workspace/auth/staff"
import { getAuth } from "./auth"
import { requireStaff } from "./staff"

/** Pending Staff invitations for the Staff page. Owners only (`staff: read`). */
export const getPendingInvitations = createServerFn({ method: "GET" })
  .middleware([requireStaff({ staff: ["read"] })])
  .handler(() => listPendingInvitations(env.DB))

/**
 * What the /invitations/<token> page shows, and the invitee's next step:
 * - account: sign in or sign up (no Admin session, or one that must prove its factor)
 * - wrong-account: signed in with an email the invitation isn't for
 * - enroll: signed in with the invited email, no second factor enrolled yet
 *   (`hasPassword`: whether enrolling asks for the password)
 * - accept: signed in with the invited email and a second factor verified
 * The token is the secret, so the invitation's own email and role may be shown.
 */
export const getInvitationStage = createServerFn({ method: "GET" })
  .validator((input: { token: string }) => ({ token: String(input.token) }))
  .handler(async ({ data }) => {
    const auth = getAuth()
    const headers = new Headers(getRequestHeaders())
    const invitation = await auth.api
      .lookupInvitation({ query: { token: data.token } })
      .catch((error: { statusCode?: number }) => {
        if (error.statusCode === 404) return null // unknown token
        throw error
      })
    if (!invitation) return { invitation: null, stage: "account" } as const
    const found = await auth.api.getSession({ headers })
    if (!found || found.session.app !== "admin") {
      return { invitation, stage: "account" } as const
    }
    if (found.user.email.toLowerCase() !== invitation.email) {
      return { invitation, stage: "wrong-account" } as const
    }
    if (found.session.mfaPending === false) {
      return { invitation, stage: "accept" } as const
    }
    // A pending session for an Account that already has TOTP signs in again.
    if (found.user.twoFactorEnabled) {
      return { invitation, stage: "account" } as const
    }
    const accounts = await auth.api.listUserAccounts({ headers })
    return {
      invitation,
      stage: "enroll",
      hasPassword: accounts.some((a) => a.providerId === "credential"),
    } as const
  })
