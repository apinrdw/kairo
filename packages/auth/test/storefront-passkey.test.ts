import { describe, expect, it } from "vitest"
import { setup, verifiedSignIn } from "./storefront-harness"
import type { Storefront } from "./storefront-harness"
import { createCredential, getAssertion } from "./virtual-authenticator"
import type { Credential } from "./virtual-authenticator"

/** The `name=value` pairs of every cookie a response sets. */
function cookiesFrom(response: Response) {
  return response.headers.getSetCookie().map((c) => c.split(";")[0])
}

const join = (...cookies: Array<string | undefined>) =>
  cookies.filter(Boolean).join("; ")

interface StoredPasskey {
  id: string
  name: string | null
  credentialID: string
}

/** Runs the registration ceremony for the signed-in Customer behind `session`. */
async function registerPasskey(
  ctx: Storefront,
  session: string,
  name = "My laptop"
) {
  const options = await ctx.get(
    `${ctx.origin}/api/auth/passkey/generate-register-options`,
    { cookie: session }
  )
  expect(options.status).toBe(200)
  const { credential, response } = await createCredential(
    await options.json(),
    ctx.origin
  )
  const verify = await ctx.post(
    "/passkey/verify-registration",
    { response, name },
    { cookie: join(session, ...cookiesFrom(options)) }
  )
  return { credential, verify }
}

async function listPasskeys(ctx: Storefront, session: string) {
  const response = await ctx.get(
    `${ctx.origin}/api/auth/passkey/list-user-passkeys`,
    { cookie: session }
  )
  expect(response.status).toBe(200)
  return response.json<Array<StoredPasskey>>()
}

/**
 * Runs the sign-in ceremony with no session, as the sign-in page does, including
 * browser autofill (conditional UI): the server can't know who is signing in, so
 * the authenticator picks a discoverable credential itself.
 */
async function signInWithPasskey(ctx: Storefront, credential: Credential) {
  const options = await ctx.get(
    `${ctx.origin}/api/auth/passkey/generate-authenticate-options`
  )
  expect(options.status).toBe(200)
  const body = await options.json<{
    challenge: string
    rpId: string
    allowCredentials?: Array<unknown>
  }>()
  const response = await getAssertion(credential, body, ctx.origin)
  const verify = await ctx.post(
    "/passkey/verify-authentication",
    { response },
    { cookie: join(...cookiesFrom(options)) }
  )
  return { options: body, verify }
}

describe("Storefront passkeys", () => {
  it("lets a signed-in Customer register a passkey and see it listed", async () => {
    const ctx = setup()
    const session = await verifiedSignIn(ctx)

    const { credential, verify } = await registerPasskey(ctx, session)

    expect(verify.status).toBe(200)
    expect(await listPasskeys(ctx, session)).toMatchObject([
      { name: "My laptop", credentialID: credential.id },
    ])
  })

  it("lets a Customer remove one of their passkeys", async () => {
    const ctx = setup()
    const session = await verifiedSignIn(ctx)
    await registerPasskey(ctx, session, "Phone")
    await registerPasskey(ctx, session, "Laptop")
    const [phone] = (await listPasskeys(ctx, session)).filter(
      (p) => p.name === "Phone"
    )

    const remove = await ctx.post(
      "/passkey/delete-passkey",
      { id: phone.id },
      { cookie: session }
    )

    expect(remove.status).toBe(200)
    expect(await listPasskeys(ctx, session)).toMatchObject([{ name: "Laptop" }])
  })

  it("won't let a Customer remove someone else's passkey", async () => {
    const ctx = setup()
    const owner = await verifiedSignIn(ctx)
    await registerPasskey(ctx, owner)
    const [passkey] = await listPasskeys(ctx, owner)
    const intruder = await verifiedSignIn(ctx)

    const remove = await ctx.post(
      "/passkey/delete-passkey",
      { id: passkey.id },
      { cookie: intruder }
    )

    expect(remove.status).toBeGreaterThanOrEqual(400)
    expect(await listPasskeys(ctx, owner)).toHaveLength(1)
  })
})

describe("Storefront passkey sign-in", () => {
  it("signs a Customer in with a passkey, including through autofill", async () => {
    const ctx = setup()
    const { credential } = await registerPasskey(ctx, await verifiedSignIn(ctx))

    const { options, verify } = await signInWithPasskey(ctx, credential)

    // Autofill needs options that don't name the credentials up front.
    expect(options.allowCredentials ?? []).toEqual([])
    expect(verify.status).toBe(200)
    const session = cookiesFrom(verify).find((c) =>
      c.startsWith("kairo-shop.session_token=")
    )
    const me = await ctx.get(`${ctx.origin}/api/auth/get-session`, {
      cookie: session ?? "",
    })
    expect(await me.json()).toMatchObject({ session: { app: "storefront" } })
  })

  it("rejects a passkey that was never registered", async () => {
    const ctx = setup()
    const { credential } = await registerPasskey(ctx, await verifiedSignIn(ctx))
    const stranger = { ...credential, id: "bm90LXJlZ2lzdGVyZWQ" }

    const { verify } = await signInWithPasskey(ctx, stranger)

    expect(verify.status).toBeGreaterThanOrEqual(400)
    expect(verify.headers.get("set-cookie") ?? "").not.toContain(
      "session_token="
    )
  })
})

describe("Storefront passkeys are tied to the Storefront hostname", () => {
  const SHOP = "https://shop.kairo.example"

  it("registers passkeys for the Storefront's own hostname", async () => {
    const ctx = setup(SHOP)
    const session = await verifiedSignIn(ctx)

    const options = await ctx.get(
      `${SHOP}/api/auth/passkey/generate-register-options`,
      { cookie: session }
    )

    expect(await options.json()).toMatchObject({
      rp: { id: "shop.kairo.example", name: "Kairo" },
    })
  })

  it("rejects a passkey made for another hostname", async () => {
    const ctx = setup(SHOP)
    const { credential } = await registerPasskey(ctx, await verifiedSignIn(ctx))
    const forAdmin = { ...credential, rpID: "admin.kairo.example" }

    const { options, verify } = await signInWithPasskey(ctx, forAdmin)

    expect(options.rpId).toBe("shop.kairo.example")
    expect(verify.status).toBeGreaterThanOrEqual(400)
  })

  it("rejects a sign-in ceremony run from another origin", async () => {
    const ctx = setup(SHOP)
    const { credential } = await registerPasskey(ctx, await verifiedSignIn(ctx))
    const options = await ctx.get(
      `${SHOP}/api/auth/passkey/generate-authenticate-options`
    )
    const response = await getAssertion(
      credential,
      await options.json(),
      "https://evil.example"
    )

    const verify = await ctx.post(
      "/passkey/verify-authentication",
      { response },
      { cookie: join(...cookiesFrom(options)) }
    )

    expect(verify.status).toBeGreaterThanOrEqual(400)
  })
})
