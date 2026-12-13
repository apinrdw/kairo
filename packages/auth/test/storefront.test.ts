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

async function verifiedSignIn(
  ctx: ReturnType<typeof setup>,
  overrides: Partial<ReturnType<typeof shopper>> = {}
) {
  const { name, email, password } = { ...shopper(), ...overrides }
  await ctx.post("/sign-up/email", { name, email, password })
  await ctx.get(verificationLink(ctx.outbox[0]))
  return signInCookie(ctx, email, password)
}

async function signInCookie(
  ctx: ReturnType<typeof setup>,
  email: string,
  password: string
) {
  const response = await ctx.post("/sign-in/email", { email, password })
  const cookie = response.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("sign-in set no cookie")
  return cookie
}

/** Asks for a reset and follows the emailed link to the token it hands the reset page. */
async function requestResetToken(ctx: ReturnType<typeof setup>, email: string) {
  ctx.outbox.length = 0
  await ctx.post("/request-password-reset", {
    email,
    redirectTo: "/reset-password",
  })
  const link = await ctx.get(verificationLink(ctx.outbox[0]))
  const location = new URL(link.headers.get("location") ?? "", ORIGIN)
  expect(location.pathname).toBe("/reset-password")
  const token = location.searchParams.get("token")
  if (!token) throw new Error(`reset link gave no token: ${location.href}`)
  return token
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

describe("Storefront password reset", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("emails a reset link, and answers the same whether or not the email exists", async () => {
    const ctx = setup()
    const { email } = shopper()
    await verifiedSignIn(ctx, { email })
    ctx.outbox.length = 0

    const known = await ctx.post("/request-password-reset", {
      email,
      redirectTo: "/reset-password",
    })
    const unknown = await ctx.post("/request-password-reset", {
      email: "nobody@example.com",
      redirectTo: "/reset-password",
    })

    expect(known.status).toBe(200)
    expect(unknown.status).toBe(200)
    expect(await unknown.json()).toEqual(await known.json())
    expect(ctx.outbox).toHaveLength(1)
    expect(ctx.outbox[0].to).toBe(email)
    expect(ctx.outbox[0].subject).toMatch(/reset/i)
  })

  it("sets a new password from the link, and the link works only once", async () => {
    const ctx = setup()
    const { email, password } = shopper()
    await verifiedSignIn(ctx, { email, password })
    const token = await requestResetToken(ctx, email)
    const newPassword = "a brand new passphrase"

    const reset = await ctx.post("/reset-password", { newPassword, token })
    expect(reset.status).toBe(200)

    expect((await ctx.post("/sign-in/email", { email, password })).status).toBe(
      401
    )
    expect(
      (await ctx.post("/sign-in/email", { email, password: newPassword }))
        .status
    ).toBe(200)

    const again = await ctx.post("/reset-password", {
      newPassword: "yet another passphrase",
      token,
    })
    expect(again.status).toBe(400)
    expect(await again.json()).toMatchObject({ code: "INVALID_TOKEN" })
  })

  it("rejects a link more than an hour old", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z")
    vi.setSystemTime(start)
    const ctx = setup()
    const { email, password } = shopper()
    await verifiedSignIn(ctx, { email, password })
    const token = await requestResetToken(ctx, email)

    vi.setSystemTime(start.getTime() + 61 * 60 * 1000)

    const reset = await ctx.post("/reset-password", {
      newPassword: "a brand new passphrase",
      token,
    })
    expect(reset.status).toBe(400)
    expect(await reset.json()).toMatchObject({ code: "INVALID_TOKEN" })
    expect((await ctx.post("/sign-in/email", { email, password })).status).toBe(
      200
    )
  })

  it("signs the Account out of its other sessions", async () => {
    const ctx = setup()
    const { email, password } = shopper()
    const laptop = await verifiedSignIn(ctx, { email, password })
    const phone = await signInCookie(ctx, email, password)
    const token = await requestResetToken(ctx, email)

    await ctx.post("/reset-password", {
      newPassword: "a brand new passphrase",
      token,
    })

    expect(await getSession(ctx, laptop)).toBeNull()
    expect(await getSession(ctx, phone)).toBeNull()
  })
})
