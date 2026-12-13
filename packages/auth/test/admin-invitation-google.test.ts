import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { staffAccess } from "../src/staff"
import {
  adminApp,
  cookieFrom,
  freshDatabase,
  linkIn,
  setUpOwner,
  shopApp,
  totpCode,
} from "./admin-helpers"
import { cookiesOf, fakeGoogle, googleUser } from "./fake-google"

type Admin = ReturnType<typeof adminApp>
type Shop = ReturnType<typeof shopApp>

/** Starts "Sign in with Google" and has "Google" redirect back; returns the callback URL and cookies. */
async function googleCallback(app: Admin | Shop, callbackURL: string) {
  const start = await app.post("/sign-in/social", {
    provider: "google",
    callbackURL,
  })
  const { url } = await start.json<{ url: string }>()
  const state = new URL(url).searchParams.get("state")
  return {
    url: `${app.origin}/api/auth/callback/google?code=fake-code&state=${state}`,
    cookie: cookiesOf(start),
  }
}

let google: ReturnType<typeof fakeGoogle>
beforeEach(async () => {
  await freshDatabase()
  google = fakeGoogle()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Accepting a Staff invitation with Google", () => {
  it("lets a Customer who only uses Google sign in with it, enroll TOTP and become Staff", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const profile = googleUser(`google-only-${Date.now()}@example.com`)
    google.signInAs(profile)
    const shop = shopApp()
    const shopSignIn = await googleCallback(shop, "/")
    await shop.get(shopSignIn.url, { cookie: shopSignIn.cookie })
    await admin.post(
      "/staff/invitations/send",
      { email: profile.email, role: "support" },
      ownerCookie
    )
    const link = linkIn(admin.outbox.at(-1)!)
    const token = link.split("/invitations/")[1]

    google.signInAs(profile)
    const adminSignIn = await googleCallback(admin, `/invitations/${token}`)
    const callback = await admin.get(adminSignIn.url, adminSignIn.cookie)
    expect(callback.headers.get("location")).toBe(`/invitations/${token}`)
    const pending = cookieFrom(callback)
    const enable = await admin.post("/two-factor/enable", {}, pending)
    expect(enable.status).toBe(200)
    const { totpURI } = await enable.json<{ totpURI: string }>()
    const cookie = cookieFrom(
      await admin.post(
        "/two-factor/verify-totp",
        { code: await totpCode(totpURI) },
        pending
      )
    )
    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )

    expect(accept.status).toBe(200)
    expect(
      await staffAccess(admin.auth, new Headers({ cookie }))
    ).toMatchObject({ ok: true, role: "support" })
  })
})
