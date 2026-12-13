import { applyD1Migrations, reset } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { createOTP } from "@better-auth/utils/otp"
import type { EmailMessage } from "@workspace/email"
import { createAdminAuth } from "../src/admin"
import { verificationLink as linkIn } from "./storefront-harness"
import { createCredential, getAssertion } from "./virtual-authenticator"
import type { Credential } from "./virtual-authenticator"

const ADMIN = "http://localhost:3001"
export { setup as shopApp } from "./storefront-harness"
export { linkIn }

export const SETUP_TOKEN = "test-setup-token"

/** Wipes D1 so each test starts on a fresh deployment (no Owner yet). */
export async function freshDatabase() {
  await reset()
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
}

type Handler = (request: Request) => Promise<Response>

function client(origin: string, handler: Handler) {
  const post = (path: string, body: unknown, cookie = "") =>
    handler(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie },
        body: JSON.stringify(body),
      })
    )
  const get = (pathOrUrl: string, cookie = "") =>
    handler(
      new Request(
        pathOrUrl.startsWith("http")
          ? pathOrUrl
          : `${origin}/api/auth${pathOrUrl}`,
        { headers: { cookie } }
      )
    )
  return { post, get }
}

export function adminApp(origin = ADMIN) {
  const outbox: Array<EmailMessage> = []
  const auth = createAdminAuth(
    { ...env, BETTER_AUTH_URL: origin, ADMIN_SETUP_TOKEN: SETUP_TOKEN },
    {
      sendEmail: async (message) => void outbox.push(message),
      rateLimit: false,
    }
  )
  return { auth, outbox, origin, ...client(origin, auth.handler) }
}

/** The cookie a response sets (by name suffix), as `name=value`; "" if none or cleared. */
export function cookieFrom(response: Response, name = "session_token") {
  const hit = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.split("=")[0].endsWith(name) && !c.endsWith("="))
  return hit ?? ""
}

/** Joins cookies into one Cookie header, skipping empty ones. */
export const cookies = (...values: Array<string>) =>
  values.filter(Boolean).join("; ")

/** Current TOTP code for an otpauth:// URI, as an authenticator app shows it. */
export async function totpCode(totpURI: string) {
  const secret = new URL(totpURI).searchParams.get("secret") ?? ""
  return createOTP(base32Decode(secret)).totp()
}

function base32Decode(input: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const char of input.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0")
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8))
  bytes.forEach(
    (_, i) => (bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2))
  )
  return bytes
}

let counter = 0
export const person = (name = "Olive Owner") => ({
  name,
  email: `person${++counter}-${Date.now()}@example.com`,
  password: "correct horse battery staple",
})

/** Runs the wizard up to (not including) "complete": a verified Account with TOTP enrolled. */
export async function enrolledAccount(admin: ReturnType<typeof adminApp>) {
  const owner = person()
  await admin.post("/staff/setup/sign-up", {
    ...owner,
    setupToken: SETUP_TOKEN,
  })
  const verified = await admin.get(linkIn(admin.outbox.at(-1)!))
  const pending = cookieFrom(verified)
  const enable = await admin.post(
    "/two-factor/enable",
    { password: owner.password },
    pending
  )
  const { totpURI, backupCodes } = await enable.json<{
    totpURI: string
    backupCodes: Array<string>
  }>()
  const confirm = await admin.post(
    "/two-factor/verify-totp",
    { code: await totpCode(totpURI) },
    pending
  )
  return {
    owner,
    totpURI,
    cookie: cookieFrom(confirm),
    backupCodes,
    confirm,
  }
}

/** A finished setup wizard: the first Owner, with a usable Admin session cookie. */
export async function setUpOwner(admin: ReturnType<typeof adminApp>) {
  const account = await enrolledAccount(admin)
  const complete = await admin.post(
    "/staff/setup/complete",
    { setupToken: SETUP_TOKEN },
    account.cookie
  )
  if (complete.status !== 200) throw new Error("setup did not complete")
  return account
}

/** Every cookie a response sets, as one Cookie header (the WebAuthn challenge rides on it). */
export const setCookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

/** Runs the registration ceremony for the Admin session behind `session`. */
export async function registerPasskey(
  admin: ReturnType<typeof adminApp>,
  session: string,
  name = "Laptop"
) {
  const options = await admin.get("/passkey/generate-register-options", session)
  if (options.status !== 200) return { options, verify: options }
  const { credential, response } = await createCredential(
    await options.json(),
    admin.origin
  )
  const verify = await admin.post(
    "/passkey/verify-registration",
    { response, name },
    cookies(session, setCookies(options))
  )
  return { options, verify, credential }
}

/** Runs the sign-in ceremony with no session, as the Admin sign-in page does. */
export async function signInWithPasskey(
  admin: ReturnType<typeof adminApp>,
  credential: Credential
) {
  const options = await admin.get("/passkey/generate-authenticate-options")
  if (options.status !== 200) throw new Error("no authentication options")
  const response = await getAssertion(
    credential,
    await options.json(),
    admin.origin
  )
  return admin.post(
    "/passkey/verify-authentication",
    { response },
    setCookies(options)
  )
}

/** Invites a new person with `role` and walks them through acceptance. */
export async function addStaff(
  admin: ReturnType<typeof adminApp>,
  ownerCookie: string,
  role: string
) {
  const who = person(`${role} person`)
  await admin.post(
    "/staff/invitations/send",
    { email: who.email, role },
    ownerCookie
  )
  const token = linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
  await admin.post("/staff/invitations/sign-up", { token, ...who })
  const pending = cookieFrom(
    await admin.post("/sign-in/email", {
      email: who.email,
      password: who.password,
    })
  )
  const enable = await admin.post(
    "/two-factor/enable",
    { password: who.password },
    pending
  )
  const { totpURI } = await enable.json<{ totpURI: string }>()
  const cookie = cookieFrom(
    await admin.post(
      "/two-factor/verify-totp",
      { code: await totpCode(totpURI) },
      pending
    )
  )
  const accept = await admin.post(
    "/staff/invitations/accept",
    { token },
    cookie
  )
  if (accept.status !== 200)
    throw new Error(`accept failed: ${accept.status} ${await accept.text()}`)
  return { ...who, cookie, totpURI, id: await userId(who.email) }
}

export const userId = async (email: string) =>
  String(
    await env.DB.prepare("SELECT id FROM user WHERE email = ?")
      .bind(email)
      .first("id")
  )
