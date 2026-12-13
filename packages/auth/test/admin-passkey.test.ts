import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { staffAccess } from "../src/staff"
import {
  adminApp,
  cookieFrom,
  cookies,
  freshDatabase,
  linkIn,
  person,
  SETUP_TOKEN,
  setUpOwner,
  shopApp,
} from "./admin-helpers"
import { signInCookie } from "./storefront-harness"
import { createCredential, getAssertion } from "./virtual-authenticator"
import type { Credential } from "./virtual-authenticator"

beforeEach(freshDatabase)

type Admin = ReturnType<typeof adminApp>

interface StoredPasskey {
  id: string
  name: string | null
  credentialID: string
}

/** Every cookie a response sets, as one Cookie header (the WebAuthn challenge rides on it). */
const setCookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

/** Runs the registration ceremony for the Admin session behind `session`. */
async function registerPasskey(admin: Admin, session: string, name = "Laptop") {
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

async function listPasskeys(admin: Admin, session: string) {
  const response = await admin.get("/passkey/list-user-passkeys", session)
  expect(response.status).toBe(200)
  return response.json<Array<StoredPasskey>>()
}

/** Runs the sign-in ceremony with no session, as the Admin sign-in page does. */
async function signInWithPasskey(admin: Admin, credential: Credential) {
  const options = await admin.get("/passkey/generate-authenticate-options")
  expect(options.status).toBe(200)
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

/** The Owner with a passkey enrolled, ready to sign in with it alone. */
async function ownerWithPasskey(admin: Admin) {
  const owner = await setUpOwner(admin)
  const { credential } = await registerPasskey(admin, owner.cookie)
  if (!credential) throw new Error("passkey not registered")
  return { ...owner, credential }
}

const access = (admin: Admin, cookie: string) =>
  staffAccess(admin.auth, new Headers({ cookie }))

describe("Admin passkeys", () => {
  it("lets a Staff member enroll a passkey and see it listed", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)

    const { verify, credential } = await registerPasskey(admin, cookie, "Mac")

    expect(verify.status).toBe(200)
    expect(await listPasskeys(admin, cookie)).toMatchObject([
      { name: "Mac", credentialID: credential?.id },
    ])
  })

  it("lets a Staff member remove one of their passkeys", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    await registerPasskey(admin, cookie, "Phone")
    await registerPasskey(admin, cookie, "Laptop")
    const [phone] = (await listPasskeys(admin, cookie)).filter(
      (p) => p.name === "Phone"
    )

    const remove = await admin.post(
      "/passkey/delete-passkey",
      { id: phone.id },
      cookie
    )

    expect(remove.status).toBe(200)
    expect(await listPasskeys(admin, cookie)).toMatchObject([
      { name: "Laptop" },
    ])
  })

  it("ties Admin passkeys to the Admin hostname", async () => {
    const admin = adminApp("https://admin.kairo.example")
    const { cookie } = await setUpOwner(admin)

    const options = await admin.get(
      "/passkey/generate-register-options",
      cookie
    )

    expect(await options.json()).toMatchObject({
      rp: { id: "admin.kairo.example", name: "Kairo Admin" },
      authenticatorSelection: { userVerification: "required" },
    })
  })

  it("lets a session without a second factor enroll the Account's first passkey", async () => {
    const admin = adminApp()
    // Email verification signs the Account in, but proves no second factor.
    const account = person()
    await admin.post("/staff/setup/sign-up", {
      ...account,
      setupToken: SETUP_TOKEN,
    })
    const pending = cookieFrom(await admin.get(linkIn(admin.outbox.at(-1)!)))

    const { verify } = await registerPasskey(admin, pending)

    expect(verify.status).toBe(200)
  })

  it("won't enroll a passkey from a session that skipped the second factor once the Account has one", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    // The Owner (TOTP enrolled) in a session that skipped the second factor.
    await env.DB.prepare("UPDATE session SET mfa_pending = 1").run()

    const { verify } = await registerPasskey(admin, cookie)

    expect(verify.status).toBe(403)
    const list = await admin.get("/passkey/list-user-passkeys", cookie)
    expect(list.status).toBe(403)
  })

  it("needs a fresh session to enroll a passkey", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    vi.setSystemTime(Date.now() + 11 * 60 * 1000)

    const { verify } = await registerPasskey(admin, cookie)

    expect(verify.status).toBe(403)
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("Admin passkey sign-in", () => {
  it("gives a usable Admin session with no TOTP step", async () => {
    const admin = adminApp()
    const { credential } = await ownerWithPasskey(admin)

    const verify = await signInWithPasskey(admin, credential)

    expect(verify.status).toBe(200)
    const session = cookieFrom(verify)
    expect(session).toMatch(/^kairo-admin\.session_token=/)
    expect(await access(admin, session)).toMatchObject({
      ok: true,
      role: "owner",
    })
  })

  it("won't accept a Storefront passkey, even on a shared hostname", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    // The Owner's Account also has a Storefront passkey; on localhost both apps share
    // the rpID, so only the separate Admin passkey store keeps it out.
    const shop = shopApp()
    const shopSession = await signInCookie(shop, owner.email, owner.password)
    const options = await shop.get(
      `${shop.origin}/api/auth/passkey/generate-register-options`,
      { cookie: shopSession }
    )
    const { credential, response } = await createCredential(
      await options.json(),
      shop.origin
    )
    const saved = await shop.post(
      "/passkey/verify-registration",
      { response },
      { cookie: cookies(shopSession, setCookies(options)) }
    )
    expect(saved.status).toBe(200)

    const verify = await signInWithPasskey(admin, credential)

    expect(verify.status).toBe(401)
    expect(cookieFrom(verify)).toBe("")
  })
})
