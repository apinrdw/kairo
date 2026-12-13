import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import {
  adminApp,
  cookieFrom,
  freshDatabase,
  linkIn,
  person,
  setUpOwner,
  shopApp,
} from "./admin-helpers"

beforeEach(freshDatabase)

/** A verified Customer Account, signed in to the Admin by password: a pending session. */
async function pendingCustomer(admin: ReturnType<typeof adminApp>) {
  const shop = shopApp()
  const account = person("Cass Customer")
  await shop.post("/sign-up/email", account)
  await shop.get(linkIn(shop.outbox[0]))
  const cookie = cookieFrom(await admin.post("/sign-in/email", account))
  return { account, cookie }
}

describe("Enrolling a factor from a session without a second factor", () => {
  it("is allowed while the Account has no factor yet", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const { account, cookie } = await pendingCustomer(admin)

    const enable = await admin.post(
      "/two-factor/enable",
      { password: account.password },
      cookie
    )

    expect(enable.status).toBe(200)
  })

  it("is refused once the Account has an Admin passkey", async () => {
    const admin = adminApp()
    await setUpOwner(admin)
    const { account, cookie } = await pendingCustomer(admin)
    await env.DB.prepare(
      `INSERT INTO admin_passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
       SELECT 'pk1', 'key', id, 'cred1', 0, 'singleDevice', 0 FROM user WHERE email = ?`
    )
      .bind(account.email)
      .run()

    const enable = await admin.post(
      "/two-factor/enable",
      { password: account.password },
      cookie
    )

    expect(enable.status).toBe(403)
    expect(await enable.json()).toMatchObject({
      code: "SECOND_FACTOR_REQUIRED",
    })
  })

  it.each(["enable", "disable", "get-totp-uri", "generate-backup-codes"])(
    "refuses /two-factor/%s once TOTP is enrolled",
    async (endpoint) => {
      const admin = adminApp()
      const { owner, cookie } = await setUpOwner(admin)
      // The same Account in a session that skipped the second factor.
      await env.DB.prepare("UPDATE session SET mfa_pending = 1").run()

      const response = await admin.post(
        `/two-factor/${endpoint}`,
        { password: owner.password },
        cookie
      )

      expect(response.status).toBe(403)
    }
  )
})
