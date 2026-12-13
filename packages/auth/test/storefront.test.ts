import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ORIGIN,
  setup,
  shopper,
  verificationLink,
  verifiedSignIn,
} from "./storefront-harness"

interface SessionBody {
  session: { app: string; expiresAt: string }
}

/** What GET /get-session returns for a cookie, as the browser sees it. */
async function getSession(ctx: ReturnType<typeof setup>, cookie: string) {
  const response = await ctx.get(`${ORIGIN}/api/auth/get-session`, { cookie })
  return response.json<SessionBody | null>()
}

const expiry = (body: SessionBody | null) =>
  body ? new Date(body.session.expiresAt).getTime() : null

const DAY = 24 * 60 * 60 * 1000

describe("Storefront email + password", () => {
  it("lets a Shopper sign up, verify their email from the link, and sign in", async () => {
    const { outbox, post, get } = setup()
    const { name, email, password } = shopper()

    const signUp = await post("/sign-up/email", { name, email, password })
    expect(signUp.status).toBe(200)

    expect(outbox).toHaveLength(1)
    expect(outbox[0].to).toBe(email)
    const verify = await get(verificationLink(outbox[0]))
    expect(verify.status).toBeLessThan(400)

    const signIn = await post("/sign-in/email", { email, password })
    expect(signIn.status).toBe(200)
    expect(signIn.headers.get("set-cookie")).toContain(
      "kairo-shop.session_token="
    )
  })

  it("refuses sign-in before the email is verified, says why, and re-sends the link", async () => {
    const { outbox, post } = setup()
    const { name, email, password } = shopper()
    await post("/sign-up/email", { name, email, password })

    const signIn = await post("/sign-in/email", { email, password })

    expect(signIn.status).toBe(403)
    expect(await signIn.json()).toMatchObject({
      code: "EMAIL_NOT_VERIFIED",
      message: "Email not verified",
    })
    expect(signIn.headers.get("set-cookie")).toBeNull()
    expect(outbox).toHaveLength(2)
    expect(outbox[1].to).toBe(email)
  })
})

describe("Storefront sessions", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("are tagged as created by the Storefront", async () => {
    const ctx = setup()
    const cookie = await verifiedSignIn(ctx)

    const body = await getSession(ctx, cookie)

    expect(body?.session.app).toBe("storefront")
  })

  it("last 30 days and roll forward with use", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z")
    vi.setSystemTime(start)
    const ctx = setup()
    const cookie = await verifiedSignIn(ctx)

    expect(expiry(await getSession(ctx, cookie))).toBe(
      start.getTime() + 30 * DAY
    )

    vi.setSystemTime(start.getTime() + 2 * DAY)
    await getSession(ctx, cookie)
    expect(expiry(await getSession(ctx, cookie))).toBe(
      start.getTime() + 32 * DAY
    )
  })

  it("end after 30 days without use", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z")
    vi.setSystemTime(start)
    const ctx = setup()
    const cookie = await verifiedSignIn(ctx)

    vi.setSystemTime(start.getTime() + 30 * DAY + 1000)

    expect(await getSession(ctx, cookie)).toBeNull()
  })
})
