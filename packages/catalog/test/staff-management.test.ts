import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { authenticateStaff, createStaffAuth, seedStaff } from "../src/auth"

const auth = () =>
  createStaffAuth(env.DB, {
    secret: "test-secret-at-least-32-characters-long",
    baseURL: "http://localhost:3001",
  })

const ana = { name: "Ana", email: "ana@kairo.test", password: "correct horse" }
const budi = {
  name: "Budi",
  email: "budi@kairo.test",
  password: "one-time-123",
}

/** Signs in through Better Auth's HTTP handler, as the Admin's sign-in screen does. */
async function signIn(email: string, password: string) {
  const response = await auth().handler(
    new Request("http://localhost:3001/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
      },
      body: JSON.stringify({ email, password }),
    })
  )
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? ""
  return { status: response.status, headers: new Headers({ cookie }) }
}

/** Seeds Ana, signs her in and returns her authenticated Admin access. */
async function signedInAna() {
  await seedStaff(auth(), ana)
  const session = await signIn(ana.email, ana.password)
  const result = await authenticateStaff(auth(), env.DB, session.headers)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

describe("Staff management", () => {
  it("Staff see the list of Staff", async () => {
    const { staffAccounts } = await signedInAna()

    expect(await staffAccounts.listStaff()).toEqual([
      {
        id: expect.any(String),
        name: "Ana",
        email: "ana@kairo.test",
        mustChangePassword: false,
      },
    ])
  })

  it("adds a Staff member with a one-time password, flagged to change it", async () => {
    const { staffAccounts } = await signedInAna()

    const added = await staffAccounts.addStaff(budi)
    const session = await signIn(budi.email, budi.password)

    expect(added).toEqual({
      ok: true,
      value: {
        id: expect.any(String),
        name: "Budi",
        email: "budi@kairo.test",
        mustChangePassword: true,
      },
    })
    expect(session.status).toBe(200)
    expect(await staffAccounts.listStaff()).toMatchObject([
      { email: "ana@kairo.test", mustChangePassword: false },
      { email: "budi@kairo.test", mustChangePassword: true },
    ])
  })
})

describe("Changing a one-time password", () => {
  async function signedInBudi() {
    const { staffAccounts } = await signedInAna()
    await staffAccounts.addStaff(budi)
    return (await signIn(budi.email, budi.password)).headers
  }

  it("holds a flagged Staff member back from everything but the password change", async () => {
    const headers = await signedInBudi()

    const result = await authenticateStaff(auth(), env.DB, headers)
    const forPasswordChange = await authenticateStaff(auth(), env.DB, headers, {
      forPasswordChange: true,
    })

    expect(result).toEqual({
      ok: false,
      error: { code: "password-change-required", message: expect.any(String) },
    })
    expect(forPasswordChange).toMatchObject({
      ok: true,
      value: { staff: { email: "budi@kairo.test", mustChangePassword: true } },
    })
  })

  it("refuses admin plugin endpoints called directly with a one-time password session", async () => {
    const headers = await signedInBudi()
    headers.set("content-type", "application/json")
    headers.set("origin", "http://localhost:3001")

    const response = await auth().handler(
      new Request("http://localhost:3001/api/auth/admin/list-users", {
        headers,
      })
    )

    expect(response.status).toBe(403)
  })

  it("lets them in once they set a new password", async () => {
    const headers = await signedInBudi()
    const access = await authenticateStaff(auth(), env.DB, headers, {
      forPasswordChange: true,
    })
    if (!access.ok) throw new Error(access.error.message)

    const changed = await access.value.staffAccounts.changeOwnPassword({
      currentPassword: budi.password,
      newPassword: "budi's own password",
    })
    const result = await authenticateStaff(auth(), env.DB, headers)
    const withNewPassword = await signIn(budi.email, "budi's own password")
    const withOneTimePassword = await signIn(budi.email, budi.password)

    expect(changed).toEqual({ ok: true, value: null })
    expect(result).toMatchObject({
      ok: true,
      value: { staff: { mustChangePassword: false } },
    })
    expect(withNewPassword.status).toBe(200)
    expect(withOneTimePassword.status).toBe(401)
  })

  it("refuses the change when the current password is wrong", async () => {
    const { staffAccounts } = await signedInAna()

    const changed = await staffAccounts.changeOwnPassword({
      currentPassword: "not my password",
      newPassword: "a brand new password",
    })
    const withOldPassword = await signIn(ana.email, ana.password)

    expect(changed).toEqual({
      ok: false,
      error: { code: "wrong-current-password", message: expect.any(String) },
    })
    expect(withOldPassword.status).toBe(200)
  })
})

describe("Removing Staff", () => {
  it("ends the removed Staff member's sessions and stops them signing in", async () => {
    const { staffAccounts } = await signedInAna()
    const added = await staffAccounts.addStaff(budi)
    if (!added.ok) throw new Error(added.error.message)
    const budiSession = await signIn(budi.email, budi.password)

    const removed = await staffAccounts.removeStaff({ id: added.value.id })
    const access = await authenticateStaff(
      auth(),
      env.DB,
      budiSession.headers,
      {
        forPasswordChange: true,
      }
    )
    const signInAgain = await signIn(budi.email, budi.password)

    expect(removed).toEqual({ ok: true, value: null })
    expect(access).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    })
    expect(signInAgain.status).toBe(401)
    expect(await staffAccounts.listStaff()).toMatchObject([
      { email: "ana@kairo.test" },
    ])
  })

  it("refuses to remove the signed-in Staff member's own access", async () => {
    const { staff, staffAccounts } = await signedInAna()

    const removed = await staffAccounts.removeStaff({ id: staff.id })

    expect(removed).toEqual({
      ok: false,
      error: { code: "cannot-remove-self", message: expect.any(String) },
    })
    expect(await staffAccounts.listStaff()).toHaveLength(1)
  })

  it("refuses the admin plugin's endpoints over HTTP, even to Staff", async () => {
    // The Admin manages Staff only through its own server functions, so none
    // of these may be called straight from a browser.
    const endpoints = [
      ["impersonate-user", { userId: "" }],
      ["set-role", { userId: "", role: "staff" }],
      ["ban-user", { userId: "" }],
      ["set-user-password", { userId: "", newPassword: "taken over!" }],
      ["update-user", { userId: "", data: { mustChangePassword: false } }],
      ["remove-user", { userId: "" }],
      [
        "create-user",
        { email: "eve@kairo.test", password: "12345678", name: "Eve" },
      ],
    ] as const
    const { staffAccounts } = await signedInAna()
    const added = await staffAccounts.addStaff(budi)
    if (!added.ok) throw new Error(added.error.message)
    const session = await signIn(ana.email, ana.password)
    session.headers.set("content-type", "application/json")
    session.headers.set("origin", "http://localhost:3001")

    const statuses = []
    for (const [endpoint, body] of endpoints) {
      const response = await auth().handler(
        new Request(`http://localhost:3001/api/auth/admin/${endpoint}`, {
          method: "POST",
          headers: session.headers,
          body: JSON.stringify(
            "userId" in body ? { ...body, userId: added.value.id } : body
          ),
        })
      )
      statuses.push([endpoint, response.status])
    }

    expect(statuses).toEqual(endpoints.map(([endpoint]) => [endpoint, 403]))
    expect(await staffAccounts.listStaff()).toMatchObject([
      { email: "ana@kairo.test" },
      { email: "budi@kairo.test", mustChangePassword: true },
    ])
    expect((await signIn(budi.email, budi.password)).status).toBe(200)
  })

  it("reports a Staff member who no longer exists", async () => {
    const { staffAccounts } = await signedInAna()

    const removed = await staffAccounts.removeStaff({ id: "gone" })

    expect(removed).toEqual({
      ok: false,
      error: {
        code: "staff-not-found",
        id: "gone",
        message: expect.any(String),
      },
    })
  })
})
