import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import { authenticateStaff, createStaffAuth, seedStaff } from "../src/auth"

const auth = () =>
  createStaffAuth(env.DB, {
    secret: "test-secret-at-least-32-characters-long",
    baseURL: "http://localhost:3001",
  })

const ana = { name: "Ana", email: "ana@kairo.test", password: "correct horse" }
const stranger = { email: "eve@example.com", password: "let me in please" }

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

describe("Staff sign-in", () => {
  it("a seeded Staff member signs in and is recognised as Staff", async () => {
    await seedStaff(auth(), ana)

    const session = await signIn(ana.email, ana.password)
    const result = await authenticateStaff(auth(), env.DB, session.headers)

    expect(session.status).toBe(200)
    expect(result).toMatchObject({
      ok: true,
      value: { staff: { name: "Ana", email: "ana@kairo.test" } },
    })
  })

  it("rejects a caller without a session before any Category command can run", async () => {
    await seedStaff(auth(), ana)

    const result = await authenticateStaff(auth(), env.DB, new Headers())

    expect(result).toEqual({
      ok: false,
      error: { code: "unauthenticated", message: expect.any(String) },
    })
    expect(await createCatalog(env.DB).listCategories()).toEqual([])
  })

  it("lets a signed-in Staff member run a Category command", async () => {
    await seedStaff(auth(), ana)
    const session = await signIn(ana.email, ana.password)

    const result = await authenticateStaff(auth(), env.DB, session.headers)
    if (!result.ok) throw new Error(result.error.message)
    await result.value.catalog.createCategory({ name: "Books" })

    expect(await createCatalog(env.DB).listCategories()).toMatchObject([
      { name: "Books" },
    ])
  })

  it("rejects the session once the Staff member signs out", async () => {
    await seedStaff(auth(), ana)
    const session = await signIn(ana.email, ana.password)

    await auth().api.signOut({ headers: session.headers })
    const result = await authenticateStaff(auth(), env.DB, session.headers)

    expect(result).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    })
  })

  it("refuses a wrong password", async () => {
    await seedStaff(auth(), ana)

    const session = await signIn(ana.email, "wrong password")
    const result = await authenticateStaff(auth(), env.DB, session.headers)

    expect(session.status).toBe(401)
    expect(result.ok).toBe(false)
  })

  it("refuses public sign-up", async () => {
    const response = await auth().handler(
      new Request("http://localhost:3001/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3001",
        },
        body: JSON.stringify({ name: "Eve", ...stranger }),
      })
    )
    const session = await signIn(stranger.email, stranger.password)

    expect(response.ok).toBe(false)
    expect(session.status).toBe(401)
  })
})

describe("Staff sign-in on staging Previews", () => {
  // The allowlist apps/backend/cloudflare.config.ts sets for `staging`.
  const stagingAuth = () =>
    createStaffAuth(env.DB, {
      secret: "test-secret-at-least-32-characters-long",
      baseURL: {
        allowedHosts: [
          "backend-staging.z168.workers.dev",
          "*-backend-staging.z168.workers.dev",
        ],
        protocol: "https",
        fallback: "https://backend-staging.z168.workers.dev",
      },
    })

  async function signInFrom(origin: string) {
    await seedStaff(stagingAuth(), ana)
    const response = await stagingAuth().handler(
      new Request(`${origin}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ email: ana.email, password: ana.password }),
      })
    )
    return response.status
  }

  it("signs in on the staging Worker", async () => {
    expect(await signInFrom("https://backend-staging.z168.workers.dev")).toBe(
      200
    )
  })

  it("signs in on a branch Preview", async () => {
    expect(
      await signInFrom(
        "https://feat-small-ecommerce-features-backend-staging.z168.workers.dev"
      )
    ).toBe(200)
  })

  it("refuses an origin outside the allowlist", async () => {
    expect(await signInFrom("https://evil-backend.z168.workers.dev")).toBe(403)
  })
})

describe("Seeding Staff", () => {
  it("refuses a second Staff account with the same email", async () => {
    await seedStaff(auth(), ana)

    const duplicate = await seedStaff(auth(), { ...ana, name: "Other Ana" })

    expect(duplicate).toEqual({
      ok: false,
      error: {
        code: "staff-email-taken",
        email: "ana@kairo.test",
        message: expect.any(String),
      },
    })
  })

  it("refuses a password shorter than 8 characters", async () => {
    const seeded = await seedStaff(auth(), { ...ana, password: "short" })
    const session = await signIn(ana.email, "short")

    expect(seeded).toMatchObject({
      ok: false,
      error: { code: "invalid-staff-password" },
    })
    expect(session.status).toBe(401)
  })
})
