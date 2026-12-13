import { describe, expect, it } from "vitest"
import {
  getSession,
  setup,
  shopper,
  signInCookie,
  verifiedSignIn,
} from "./storefront-harness"

const NEW_PASSWORD = "a brand new passphrase"

describe("Changing the password on the Account page", () => {
  it("needs the current password, keeps this session and ends the other Storefront sessions", async () => {
    const shop = setup()
    const who = shopper()
    const here = await verifiedSignIn(shop, who)
    const elsewhere = await signInCookie(shop, who.email, who.password)

    const wrong = await shop.post(
      "/change-password",
      { currentPassword: "not my password", newPassword: NEW_PASSWORD },
      { cookie: here }
    )
    expect(wrong.status).toBe(400)
    // The Account page maps this code to its own message.
    expect(await wrong.json()).toMatchObject({ code: "INVALID_PASSWORD" })

    const change = await shop.post(
      "/change-password",
      {
        currentPassword: who.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      { cookie: here }
    )
    expect(change.status).toBe(200)
    const current = change.headers.get("set-cookie")?.split(";")[0] ?? here

    expect(await getSession(shop, current)).not.toBeNull()
    expect(await getSession(shop, elsewhere)).toBeNull()
    const old = await shop.post("/sign-in/email", {
      email: who.email,
      password: who.password,
    })
    expect(old.status).toBe(401)
    await expect(signInCookie(shop, who.email, NEW_PASSWORD)).resolves.toMatch(
      /session_token=/
    )
  })
})
