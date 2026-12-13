import { env } from "cloudflare:workers"
import type { EmailMessage } from "@workspace/email"
import { createStorefrontAuth } from "../src/storefront"

export const ORIGIN = "http://localhost:3000"

export function setup() {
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

export function verificationLink(message: EmailMessage) {
  const link = /https?:\/\/\S+/.exec(message.text)?.[0]
  if (!link) throw new Error(`no link in email: ${message.text}`)
  return link
}

export async function verifiedSignIn(
  ctx: ReturnType<typeof setup>,
  { name, email, password } = shopper()
) {
  await ctx.post("/sign-up/email", { name, email, password })
  await ctx.get(verificationLink(ctx.outbox.at(-1)!))
  const signIn = await ctx.post("/sign-in/email", { email, password })
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("sign-in set no cookie")
  return cookie
}

export interface SessionBody {
  session: { app: string; expiresAt: string }
  user: { email: string; emailVerified: boolean }
}

/** What GET /get-session returns for a cookie, as the browser sees it. */
export async function getSession(ctx: ReturnType<typeof setup>, cookie: string) {
  const response = await ctx.get(`${ORIGIN}/api/auth/get-session`, { cookie })
  return response.json<SessionBody | null>()
}

export const expiry = (body: SessionBody | null) =>
  body ? new Date(body.session.expiresAt).getTime() : null

export const DAY = 24 * 60 * 60 * 1000

let counter = 0
export const shopper = () => ({
  name: "Sam Shopper",
  email: `sam${++counter}@example.com`,
  password: "correct horse battery staple",
})
