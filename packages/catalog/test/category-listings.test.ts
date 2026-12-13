import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { connect } from "../src/db"
import { createCatalog } from "../src/index"
import { variants } from "../src/schema"
import type { Category, ProductStatus } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Putting Products in Categories", () => {
  it("puts a Product in several Categories and takes it out again", async () => {
    const books = await categoryOrFail("Books")
    const gifts = await categoryOrFail("Gifts")
    const product = await productOrFail("The Novel")

    const assigned = await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [books.id, gifts.id],
    })
    expect(assigned).toEqual({ ok: true, value: [books, gifts] })

    await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [gifts.id],
    })
    expect(
      await catalog().listProductCategories({ productId: product.id })
    ).toEqual([gifts])

    await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [],
    })
    expect(
      await catalog().listProductCategories({ productId: product.id })
    ).toEqual([])
  })

  it("refuses an unknown Product", async () => {
    const books = await categoryOrFail("Books")

    const assigned = await catalog().setProductCategories({
      productId: "missing",
      categoryIds: [books.id],
    })

    expect(assigned).toEqual({
      ok: false,
      error: {
        code: "product-not-found",
        id: "missing",
        message: expect.any(String),
      },
    })
  })
})

describe("The Storefront Category page", () => {
  it("lists only the Category's Published Products", async () => {
    const books = await categoryOrFail("Books")
    const gifts = await categoryOrFail("Gifts")
    await listedProduct({ name: "Published Novel", in: [books, gifts] })
    await listedProduct({ name: "Draft Novel", in: [books], status: "draft" })
    await listedProduct({
      name: "Archived Novel",
      in: [books],
      status: "archived",
    })
    await listedProduct({ name: "Mug", in: [gifts] })

    const page = await catalog().getCategoryPage({ slug: "books" })

    expect(page).toEqual({
      category: books,
      products: [
        {
          slug: "published-novel",
          name: "Published Novel",
          price: 100_000,
          compareAtPrice: null,
        },
      ],
    })
  })

  it("is not found for an unknown Category", async () => {
    expect(await catalog().getCategoryPage({ slug: "nothing" })).toBeNull()
  })
})

describe("A listed Product's price", () => {
  it("is its lowest Variant price, with that Variant's Compare-at price", async () => {
    const books = await categoryOrFail("Books")
    const product = await listedProduct({
      name: "The Novel",
      in: [books],
      price: 300_000,
      compareAtPrice: 400_000,
    })
    await addVariant(product.id, { price: 150_000, compareAtPrice: 200_000 })
    await addVariant(product.id, { price: 250_000 })

    expect(await listing("books")).toEqual([
      { name: "The Novel", price: 150_000, compareAtPrice: 200_000 },
    ])
  })

  it("leaves out Unavailable and out-of-Stock Physical Variants", async () => {
    const books = await categoryOrFail("Books")
    const product = await listedProduct({
      name: "The Novel",
      in: [books],
      price: 300_000,
    })
    await addVariant(product.id, { price: 50_000, available: false })
    await addVariant(product.id, {
      price: 80_000,
      fulfilment: "physical",
      stock: 0,
    })
    await addVariant(product.id, {
      price: 120_000,
      fulfilment: "physical",
      stock: 3,
    })

    expect(await listing("books")).toEqual([
      { name: "The Novel", price: 120_000, compareAtPrice: null },
    ])
  })
})

describe("Sorting a Category page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function threeProducts() {
    const books = await categoryOrFail("Books")
    // Published in this order, a day apart.
    const published: [string, number][] = [
      ["Atlas", 200_000],
      ["Biography", 100_000],
      ["Cookbook", 300_000],
    ]
    for (const [index, [name, price]] of published.entries()) {
      vi.setSystemTime(new Date(2026, 0, index + 1))
      await listedProduct({ name, in: [books], price })
    }
  }

  it.each([
    ["newest", ["Cookbook", "Biography", "Atlas"]],
    ["price-asc", ["Biography", "Atlas", "Cookbook"]],
    ["price-desc", ["Cookbook", "Atlas", "Biography"]],
  ] as const)("sorts by %s", async (sort, names) => {
    await threeProducts()

    const page = await catalog().getCategoryPage({ slug: "books", sort })

    expect(page?.products.map((entry) => entry.name)).toEqual(names)
  })

  it("sorts newest first by default", async () => {
    await threeProducts()

    const page = await catalog().getCategoryPage({ slug: "books" })

    expect(page?.products.map((entry) => entry.name)).toEqual([
      "Cookbook",
      "Biography",
      "Atlas",
    ])
  })
})

async function listing(slug: string) {
  const page = await catalog().getCategoryPage({ slug })
  return page?.products.map(({ name, price, compareAtPrice }) => ({
    name,
    price,
    compareAtPrice,
  }))
}

/**
 * Fixture only: adds a Variant row directly, since the catalog has no
 * command for extra Variants yet (#29 adds Options and Variants).
 */
async function addVariant(
  productId: string,
  variant: {
    price: number
    compareAtPrice?: number
    fulfilment?: "physical" | "digital"
    stock?: number
    available?: boolean
  }
) {
  await connect(env.DB)
    .insert(variants)
    .values({
      id: crypto.randomUUID(),
      productId,
      fulfilment: "digital",
      createdAt: new Date(),
      ...variant,
    })
}

type Listed = {
  name: string
  in: Category[]
  status?: ProductStatus
  price?: number
  compareAtPrice?: number | null
}

/** A Product with one priced Digital Variant, put in the given Categories. */
async function listedProduct(listed: Listed) {
  const product = await productOrFail(listed.name)
  const [variant] = product.variants
  if (!variant) throw new Error("A new Product has no Variant")
  await catalog().updateVariant({
    id: variant.id,
    price: listed.price ?? 100_000,
    compareAtPrice: listed.compareAtPrice ?? null,
    fulfilment: "digital",
    stock: null,
  })
  await catalog().setProductCategories({
    productId: product.id,
    categoryIds: listed.in.map((category) => category.id),
  })
  const status = listed.status ?? "published"
  if (status !== "draft") {
    await catalog().changeProductStatus({ id: product.id, status: "published" })
  }
  if (status === "archived") {
    await catalog().changeProductStatus({ id: product.id, status: "archived" })
  }
  return product
}

async function categoryOrFail(name: string) {
  const created = await catalog().createCategory({ name })
  if (!created.ok) throw new Error(created.error.message)
  return created.value
}

async function productOrFail(name: string) {
  const created = await catalog().createProduct({ name })
  if (!created.ok) throw new Error(created.error.message)
  return created.value
}
