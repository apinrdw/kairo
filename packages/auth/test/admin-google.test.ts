import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { staffAccess } from "../src/staff"
import {
  adminApp,
  cookieFrom,
  freshDatabase,
  linkIn,
  person,
  setUpOwner,
  shopApp,
  totpCode,
} from "./admin-helpers"
import { cookiesOf, fakeGoogle, googleUser } from "./fake-google"

type Admin = ReturnType<typeof adminApp>

const access = (admin: Admin, cookie: string) =>
  staffAccess(admin.auth, new Headers({ cookie }))

/** Admin "Sign in with Google": start the flow, let "Google" redirect back, return the callback. */
async function signInWithGoogle(admin: Admin) {
  const start = await admin.post("/sign-in/social", {
    provider: "google",
    callbackURL: "/",
    errorCallbackURL: "/sign-in",
  })
  expect(start.status).toBe(200)
  const { url } = await start.json<{ url: string }>()
  const state = new URL(url).searchParams.get("state")
  return admin.get(
    `/callback/google?code=fake-code&state=${state}`,
    cookiesOf(start)
  )
}

let google: ReturnType<typeof fakeGoogle>
beforeEach(async () => {
  await freshDatabase()
  google = fakeGoogle()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Admin Google sign-in", () => {
  it("asks an enrolled Staff member for a TOTP code and gives no access before it", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    google.signInAs(googleUser(owner.email))

    const callback = await signInWithGoogle(admin)

    expect(callback.status).toBe(302)
    expect(callback.headers.get("location")).toBe("/sign-in?step=totp")
    expect(cookieFrom(callback)).toBe("")
    expect(await access(admin, cookiesOf(callback))).toEqual({
      ok: false,
      reason: "signed-out",
    })
  })

  it("gives a usable Admin session once the TOTP code is verified", async () => {
    const admin = adminApp()
    const { owner, totpURI } = await setUpOwner(admin)
    google.signInAs(googleUser(owner.email))
    const callback = await signInWithGoogle(admin)

    const verify = await admin.post(
      "/two-factor/verify-totp",
      { code: await totpCode(totpURI) },
      cookiesOf(callback)
    )

    expect(verify.status).toBe(200)
    expect(await access(admin, cookieFrom(verify))).toMatchObject({
      ok: true,
      role: "owner",
    })
  })

  it("keeps a wrong TOTP code out", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    google.signInAs(googleUser(owner.email))
    const callback = await signInWithGoogle(admin)

    const verify = await admin.post(
      "/two-factor/verify-totp",
      { code: "000000" },
      cookiesOf(callback)
    )

    expect(verify.status).toBe(401)
    expect(cookieFrom(verify)).toBe("")
  })

  it("gives a Staff member without TOTP only a session that needs the second factor", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const staff = await staffWithoutTotp()
    google.signInAs(googleUser(staff.email))

    const callback = await signInWithGoogle(admin)

    expect(callback.headers.get("location")).toBe("/")
    expect(await access(admin, cookieFrom(callback))).toEqual({
      ok: false,
      reason: "second-factor-required",
    })
  })

  it("creates no Account for a Google email nobody has", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const stranger = person("Sam Stranger")
    google.signInAs(googleUser(stranger.email))

    const callback = await signInWithGoogle(admin)

    expect(callback.headers.get("location")).toBe(
      "/sign-in?error=signup_disabled"
    )
    expect(cookieFrom(callback)).toBe("")
    const users = await env.DB.prepare("SELECT id FROM user WHERE email = ?")
      .bind(stranger.email)
      .all()
    expect(users.results).toHaveLength(0)
  })
})

/** A verified Account given a Staff role, that never enrolled TOTP. */
async function staffWithoutTotp() {
  const shop = shopApp()
  const account = person("Mo Manager")
  await shop.post("/sign-up/email", account)
  await shop.get(linkIn(shop.outbox[0]))
  await env.DB.prepare("UPDATE user SET role = 'manager' WHERE email = ?")
    .bind(account.email)
    .run()
  return account
}
