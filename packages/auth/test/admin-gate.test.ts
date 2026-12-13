import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { staffAccess, staffVerdict } from "../src/staff"
import {
  adminApp,
  cookieFrom,
  cookies,
  freshDatabase,
  linkIn,
  person,
  setUpOwner,
  shopApp,
  totpCode,
} from "./admin-helpers"

beforeEach(freshDatabase)

const HOUR = 60 * 60 * 1000

const access = (
  admin: ReturnType<typeof adminApp>,
  cookie: string,
  permission?: Parameters<typeof staffAccess>[2]
) => staffAccess(admin.auth, new Headers({ cookie }), permission)

/** A verified Customer Account made on the Storefront. */
async function customer() {
  const shop = shopApp()
  const account = person("Cass Customer")
  await shop.post("/sign-up/email", account)
  await shop.get(linkIn(shop.outbox[0]))
  return { shop, account }
}

describe("The Staff check", () => {
  it("lets the Owner in after the setup wizard", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)

    expect(await access(admin, cookie)).toMatchObject({
      ok: true,
      role: "owner",
    })
  })

  it("rejects a request with no session", async () => {
    const admin = adminApp()

    expect(await access(admin, "")).toEqual({ ok: false, reason: "signed-out" })
  })

  // The Admin instance never loads a Storefront row (cross-app-sessions.test.ts);
  // the Staff check refuses one anyway, should one ever reach it.
  it("rejects a session the Storefront created", () => {
    const storefrontSession = {
      session: { app: "storefront", mfaPending: false, createdAt: new Date() },
      user: { id: "u1", role: "owner" },
    }

    expect(staffVerdict(storefrontSession)).toEqual({
      ok: false,
      reason: "signed-out",
    })
  })

  it("rejects an Account without a Staff role", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const { account } = await customer()
    const signIn = await admin.post("/sign-in/email", account)

    expect(await access(admin, cookieFrom(signIn))).toEqual({
      ok: false,
      reason: "no-access",
    })
  })

  it("rejects a Staff session that skipped the second factor", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const { account } = await customer()
    // A Staff role without TOTP enrolled: password sign-in gives a session,
    // but it is still waiting for a second factor.
    await env.DB.prepare("UPDATE user SET role = 'support' WHERE email = ?")
      .bind(account.email)
      .run()
    const signIn = await admin.post("/sign-in/email", account)

    expect(await access(admin, cookieFrom(signIn))).toEqual({
      ok: false,
      reason: "second-factor-required",
    })
  })

  it("checks the Staff role's permissions", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    await env.DB.prepare(
      "UPDATE user SET role = 'support' WHERE role = 'owner'"
    ).run()

    expect(await access(admin, cookie, { order: ["read"] })).toMatchObject({
      ok: true,
    })
    expect(await access(admin, cookie, { order: ["write"] })).toEqual({
      ok: false,
      reason: "forbidden",
    })
  })
})

describe("The Staff check for sensitive actions", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("needs a session younger than 10 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const check = () =>
      staffAccess(admin.auth, new Headers({ cookie }), undefined, {
        fresh: true,
      })

    vi.setSystemTime(start + 9 * 60 * 1000)
    expect(await check()).toMatchObject({ ok: true })

    vi.setSystemTime(start + 10 * 60 * 1000 + 1000)
    expect(await check()).toEqual({ ok: false, reason: "stale-session" })
    expect(await access(admin, cookie)).toMatchObject({ ok: true })
  })
})

describe("Admin sign-in", () => {
  it("asks for the TOTP code after the password and sets no session until then", async () => {
    const admin = adminApp()
    const { owner, totpURI } = await setUpOwner(admin)

    const signIn = await admin.post("/sign-in/email", owner)

    expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true })
    expect(cookieFrom(signIn)).toBe("")
    const challenge = cookieFrom(signIn, "two_factor")
    const verify = await admin.post(
      "/two-factor/verify-totp",
      { code: await totpCode(totpURI) },
      challenge
    )
    expect(await access(admin, cookieFrom(verify))).toMatchObject({ ok: true })
  })

  it("rejects a wrong TOTP code", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    const signIn = await admin.post("/sign-in/email", owner)

    const verify = await admin.post(
      "/two-factor/verify-totp",
      { code: "000000" },
      cookies(cookieFrom(signIn, "two_factor"))
    )

    expect(verify.status).toBe(401)
    expect(cookieFrom(verify)).toBe("")
  })

  it("accepts a backup code instead of the TOTP code, each code once", async () => {
    const admin = adminApp()
    const { owner, backupCodes } = await setUpOwner(admin)
    const backupSignIn = async () => {
      const signIn = await admin.post("/sign-in/email", owner)
      return admin.post(
        "/two-factor/verify-backup-code",
        { code: backupCodes[0] },
        cookieFrom(signIn, "two_factor")
      )
    }

    const first = await backupSignIn()
    expect(await access(admin, cookieFrom(first))).toMatchObject({ ok: true })

    const reused = await backupSignIn()
    expect(reused.status).toBe(401)
    expect(cookieFrom(reused)).toBe("")
  })

  it("leaves the Storefront signing the Owner in without TOTP", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    const shop = shopApp()

    const signIn = await shop.post("/sign-in/email", owner)

    expect(await signIn.json()).not.toHaveProperty("twoFactorRedirect")
    expect(cookieFrom(signIn)).toMatch(/^kairo-shop\.session_token=/)
  })
})

describe("Admin sessions", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("end 12 hours after sign-in, however much they are used", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    // Through the HTTP endpoint: clearing an expired cookie from auth.api needs a
    // TanStack Start request (see ticket-10 handoff).
    const session = async () =>
      (await admin.get("/get-session", cookie)).json<{
        session: { expiresAt: string }
      } | null>()

    vi.setSystemTime(start + 11 * HOUR)
    expect((await session())?.session.expiresAt).toBe(
      new Date(start + 12 * HOUR).toISOString()
    )

    vi.setSystemTime(start + 12 * HOUR + 1000)
    expect(await session()).toBeNull()
  })
})
