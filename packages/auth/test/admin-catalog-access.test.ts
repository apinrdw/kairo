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

  it("hides Stock from Support, who has no stock: read", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const support = await addStaff(admin, cookie, "support")
    const manager = await addStaff(admin, cookie, "manager")
    const productId = await productWithStock(admin, manager.cookie, 7)

    const asSupport = await readProduct(admin, support.cookie, productId)
    const asManager = await readProduct(admin, manager.cookie, productId)

    expect(asSupport.variants).toHaveLength(1)
    expect(asSupport.variants[0]).not.toHaveProperty("stock")
    expect(asSupport.variants[0]).toMatchObject({ price: 25000 })
    expect(asManager.variants[0]).toMatchObject({ price: 25000, stock: 7 })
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

async function productWithStock(admin: Admin, cookie: string, stock: number) {
  const access = await catalogFor(admin, cookie, "stock")
  if (!access.ok) throw new Error(access.reason)
  const created = await access.catalog.createProduct({ name: "Mug" })
  if (!created.ok) throw new Error(created.error.message)
  const variant = created.value.variants.at(0)
  if (!variant) throw new Error("no default Variant")
  const priced = await access.catalog.updateVariant({
    id: variant.id,
    price: 25000,
    compareAtPrice: null,
    fulfilment: "physical",
    stock,
  })
  if (!priced.ok) throw new Error(priced.error.message)
  return created.value.id
}

async function readProduct(admin: Admin, cookie: string, id: string) {
  const access = await catalogFor(admin, cookie, "read")
  if (!access.ok) throw new Error(access.reason)
  const product = await access.catalog.getProduct({ id })
  if (!product.ok) throw new Error(product.error.message)
  return product.value
}
