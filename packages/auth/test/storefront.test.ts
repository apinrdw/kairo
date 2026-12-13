import { env } from "cloudflare:workers"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { EmailMessage } from "@workspace/email"
import { createStorefrontAuth } from "../src/storefront"

const ORIGIN = "http://localhost:3000"

function setup() {
  const outbox: Array<EmailMessage> = []
  const auth = createStorefrontAuth(
    { ...env, BETTER_AUTH_URL: ORIGIN },
    { sendEmail: async (message) => void outbox.push(message) }
  )
  const post = (path: string, body: unknown, headers: HeadersInit = {}) =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          ...headers,
        },
        body: JSON.stringify(body),
      })
    )
  const get = (url: string, headers: HeadersInit = {}) =>
    auth.handler(new Request(url, { headers }))
  return { auth, outbox, post, get }
}

function verificationLink(message: EmailMessage) {
  const link = /https?:\/\/\S+/.exec(message.text)?.[0]
  if (!link) throw new Error(`no link in email: ${message.text}`)
  return link
}

async function verifiedSignIn(ctx: ReturnType<typeof setup>) {
  const { name, email, password } = shopper()
  await ctx.post("/sign-up/email", { name, email, password })
  await ctx.get(verificationLink(ctx.outbox[0]))
  const signIn = await ctx.post("/sign-in/email", { email, password })
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("sign-in set no cookie")
  return cookie
}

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

let counter = 0
const shopper = () => ({
  name: "Sam Shopper",
  email: `sam${++counter}@example.com`,
  password: "correct horse battery staple",
})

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
