import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import type { EmailMessage } from "@workspace/email"
import { createAdminAuth } from "../src/admin"
import { createStorefrontAuth } from "../src/storefront"

const SHOP = "http://localhost:3000"
const ADMIN = "http://localhost:3001"

const json = (origin: string, body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json", origin },
  body: JSON.stringify(body),
})

describe("Admin auth endpoint", () => {
  it("is served", async () => {
    const admin = createAdminAuth({ ...env, BETTER_AUTH_URL: ADMIN })

    const response = await admin.handler(new Request(`${ADMIN}/api/auth/ok`))

    expect(response.status).toBe(200)
  })

  it("has no public sign-up", async () => {
    const admin = createAdminAuth({ ...env, BETTER_AUTH_URL: ADMIN })

    const response = await admin.handler(
      new Request(
        `${ADMIN}/api/auth/sign-up/email`,
        json(ADMIN, {
          name: "Eve",
          email: "eve@example.com",
          password: "correct horse battery staple",
        })
      )
    )

    expect(response.status).toBeGreaterThanOrEqual(400)
  })

  it("signs the same Account in with its own cookie name and an Admin-tagged session", async () => {
    const outbox: Array<EmailMessage> = []
    const shop = createStorefrontAuth(
      { ...env, BETTER_AUTH_URL: SHOP },
      { sendEmail: async (message) => void outbox.push(message) }
    )
    const admin = createAdminAuth({ ...env, BETTER_AUTH_URL: ADMIN })
    const account = {
      name: "Sky Staff",
      email: "sky@example.com",
      password: "correct horse battery staple",
    }
    await shop.handler(
      new Request(`${SHOP}/api/auth/sign-up/email`, json(SHOP, account))
    )
    const link = /https?:\/\/\S+/.exec(outbox[0].text)?.[0] ?? ""
    await shop.handler(new Request(link))

    const signIn = await admin.handler(
      new Request(`${ADMIN}/api/auth/sign-in/email`, json(ADMIN, account))
    )
    const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? ""
    expect(cookie).toMatch(/^kairo-admin\.session_token=/)

    const session = await admin.handler(
      new Request(`${ADMIN}/api/auth/get-session`, { headers: { cookie } })
    )
    expect(await session.json()).toMatchObject({ session: { app: "admin" } })
  })
})
