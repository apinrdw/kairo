import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ORIGIN,
  getSession,
  setup,
  shopper,
  verifiedSignIn,
} from "./storefront-harness"

interface GoogleProfile {
  sub: string
  email: string
  email_verified: boolean
  name: string
}

/**
 * Stands in for Google's token endpoint: the next authorization code exchanged
 * returns an ID token for `profile`. Real credentials are never needed.
 */
function fakeGoogle() {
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
const googleUser = (email: string, emailVerified = true): GoogleProfile => ({
  sub: `google-${++googleCounter}`,
  email,
  email_verified: emailVerified,
  name: "Sam Google",
})

/** Collects a response's Set-Cookie pairs into a Cookie header value. */
function cookiesOf(response: Response) {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ")
}

/**
 * Walks the browser's half of the OAuth dance: start the flow, let "Google"
 * redirect back with a code, and return the callback response.
 */
async function googleRedirectRoundTrip(
  ctx: ReturnType<typeof setup>,
  start: Response,
  sessionCookie?: string
) {
  expect(start.status).toBe(200)
  const { url } = await start.json<{ url: string }>()
  const state = new URL(url).searchParams.get("state")
  const cookie = [sessionCookie, cookiesOf(start)].filter(Boolean).join("; ")
  return ctx.get(
    `${ORIGIN}/api/auth/callback/google?code=fake-code&state=${state}`,
    { cookie }
  )
}

interface LinkedAccount {
  providerId: string
  userId: string
}

/** The sign-in methods linked to the signed-in Account, as the account page lists them. */
async function listAccounts(ctx: ReturnType<typeof setup>, cookie: string) {
  const response = await ctx.get(`${ORIGIN}/api/auth/list-accounts`, { cookie })
  expect(response.status).toBe(200)
  return response.json<Array<LinkedAccount>>()
}

async function signInWithGoogle(ctx: ReturnType<typeof setup>) {
  const start = await ctx.post("/sign-in/social", {
    provider: "google",
    callbackURL: "/account",
    errorCallbackURL: "/sign-in",
  })
  const callback = await googleRedirectRoundTrip(ctx, start)
  const cookie = callback.headers
    .getSetCookie()
    .find((line) => line.startsWith("kairo-shop.session_token="))
    ?.split(";")[0]
  return { callback, cookie }
}

let google: ReturnType<typeof fakeGoogle>
beforeEach(() => {
  google = fakeGoogle()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Storefront Google sign-in", () => {
  it("creates a verified Account for a new Shopper and signs them in", async () => {
    const ctx = setup()
    const { email } = shopper()
    google.signInAs(googleUser(email))

    const { callback, cookie } = await signInWithGoogle(ctx)

    expect(callback.status).toBe(302)
    expect(callback.headers.get("location")).toBe("/account")
    expect(cookie).toBeDefined()
    const body = await getSession(ctx, cookie!)
    expect(body?.session.app).toBe("storefront")
    expect(body?.user).toMatchObject({ email, emailVerified: true })
  })

  it("joins an existing Account with the same email instead of creating a second one", async () => {
    const ctx = setup()
    const person = shopper()
    const passwordCookie = await verifiedSignIn(ctx, person)
    google.signInAs(googleUser(person.email))

    const { callback, cookie } = await signInWithGoogle(ctx)

    expect(callback.headers.get("location")).toBe("/account")
    const viaGoogle = await listAccounts(ctx, cookie!)
    const viaPassword = await listAccounts(ctx, passwordCookie)
    expect(viaGoogle.map((a) => a.providerId).sort()).toEqual([
      "credential",
      "google",
    ])
    expect(viaGoogle).toEqual(viaPassword)
  })

  it("refuses to join an Account when Google has not verified the email", async () => {
    const ctx = setup()
    const person = shopper()
    const passwordCookie = await verifiedSignIn(ctx, person)
    google.signInAs(googleUser(person.email, false))

    const { callback, cookie } = await signInWithGoogle(ctx)

    expect(callback.headers.get("location")).toBe(
      "/sign-in?error=account_not_linked"
    )
    expect(cookie).toBeUndefined()
    const methods = await listAccounts(ctx, passwordCookie)
    expect(methods.map((a) => a.providerId)).toEqual(["credential"])
  })

  it("refuses to join an Account whose own email is not verified yet", async () => {
    // Otherwise whoever signed up with someone else's email could keep a
    // password on that person's Account once they sign in with Google.
    const ctx = setup()
    const person = shopper()
    await ctx.post("/sign-up/email", person)
    google.signInAs(googleUser(person.email))

    const { callback, cookie } = await signInWithGoogle(ctx)

    expect(callback.headers.get("location")).toBe(
      "/sign-in?error=account_not_linked"
    )
    expect(cookie).toBeUndefined()
    const passwordCookie = await verifiedSignIn(ctx, person)
    const methods = await listAccounts(ctx, passwordCookie)
    expect(methods.map((a) => a.providerId)).toEqual(["credential"])
  })
})

describe("Linking Google from the account page", () => {
  async function linkGoogle(ctx: ReturnType<typeof setup>, cookie: string) {
    const start = await ctx.post(
      "/link-social",
      {
        provider: "google",
        callbackURL: "/account",
        errorCallbackURL: "/account",
      },
      { cookie }
    )
    return googleRedirectRoundTrip(ctx, start, cookie)
  }

  it("adds Google to the signed-in Customer's sign-in methods", async () => {
    const ctx = setup()
    const person = shopper()
    const cookie = await verifiedSignIn(ctx, person)
    google.signInAs(googleUser(person.email))

    const callback = await linkGoogle(ctx, cookie)

    expect(callback.headers.get("location")).toBe("/account")
    const methods = await listAccounts(ctx, cookie)
    expect(methods.map((a) => a.providerId).sort()).toEqual([
      "credential",
      "google",
    ])
    const later = await signInWithGoogle(ctx)
    expect(later.cookie).toBeDefined()
  })

  it("refuses a Google account with a different email", async () => {
    const ctx = setup()
    const cookie = await verifiedSignIn(ctx)
    google.signInAs(googleUser(shopper().email))

    const callback = await linkGoogle(ctx, cookie)

    expect(callback.headers.get("location")).toBe(
      "/account?error=email_does_not_match"
    )
    const methods = await listAccounts(ctx, cookie)
    expect(methods.map((a) => a.providerId)).toEqual(["credential"])
  })

  it("refuses a Google account whose email Google has not verified", async () => {
    const ctx = setup()
    const person = shopper()
    const cookie = await verifiedSignIn(ctx, person)
    google.signInAs(googleUser(person.email, false))

    const callback = await linkGoogle(ctx, cookie)

    expect(callback.headers.get("location")).toBe(
      "/account?error=unable_to_link_account"
    )
    const methods = await listAccounts(ctx, cookie)
    expect(methods.map((a) => a.providerId)).toEqual(["credential"])
  })
})
