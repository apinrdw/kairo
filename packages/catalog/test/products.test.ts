import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import type { ProductStatus } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Creating a Product", () => {
  it("starts as a Draft with exactly one Variant", async () => {
    const created = await catalog().createProduct({
      name: "Linen Shirt",
      slug: "linen-shirt",
      description: "A shirt.",
    })

    if (!created.ok) throw new Error(created.error.message)
    expect(created.value).toMatchObject({
      name: "Linen Shirt",
      slug: "linen-shirt",
      description: "A shirt.",
      status: "draft",
      publishedAt: null,
    })
    expect(created.value.variants).toHaveLength(1)
  })
})

describe("Product slugs", () => {
  it("derives the slug from the name when none is given", async () => {
    const created = await createOrFail({ name: "Café & Books" })

    expect(created.slug).toBe("cafe-books")
  })

  it("refuses a second Product with the same slug", async () => {
    await createOrFail({ name: "Linen Shirt" })

    const duplicate = await catalog().createProduct({
      name: "Another shirt",
      slug: "Linen Shirt",
    })

    expect(duplicate).toEqual({
      ok: false,
      error: {
        code: "product-slug-taken",
        slug: "linen-shirt",
        message: expect.any(String),
      },
    })
    expect(await catalog().listProducts()).toHaveLength(1)
  })

  it("refuses to change a slug to one another Product has", async () => {
    await createOrFail({ name: "Linen Shirt" })
    const other = await createOrFail({ name: "Wool Shirt" })

    const updated = await catalog().updateProduct({
      id: other.id,
      name: "Wool Shirt",
      slug: "linen-shirt",
      description: "",
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "product-slug-taken", slug: "linen-shirt" },
    })
  })
})

describe("Editing a Product", () => {
  it("changes its name, slug and description", async () => {
    const shirt = await createOrFail({ name: "Linen Shirt" })

    const updated = await catalog().updateProduct({
      id: shirt.id,
      name: "Linen Shirt II",
      slug: "linen-shirt-2",
      description: "Now in blue.",
    })

    expect(updated).toMatchObject({
      ok: true,
      value: {
        id: shirt.id,
        name: "Linen Shirt II",
        slug: "linen-shirt-2",
        description: "Now in blue.",
      },
    })
    expect(await catalog().getProduct({ id: shirt.id })).toMatchObject({
      ok: true,
      value: { name: "Linen Shirt II", slug: "linen-shirt-2" },
    })
  })

  it("keeps its own slug without calling it taken", async () => {
    const shirt = await createOrFail({ name: "Linen Shirt" })

    const updated = await catalog().updateProduct({
      id: shirt.id,
      name: "Linen shirt",
      slug: "linen-shirt",
      description: "",
    })

    expect(updated.ok).toBe(true)
  })

  it("returns not-found for a Product that doesn't exist", async () => {
    const updated = await catalog().updateProduct({
      id: "missing",
      name: "x",
      slug: "x",
      description: "",
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "product-not-found", id: "missing" },
    })
    expect(await catalog().getProduct({ id: "missing" })).toMatchObject({
      ok: false,
      error: { code: "product-not-found" },
    })
  })
})

describe("The Admin Product list", () => {
  it("shows every Product with its status and filters by status", async () => {
    await createOrFail({ name: "Linen Shirt" })
    await createOrFail({ name: "Wool Shirt" })

    const all = await catalog().listProducts()

    expect(all.map((p) => [p.name, p.status]).sort()).toEqual([
      ["Linen Shirt", "draft"],
      ["Wool Shirt", "draft"],
    ])
    expect(await catalog().listProducts({ status: "draft" })).toHaveLength(2)
    expect(await catalog().listProducts({ status: "published" })).toEqual([])
  })
})

