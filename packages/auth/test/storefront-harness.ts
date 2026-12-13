import { env } from "cloudflare:workers"
import { expect } from "vitest"
import type { EmailMessage } from "@workspace/email"
import { createStorefrontAuth } from "../src/storefront"

export const ORIGIN = "http://localhost:3000"

/** A Storefront instance driven through its HTTP handler, with a captured outbox. */
export function setup(origin = ORIGIN) {
  const outbox: Array<EmailMessage> = []
  const auth = createStorefrontAuth(
    { ...env, BETTER_AUTH_URL: origin },
    {
      sendEmail: async (message) => void outbox.push(message),
      rateLimit: false,
    }
  )
  const post = (path: string, body: unknown, headers: HeadersInit = {}) =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          ...headers,
        },
        body: JSON.stringify(body),
      })
    )
  const get = (url: string, headers: HeadersInit = {}) =>
    auth.handler(new Request(url, { headers }))
  return { auth, outbox, origin, post, get }
}

export type Storefront = ReturnType<typeof setup>

export function verificationLink(message: EmailMessage) {
  const link = /https?:\/\/\S+/.exec(message.text)?.[0]
  if (!link) throw new Error(`no link in email: ${message.text}`)
  return link
}

/** Signs up a new Customer, verifies their email and signs in; returns the session cookie. */
export async function verifiedSignIn(
  ctx: Storefront,
  overrides: Partial<ReturnType<typeof shopper>> = {}
) {
  const { name, email, password } = { ...shopper(), ...overrides }
  await ctx.post("/sign-up/email", { name, email, password })
  await ctx.get(verificationLink(ctx.outbox.at(-1)!))
  return signInCookie(ctx, email, password)
}

export async function signInCookie(
  ctx: Storefront,
  email: string,
  password: string
) {
  const response = await ctx.post("/sign-in/email", { email, password })
  const cookie = response.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("sign-in set no cookie")
  return cookie
}

/** Asks for a reset and follows the emailed link to the token it hands the reset page. */
export async function requestResetToken(ctx: Storefront, email: string) {
  ctx.outbox.length = 0
  await ctx.post("/request-password-reset", {
    email,
    redirectTo: "/reset-password",
  })
  const link = await ctx.get(verificationLink(ctx.outbox[0]))
  const location = new URL(link.headers.get("location") ?? "", ctx.origin)
  expect(location.pathname).toBe("/reset-password")
  const token = location.searchParams.get("token")
  if (!token) throw new Error(`reset link gave no token: ${location.href}`)
  return token
}

export interface SessionBody {
  session: { app: string; expiresAt: string }
  user: { email: string; emailVerified: boolean }
}

/** What GET /get-session returns for a cookie, as the browser sees it. */
export async function getSession(ctx: Storefront, cookie: string) {
  const response = await ctx.get(`${ctx.origin}/api/auth/get-session`, {
    cookie,
  })
  return response.json<SessionBody | null>()
}

export const expiry = (body: SessionBody | null) =>
  body ? new Date(body.session.expiresAt).getTime() : null

export const DAY = 24 * 60 * 60 * 1000

let counter = 0
export const shopper = () => ({
  name: "Sam Shopper",
  email: `sam${++counter}-${crypto.randomUUID()}@example.com`,
  password: "correct horse battery staple",
})
