import { createAuthClient } from "better-auth/react"

/** Browser side of Better Auth: talks to /api/auth on the Admin's own origin. */
export const authClient = createAuthClient()
