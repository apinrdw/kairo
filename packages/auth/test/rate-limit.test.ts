import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { createAdminAuth } from "../src/admin"
import { createStorefrontAuth } from "../src/storefront"
import { SETUP_TOKEN, freshDatabase } from "./admin-helpers"

beforeEach(freshDatabase)

// The harnesses switch rate limiting off; these instances keep the production default.
const SHOP = "http://localhost:3000"
const ADMIN = "http://localhost:3001"
const shop = createStorefrontAuth(
  { ...env, BETTER_AUTH_URL: SHOP },
  { sendEmail: async () => {} }
)
const admin = createAdminAuth(
  { ...env, BETTER_AUTH_URL: ADMIN, ADMIN_SETUP_TOKEN: SETUP_TOKEN },
  { sendEmail: async () => {} }
)

const post = (
  auth: { handler: (r: Request) => Promise<Response> },
  origin: string,
  path: string,
  body: unknown,
  ip = "203.0.113.7"
) =>
  auth.handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        "cf-connecting-ip": ip,
      },
      body: JSON.stringify(body),
    })
  )

const wrongPassword = {
  email: "nobody@example.com",
  password: "not the right password",
}

async function statuses(times: number, send: () => Promise<Response>) {
  const result: Array<number> = []
  for (let i = 0; i < times; i++) result.push((await send()).status)
  return result
}

describe("Rate limits", () => {
  it("allow 5 password sign-ins a minute per IP, stored in the database", async () => {
    const result = await statuses(6, () =>
      post(shop, SHOP, "/sign-in/email", wrongPassword)
    )

    expect(result.slice(0, 5).every((s) => s === 401)).toBe(true)
    expect(result[5]).toBe(429)
    const rows = await env.DB.prepare(
      "SELECT count(*) AS n FROM rate_limit"
    ).first<{ n: number }>("n")
    expect(rows).toBeGreaterThan(0)
    // Another IP has its own budget.
    expect(
      (await post(shop, SHOP, "/sign-in/email", wrongPassword, "198.51.100.1"))
        .status
    ).toBe(401)
  })

  it("allow 5 TOTP attempts a minute per IP on the Admin", async () => {
    const result = await statuses(6, () =>
      post(admin, ADMIN, "/two-factor/verify-totp", { code: "000000" })
    )

    expect(result.slice(0, 5)).not.toContain(429)
    expect(result[5]).toBe(429)
  })

  it("allow 5 passkey sign-in attempts a minute per IP on the Admin", async () => {
    const result = await statuses(6, () =>
      post(admin, ADMIN, "/passkey/verify-authentication", { response: {} })
    )

    expect(result.slice(0, 5)).not.toContain(429)
    expect(result[5]).toBe(429)
  })

  it("allow 5 password changes a minute per IP on the Storefront", async () => {
    const result = await statuses(6, () =>
      post(shop, SHOP, "/change-password", {
        currentPassword: "x",
        newPassword: "y",
      })
    )

    expect(result.slice(0, 5)).not.toContain(429)
    expect(result[5]).toBe(429)
  })
})
