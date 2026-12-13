import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { staffCatalog } from "../src/staff-catalog"
import { addStaff, adminApp, freshDatabase, setUpOwner } from "./admin-helpers"

beforeEach(freshDatabase)

type Admin = ReturnType<typeof adminApp>

const catalogFor = (
  admin: Admin,
  cookie: string,
  need: Parameters<typeof staffCatalog>[2]
) => staffCatalog(admin.auth, new Headers({ cookie }), need, { DB: env.DB })

describe("Catalog access in the Admin", () => {
  it("lets Support read the catalog", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const support = await addStaff(admin, cookie, "support")

    const access = await catalogFor(admin, support.cookie, "read")

    expect(access.ok).toBe(true)
    if (!access.ok) return
    expect(access.staff).toMatchObject({ id: support.id, role: "support" })
    expect(await access.catalog.listCategories()).toEqual([])
  })

  it("refuses Support any change to the catalog or Stock", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const support = await addStaff(admin, cookie, "support")

    expect(await catalogFor(admin, support.cookie, "write")).toEqual({
      ok: false,
      reason: "forbidden",
    })
    expect(await catalogFor(admin, support.cookie, "stock")).toEqual({
      ok: false,
      reason: "forbidden",
    })
  })

  it("lets a Manager change the catalog and Stock", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")

    const write = await catalogFor(admin, manager.cookie, "write")
    expect(write.ok).toBe(true)
    if (!write.ok) return
    const created = await write.catalog.createCategory({ name: "Books" })
    expect(created).toMatchObject({ ok: true })
    expect((await catalogFor(admin, manager.cookie, "stock")).ok).toBe(true)
  })

  it("refuses a request without an Admin session", async () => {
    const admin = adminApp()
    await setUpOwner(admin)

    expect(await catalogFor(admin, "", "read")).toEqual({
      ok: false,
      reason: "signed-out",
    })
  })
})
