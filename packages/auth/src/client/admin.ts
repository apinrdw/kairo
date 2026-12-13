import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/react"
import {
  inferAdditionalFields,
  twoFactorClient,
} from "better-auth/client/plugins"
import type { BetterAuthClientPlugin } from "better-auth/client"
import type { AdminAuth } from "../admin"
import type { invitationsPlugin } from "../invitations"
import type { setupPlugin } from "../setup"
import type { staffMembersPlugin } from "../staff-members"

const setupClient = () =>
  ({
    id: "kairo-setup",
    $InferServerPlugin: {} as ReturnType<typeof setupPlugin>,
  }) satisfies BetterAuthClientPlugin

const invitationsClient = () =>
  ({
    id: "kairo-invitations",
    $InferServerPlugin: {} as ReturnType<typeof invitationsPlugin>,
  }) satisfies BetterAuthClientPlugin

const staffMembersClient = () =>
  ({
    id: "kairo-staff-members",
    $InferServerPlugin: {} as ReturnType<typeof staffMembersPlugin>,
  }) satisfies BetterAuthClientPlugin

/** Browser client for the Admin's /api/auth endpoint (same origin). */
export const adminAuthClient = createAuthClient({
  plugins: [
    inferAdditionalFields<AdminAuth>(),
    twoFactorClient(),
    passkeyClient(),
    setupClient(),
    invitationsClient(),
    staffMembersClient(),
  ],
})
