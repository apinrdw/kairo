import { describe, expect, it } from "vitest"
import { adminApp, cookieFrom, linkIn, person, shopApp } from "./admin-helpers"

describe("Admin auth endpoint", () => {
  it("is served", async () => {
    const admin = adminApp()

    const response = await admin.get("/ok")

    expect(response.status).toBe(200)
  })

  it("has no public sign-up", async () => {
    const admin = adminApp()

    const response = await admin.post("/sign-up/email", person("Eve"))

    expect(response.status).toBeGreaterThanOrEqual(400)
  })

  it("signs the same Account in with its own cookie name and an Admin-tagged session", async () => {
    const shop = shopApp()
    const admin = adminApp()
    const account = person("Sky Staff")
    await shop.post("/sign-up/email", account)
    await shop.get(linkIn(shop.outbox[0]))

    const signIn = await admin.post("/sign-in/email", account)
    const cookie = cookieFrom(signIn)
    expect(cookie).toMatch(/^kairo-admin\.session_token=/)

    const session = await admin.get("/get-session", cookie)
    expect(await session.json()).toMatchObject({ session: { app: "admin" } })
  })
})
