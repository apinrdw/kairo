import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/react"

/** Browser client for the Storefront's /api/auth endpoint (same origin). */
export const storefrontAuthClient = createAuthClient({
  plugins: [passkeyClient()],
})
