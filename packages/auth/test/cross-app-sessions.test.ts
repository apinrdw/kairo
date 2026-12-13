import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import {
  adminApp,
  cookieFrom,
  freshDatabase,
  setUpOwner,
  shopApp,
} from "./admin-helpers"

beforeEach(freshDatabase)

// Both apps sign cookies with the same secret, so a session token from one app
// verifies under the other app's cookie name. Each instance must only ever see
// the session rows its own app created (ADR 0005).

const HOUR = 60 * 60 * 1000

const tokenOf = (cookie: string) =>
  decodeURIComponent(cookie.split("=")[1]).split(".")[0]

const sessionRow = (cookie: string) =>
  env.DB.prepare("SELECT app, expires_at FROM session WHERE token = ?")
    .bind(tokenOf(cookie))
    .first<{ app: string; expires_at: number }>()

describe("Session isolation between the apps", () => {
  it("the Storefront ignores an Admin session replayed under its cookie name", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const before = await sessionRow(cookie)
    expect(before).toMatchObject({ app: "admin" })
    const replayed = cookie.replace(/^kairo-admin\./, "kairo-shop.")
    const shop = shopApp()

    const response = await shop.get(`${shop.origin}/api/auth/get-session`, {
      cookie: replayed,
    })

    expect(await response.json()).toBeNull()
    // The Storefront's rolling refresh must not stretch the Admin's 12 h lifetime.
    const after = await sessionRow(cookie)
    expect(after?.expires_at).toBe(before?.expires_at)
    expect(after!.expires_at - Date.now()).toBeLessThanOrEqual(12 * HOUR)
    // And the Admin still accepts it.
    expect(
      await (await admin.get("/get-session", cookie)).json()
    ).toMatchObject({ session: { app: "admin" } })
  })

  it("the Storefront can't sign an Admin session out", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const shop = shopApp()

    await shop.post(
      "/sign-out",
      {},
      { cookie: cookie.replace(/^kairo-admin\./, "kairo-shop.") }
    )

    expect(await sessionRow(cookie)).toMatchObject({ app: "admin" })
  })

  it("the Admin ignores a Storefront session replayed under its cookie name", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    const shop = shopApp()
    const shopCookie = cookieFrom(await shop.post("/sign-in/email", owner))
    expect(await sessionRow(shopCookie)).toMatchObject({ app: "storefront" })
    const replayed = shopCookie.replace(/^kairo-shop\./, "kairo-admin.")

    const response = await admin.get("/get-session", replayed)

    expect(await response.json()).toBeNull()
    // The Storefront still accepts it.
    const own = await shop.get(`${shop.origin}/api/auth/get-session`, {
      cookie: shopCookie,
    })
    expect(await own.json()).toMatchObject({ session: { app: "storefront" } })
  })
})
