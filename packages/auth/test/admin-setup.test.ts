import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import {
  SETUP_TOKEN,
  adminApp,
  cookieFrom,
  enrolledAccount,
  freshDatabase,
  linkIn,
  person,
  shopApp,
  totpCode,
} from "./admin-helpers"

beforeEach(freshDatabase)

describe("Admin setup wizard", () => {
  it("is open while no Owner exists", async () => {
    const admin = adminApp()

    const status = await admin.get("/staff/setup")

    expect(status.status).toBe(200)
    expect(await status.json()).toEqual({ open: true })
  })

  it("rejects a wrong setup token", async () => {
    const admin = adminApp()

    const signUp = await admin.post("/staff/setup/sign-up", {
      ...person(),
      setupToken: "wrong",
    })

    expect(signUp.status).toBe(403)
    expect(admin.outbox).toHaveLength(0)
  })

  it("creates the first Owner's Account and emails a verification link", async () => {
    const admin = adminApp()
    const owner = person()

    const signUp = await admin.post("/staff/setup/sign-up", {
      ...owner,
      setupToken: SETUP_TOKEN,
    })

    expect(signUp.status).toBe(200)
    expect(admin.outbox.map((m) => m.to)).toEqual([owner.email])
  })
})

const auditEvents = () =>
  env.DB.prepare(
    "SELECT action, actor_user_id, subject_email FROM staff_audit_event"
  ).all()

describe("Completing the setup wizard", () => {
  it("lands on the wizard signed in after the verification link", async () => {
    const admin = adminApp()
    const owner = person()
    await admin.post("/staff/setup/sign-up", {
      ...owner,
      setupToken: SETUP_TOKEN,
    })

    const verified = await admin.get(linkIn(admin.outbox[0]))

    expect(verified.headers.get("location")).toBe("/setup")
    expect(cookieFrom(verified)).toMatch(/^kairo-admin\.session_token=/)
  })

  it("refuses to grant Owner before TOTP is enrolled", async () => {
    const admin = adminApp()
    const owner = person()
    await admin.post("/staff/setup/sign-up", {
      ...owner,
      setupToken: SETUP_TOKEN,
    })
    const cookie = cookieFrom(await admin.get(linkIn(admin.outbox[0])))

    const complete = await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      cookie
    )

    expect(complete.status).toBe(403)
    expect((await auditEvents()).results).toHaveLength(0)
  })

  it("shows backup codes, then grants Owner and records setup.completed", async () => {
    const admin = adminApp()
    const { owner, cookie, backupCodes, confirm } = await enrolledAccount(admin)
    expect(confirm.status).toBe(200)
    expect(backupCodes).toHaveLength(10)

    const complete = await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      cookie
    )

    expect(complete.status).toBe(200)
    expect((await auditEvents()).results).toEqual([
      {
        action: "setup.completed",
        actor_user_id: null,
        subject_email: owner.email,
      },
    ])
  })

  it("needs the setup token again to complete", async () => {
    const admin = adminApp()
    const { cookie } = await enrolledAccount(admin)

    const complete = await admin.post(
      "/staff/setup/complete",
      { setupToken: "wrong" },
      cookie
    )

    expect(complete.status).toBe(403)
  })

  it("is gone once an Owner exists", async () => {
    const admin = adminApp()
    const { cookie } = await enrolledAccount(admin)
    await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      cookie
    )

    expect((await admin.get("/staff/setup")).status).toBe(404)
    const signUp = await admin.post("/staff/setup/sign-up", {
      ...person(),
      setupToken: SETUP_TOKEN,
    })
    expect(signUp.status).toBe(404)
  })

  it("lets only one of two people racing the wizard become Owner", async () => {
    const admin = adminApp()
    const first = await enrolledAccount(admin)
    const second = await enrolledAccount(admin)

    const results = await Promise.all(
      [first, second].map((p) =>
        admin.post(
          "/staff/setup/complete",
          { setupToken: SETUP_TOKEN },
          p.cookie
        )
      )
    )

    expect(results.map((r) => r.status).sort()).toEqual([200, 404])
    const owners = await env.DB.prepare(
      "SELECT count(*) AS n FROM user WHERE role = 'owner'"
    ).first("n")
    expect(owners).toBe(1)
    expect((await auditEvents()).results).toHaveLength(1)
  })
})

describe("Setup with an existing Account", () => {
  it("has the person sign in to it, enroll TOTP and become Owner", async () => {
    const shop = shopApp()
    const account = person("Cass Customer")
    await shop.post("/sign-up/email", account)
    await shop.get(linkIn(shop.outbox[0]))
    const admin = adminApp()

    const signUp = await admin.post("/staff/setup/sign-up", {
      ...account,
      setupToken: SETUP_TOKEN,
    })
    expect(signUp.status).toBe(409)
    expect(await signUp.json()).toMatchObject({ code: "ACCOUNT_EXISTS" })

    const pending = cookieFrom(await admin.post("/sign-in/email", account))
    const enable = await admin.post(
      "/two-factor/enable",
      { password: account.password },
      pending
    )
    const { totpURI } = await enable.json<{ totpURI: string }>()
    const confirm = await admin.post(
      "/two-factor/verify-totp",
      { code: await totpCode(totpURI) },
      pending
    )
    const complete = await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      cookieFrom(confirm)
    )

    expect(complete.status).toBe(200)
  })
})