describe("Setting a Variant's price, fulfilment and Stock", () => {
  it("stores the price as whole rupiah, never x100", async () => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      id: variant.id,
      price: 150_000,
      compareAtPrice: 200_000,
      fulfilment: "physical",
      stock: 12,
    })

    expect(updated).toEqual({
      ok: true,
      value: {
        id: variant.id,
        price: 150_000,
        compareAtPrice: 200_000,
        fulfilment: "physical",
        stock: 12,
        available: true,
        optionValueIds: [],
        imageId: null,
      },
    })
  })

  it.each([150_000, 100_000])(
    "refuses a Compare-at price of %i that isn't higher than the price",
    async (compareAtPrice) => {
      const variant = await defaultVariant()

      const updated = await catalog().updateVariant({
        ...physical(variant.id),
        compareAtPrice,
      })

      expect(updated).toMatchObject({
        ok: false,
        error: { code: "compare-at-price-not-higher" },
      })
    }
  )

  it("accepts no Compare-at price", async () => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      compareAtPrice: null,
    })

    expect(updated).toMatchObject({ ok: true, value: { compareAtPrice: null } })
  })

  it.each([-1, 1.5, Number.NaN])("refuses a price of %d", async (price) => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      price,
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "invalid-price" },
    })
  })

  it("requires Stock for a Physical Variant", async () => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      stock: null,
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "stock-required" },
    })
  })

  it.each([-1, 2.5])("refuses Stock of %d", async (stock) => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      stock,
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "invalid-stock" },
    })
  })

  it("forbids Stock on a Digital Variant", async () => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      fulfilment: "digital",
      stock: 5,
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "stock-not-allowed" },
    })
  })

  it("a Digital Variant has no Stock", async () => {
    const variant = await defaultVariant()

    const updated = await catalog().updateVariant({
      ...physical(variant.id),
      fulfilment: "digital",
      stock: null,
    })

    expect(updated).toMatchObject({
      ok: true,
      value: { fulfilment: "digital", stock: null },
    })
  })

  it("returns not-found for a Variant that doesn't exist", async () => {
    const updated = await catalog().updateVariant(physical("missing"))

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "variant-not-found", id: "missing" },
    })
  })
})

describe("Product status changes", () => {
  it("refuses to publish a Product with no priced Variant", async () => {
    const shirt = await createOrFail({ name: "Linen Shirt" })

    const published = await changeStatus(shirt.id, "published")

    expect(published).toMatchObject({
      ok: false,
      error: { code: "product-not-publishable", id: shirt.id },
    })
    expect(await catalog().getProduct({ id: shirt.id })).toMatchObject({
      ok: true,
      value: { status: "draft", publishedAt: null },
    })
  })

  it("another Product's priced Variant doesn't make this one publishable", async () => {
    await pricedDraft("Priced Shirt")
    const unpriced = await createOrFail({ name: "Unpriced Shirt" })

    expect(await changeStatus(unpriced.id, "published")).toMatchObject({
      ok: false,
      error: { code: "product-not-publishable" },
    })
  })

  it("publishes a Draft whose Variant has a price and records when", async () => {
    const before = Date.now()
    const shirt = await pricedDraft()

    const published = await changeStatus(shirt.id, "published")

    if (!published.ok) throw new Error(published.error.message)
    expect(published.value.status).toBe("published")
    expect(published.value.publishedAt?.getTime()).toBeGreaterThanOrEqual(
      before
    )
    expect(await catalog().listProducts({ status: "published" })).toHaveLength(
      1
    )
  })

  it("archives a Published Product and moves it back to Draft", async () => {
    const shirt = await pricedDraft()
    await changeStatus(shirt.id, "published")

    expect(await changeStatus(shirt.id, "archived")).toMatchObject({
      ok: true,
      value: { status: "archived" },
    })
    expect(await changeStatus(shirt.id, "draft")).toMatchObject({
      ok: true,
      value: { status: "draft" },
    })
  })

  it("moves a Published Product back to Draft", async () => {
    const shirt = await pricedDraft()
    await changeStatus(shirt.id, "published")

    expect(await changeStatus(shirt.id, "draft")).toMatchObject({
      ok: true,
      value: { status: "draft" },
    })
  })

  it.each([
    ["draft", "archived"],
    ["draft", "draft"],
    ["archived", "published"],
    ["archived", "archived"],
    ["published", "published"],
  ] as const)("refuses %s -> %s", async (from, to) => {
    const shirt = await pricedDraft()
    if (from !== "draft") await changeStatus(shirt.id, "published")
    if (from === "archived") await changeStatus(shirt.id, "archived")

    const changed = await changeStatus(shirt.id, to)

    expect(changed).toMatchObject({
      ok: false,
      error: { code: "invalid-status-change", from, to },
    })
  })

  it("returns not-found for a Product that doesn't exist", async () => {
    expect(await changeStatus("missing", "published")).toMatchObject({
      ok: false,
      error: { code: "product-not-found", id: "missing" },
    })
  })
})

const changeStatus = (id: string, status: ProductStatus) =>
  catalog().changeProductStatus({ id, status })

async function pricedDraft(name = "Linen Shirt") {
  const product = await createOrFail({ name })
  const [variant] = product.variants
  if (!variant) throw new Error("A new Product has no Variant")
  const priced = await catalog().updateVariant(physical(variant.id))
  if (!priced.ok) throw new Error(priced.error.message)
  return product
}

const physical = (id: string) => ({
  id,
  price: 150_000,
  compareAtPrice: null,
  fulfilment: "physical" as const,
  stock: 3,
})

async function defaultVariant() {
  const product = await createOrFail({ name: "Linen Shirt" })
  const [variant] = product.variants
  if (!variant) throw new Error("A new Product has no Variant")
  return variant
}

async function createOrFail(input: {
  name: string
  slug?: string
  description?: string
}) {
  const result = await catalog().createProduct(input)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
