import { vi } from "vitest"

export interface GoogleProfile {
  sub: string
  email: string
  email_verified: boolean
  name: string
}

/**
 * Stands in for Google's token endpoint: the next authorization code exchanged
 * returns an ID token for `profile`. Real credentials are never needed.
 * Undo with `vi.unstubAllGlobals()`.
 */
export function fakeGoogle() {
  let profile: GoogleProfile | undefined
  const realFetch = globalThis.fetch
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.startsWith("https://oauth2.googleapis.com/token")) {
        return realFetch(input, init)
      }
      if (!profile) throw new Error("fakeGoogle: no profile set")
      const idToken = [
        { alg: "RS256", typ: "JWT" },
        {
          iss: "https://accounts.google.com",
          aud: "test-client-id",
          ...profile,
        },
      ]
        .map((part) => btoa(JSON.stringify(part)).replace(/=+$/, ""))
        .concat("signature")
        .join(".")
      return Response.json({
        access_token: "google-access-token",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid email profile",
      })
    }
  )
  return {
    signInAs(next: GoogleProfile) {
      profile = next
    },
  }
}

let googleCounter = 0
export const googleUser = (
  email: string,
  emailVerified = true
): GoogleProfile => ({
  sub: `google-${++googleCounter}`,
  email,
  email_verified: emailVerified,
  name: "Sam Google",
})

/** Collects a response's Set-Cookie pairs into a Cookie header value. */
export function cookiesOf(response: Response) {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ")
}
