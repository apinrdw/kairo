import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { enrollmentNeeded, staffAccess } from "../src/staff"
import {
  addStaff,
  adminApp,
  cookieFrom,
  freshDatabase,
  person,
  registerPasskey,
  setUpOwner,
  shopApp,
  signInWithPasskey,
  totpCode,
  userId,
} from "./admin-helpers"

type Admin = ReturnType<typeof adminApp>

beforeEach(freshDatabase)
afterEach(() => {
  vi.useRealTimers()
})

const MINUTE = 60 * 1000

const reset = (admin: Admin, cookie: string, id: string) =>
  admin.post("/staff/members/reset-factors", { userId: id }, cookie)

const access = (admin: Admin, cookie: string) =>
  staffAccess(admin.auth, new Headers({ cookie }))

const count = (sql: string, id: string) =>
  env.DB.prepare(sql).bind(id).first<number>("n")

/** What the Account still holds: TOTP (secret + backup codes), Admin passkeys, sessions. */
async function factorsOf(id: string) {
  return {
    totpEnabled: await count(
      "SELECT two_factor_enabled AS n FROM user WHERE id = ?",
      id
    ),
    totpRows: await count(
      "SELECT count(*) AS n FROM two_factor WHERE user_id = ?",
      id
    ),
    passkeys: await count(
      "SELECT count(*) AS n FROM admin_passkey WHERE user_id = ?",
      id
    ),
    adminSessions: await count(
      "SELECT count(*) AS n FROM session WHERE app = 'admin' AND user_id = ?",
      id
    ),
  }
}

const resetEvents = () =>
  env.DB.prepare(
    `SELECT actor_user_id, subject_user_id, subject_email, details
     FROM staff_audit_event WHERE action = 'factors.reset'`
  )
    .all()
    .then((r) => r.results)

/** An Owner, plus a Manager with TOTP and an Admin passkey. */
async function ownerAndManager(admin: Admin) {
  const owner = await setUpOwner(admin)
  const manager = await addStaff(admin, owner.cookie, "manager")
  const { credential } = await registerPasskey(admin, manager.cookie)
  if (!credential) throw new Error("passkey not registered")
  return { owner, manager: { ...manager, credential } }
}

