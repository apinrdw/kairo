import { env } from "cloudflare:workers"
import type { EmailMessage } from "@workspace/email"
import { createStorefrontAuth } from "../src/storefront"

export const ORIGIN = "http://localhost:3000"

/** A Storefront instance driven through its HTTP handler, with a captured outbox. */
export function setup(origin = ORIGIN) {
  const outbox: Array<EmailMessage> = []
  const auth = createStorefrontAuth(
    { ...env, BETTER_AUTH_URL: origin },
    { sendEmail: async (message) => void outbox.push(message) }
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

let counter = 0
export const shopper = () => ({
  name: "Sam Shopper",
  email: `sam${++counter}-${crypto.randomUUID()}@example.com`,
  password: "correct horse battery staple",
})

/** Signs up a new Customer, verifies their email and signs in; returns the session cookie. */
export async function verifiedSignIn(ctx: Storefront) {
  const { name, email, password } = shopper()
  await ctx.post("/sign-up/email", { name, email, password })
  await ctx.get(verificationLink(ctx.outbox.at(-1)!))
  const signIn = await ctx.post("/sign-in/email", { email, password })
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("sign-in set no cookie")
  return cookie
}