describe("Reset another Staff member's second factors", () => {
  it("removes TOTP, backup codes and Admin passkeys, ends their Admin sessions, and records factors.reset once", async () => {
    const admin = adminApp()
    const { owner, manager } = await ownerAndManager(admin)
    // A second Admin session, from signing in with the passkey.
    const passkeySession = cookieFrom(
      await signInWithPasskey(admin, manager.credential)
    )
    const shop = shopApp()
    const shopSignIn = await shop.post("/sign-in/email", {
      email: manager.email,
      password: manager.password,
    })
    const shopCookie = shopSignIn.headers.get("set-cookie")!.split(";")[0]
    expect(await factorsOf(manager.id)).toEqual({
      totpEnabled: 1,
      totpRows: 1,
      passkeys: 1,
      adminSessions: 2,
    })

    const response = await reset(admin, owner.cookie, manager.id)

    expect(response.status).toBe(200)
    expect(await factorsOf(manager.id)).toEqual({
      totpEnabled: 0,
      totpRows: 0,
      passkeys: 0,
      adminSessions: 0,
    })
    // A revoked session: getSession would clear the cookie, so ask the handler.
    for (const cookie of [manager.cookie, passkeySession]) {
      const session = await admin.get("/get-session", cookie)
      expect(await session.json()).toBeNull()
    }
    const passkey = await signInWithPasskey(admin, manager.credential)
    expect(passkey.status).not.toBe(200)
    expect(await resetEvents()).toEqual([
      {
        actor_user_id: await userId(owner.owner.email),
        subject_user_id: manager.id,
        subject_email: manager.email,
        details: JSON.stringify({ role: "manager" }),
      },
    ])
    // Storefront sessions aren't Admin sessions: they stay.
    const shopSession = await shop.get(`${shop.origin}/api/auth/get-session`, {
      cookie: shopCookie,
    })
    expect(await shopSession.json()).toMatchObject({
      user: { email: manager.email },
    })
    // The Owner's own session and factors are untouched.
    expect(await access(admin, owner.cookie)).toMatchObject({ ok: true })
  })

  it("makes them enroll a factor on their next Admin sign-in", async () => {
    const admin = adminApp()
    const { owner, manager } = await ownerAndManager(admin)
    await reset(admin, owner.cookie, manager.id)

    const signIn = await admin.post("/sign-in/email", {
      email: manager.email,
      password: manager.password,
    })
    const pending = cookieFrom(signIn)

    expect(await signIn.json()).not.toHaveProperty("twoFactorRedirect")
    expect(await access(admin, pending)).toEqual({
      ok: false,
      reason: "second-factor-required",
    })
    expect(
      await enrollmentNeeded(
        admin.auth,
        env.DB,
        new Headers({ cookie: pending })
      )
    ).toEqual({ hasPassword: true })
    const enable = await admin.post(
      "/two-factor/enable",
      { password: manager.password },
      pending
    )
    expect(enable.status).toBe(200)
    const { totpURI } = await enable.json<{ totpURI: string }>()
    expect(totpURI).not.toBe(manager.totpURI)
    const verified = cookieFrom(
      await admin.post(
        "/two-factor/verify-totp",
        { code: await totpCode(totpURI) },
        pending
      )
    )
    expect(await access(admin, verified)).toMatchObject({
      ok: true,
      role: "manager",
    })
    expect(
      await enrollmentNeeded(
        admin.auth,
        env.DB,
        new Headers({ cookie: verified })
      )
    ).toBeNull()
  })

  it("doesn't ask for enrollment while the Account still has a factor", async () => {
    const admin = adminApp()
    const { manager } = await ownerAndManager(admin)
    // A session that proved no factor (e.g. the email link), for an Account with TOTP.
    await env.DB.prepare("UPDATE session SET mfa_pending = 1 WHERE user_id = ?")
      .bind(manager.id)
      .run()

    expect(
      await enrollmentNeeded(
        admin.auth,
        env.DB,
        new Headers({ cookie: manager.cookie })
      )
    ).toBeNull()
  })

  it("lets an Owner reset another Owner", async () => {
    const admin = adminApp()
    const owner = await setUpOwner(admin)
    const other = await addStaff(admin, owner.cookie, "owner")

    expect((await reset(admin, owner.cookie, other.id)).status).toBe(200)
    expect(await factorsOf(other.id)).toMatchObject({ totpRows: 0 })
  })

  it("won't let an Owner reset their own factors", async () => {
    const admin = adminApp()
    const owner = await setUpOwner(admin)
    const ownId = await userId(owner.owner.email)
    const before = await factorsOf(ownId)

    const response = await reset(admin, owner.cookie, ownId)

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: "OWN_FACTORS" })
    expect(await factorsOf(ownId)).toEqual(before)
    expect(await resetEvents()).toEqual([])
  })

  it("refuses Managers and Support", async () => {
    const admin = adminApp()
    const owner = await setUpOwner(admin)
    const manager = await addStaff(admin, owner.cookie, "manager")
    const support = await addStaff(admin, owner.cookie, "support")

    for (const [actor, target] of [
      [manager, support],
      [support, manager],
    ]) {
      const response = await reset(admin, actor.cookie, target.id)
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ code: "FORBIDDEN" })
    }
    expect(await factorsOf(support.id)).toMatchObject({ totpRows: 1 })
    expect(await resetEvents()).toEqual([])
  })

  it("asks an Owner who signed in more than 10 minutes ago to sign in again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = Date.now()
    vi.setSystemTime(start)
    const admin = adminApp()
    const owner = await setUpOwner(admin)
    const manager = await addStaff(admin, owner.cookie, "manager")
    vi.setSystemTime(start + 10 * MINUTE + 1000)

    const response = await reset(admin, owner.cookie, manager.id)

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: "STALE_SESSION" })
    expect(await factorsOf(manager.id)).toMatchObject({ totpRows: 1 })
  })

  it("refuses an Account that isn't Staff", async () => {
    const admin = adminApp()
    const owner = await setUpOwner(admin)
    const customer = person("Casey Customer")
    await shopApp().post("/sign-up/email", customer)

    const response = await reset(
      admin,
      owner.cookie,
      await userId(customer.email)
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ code: "NOT_STAFF" })
    expect(await resetEvents()).toEqual([])
  })
})
